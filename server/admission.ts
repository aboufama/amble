import { randomUUID } from 'node:crypto';

// Optional Redis REST admission for deployments with many function instances. Both
// keys share a hash slot. A crashed instance loses its lease without a cleanup job.
const acquire = `
local clock = redis.call('TIME')
local now = tonumber(clock[1])*1000 + math.floor(tonumber(clock[2])/1000)
redis.call('ZREMRANGEBYSCORE',KEYS[1],'-inf',now)
redis.call('ZREMRANGEBYSCORE',KEYS[2],'-inf',now-3600000)
if tonumber(ARGV[2])>0 and redis.call('ZCARD',KEYS[2])>=tonumber(ARGV[2]) then return 2 end
if redis.call('ZCARD',KEYS[1])>=tonumber(ARGV[1]) then return 1 end
redis.call('ZADD',KEYS[1],now+310000,ARGV[3])
redis.call('PEXPIRE',KEYS[1],320000)
if tonumber(ARGV[2])>0 then
  redis.call('ZADD',KEYS[2],now,ARGV[3])
  redis.call('PEXPIRE',KEYS[2],3610000)
end
return 0`;

type Lease = { release(): Promise<void> };
export type Admission = () => Promise<Lease | 'site_limit' | 'capacity'>;

export function sharedAdmission(env: Record<string, string | undefined>, call = fetch): Admission | undefined {
  const url = env.AMBLE_REDIS_REST_URL;
  const token = env.AMBLE_REDIS_REST_TOKEN;
  const max = Number(env.AMBLE_GLOBAL_CONCURRENCY);
  if (!url && !token && !env.AMBLE_GLOBAL_CONCURRENCY) return;
  const hourly = Number(env.AMBLE_SITE_LIMIT || 20000);
  const key = 'amble:{generation}:active';
  async function command(args: (string | number)[]) {
    if (!url || new URL(url).protocol !== 'https:' || !token || !Number.isSafeInteger(max) || max < 1 ||
      !Number.isSafeInteger(hourly) || hourly < 0) throw Error('Admission configuration incomplete');
    const res = await call(url, { method: 'POST', redirect: 'error', signal: AbortSignal.timeout(1800),
      headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json' }, body: JSON.stringify(args) });
    if (!res.ok) throw Error('Admission unavailable');
    const result = (await res.json() as { result?: number }).result;
    if (result !== 0 && result !== 1 && result !== 2) throw Error('Invalid admission response');
    return result;
  }
  return async () => {
    const id = randomUUID();
    const result = await command(['EVAL', acquire, 2, key, 'amble:{generation}:hour', max, hourly, id]);
    if (result === 1) return 'capacity';
    if (result === 2) return 'site_limit';
    return { async release() { await command(['ZREM', key, id]); } };
  };
}
