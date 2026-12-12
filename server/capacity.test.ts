import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { handleAmbleApi, hostedOptions, resetRateLimit, type ProxyLog } from '../api/amble.ts';
import { handleHubApi, hubOptions, memoryStore } from '../api/hub.ts';
import { sharedAdmission } from './admission.ts';
import { accountAction, boundedText, observe } from './observability.ts';
import { WindowLimit } from './windowLimit.ts';
import { collect } from '../api/events.ts';

const origin = 'https://local.example';
const headers = { origin, 'content-type': 'application/json', 'x-amble-session': '0123456789abcdef',
  'x-amble-build': 't123456789abc', 'x-amble-call': '42', 'x-amble-task': 'amble_page' };
const chat = () => new Request(origin + '/api/openai/chat/completions', { method: 'POST', headers,
  body: JSON.stringify({ model: 'gpt-6.2-sol', stream: true, messages: [{ role: 'user', content: 'never log me' }] }) });
const logs: ProxyLog[] = [];
const options = () => ({ ...hostedOptions({ OPENAI_API_KEY: 'local-only' }), log: (line: ProxyLog) => logs.push(line),
  maxInFlight: 1, maxQueue: 1, fetch: vi.fn(async () => new Response('data: [DONE]\n\n')) });
beforeEach(() => { logs.length = 0; resetRateLimit(); });
afterEach(() => { vi.unstubAllEnvs(); });

it('bounds a 2,000-build burst, drains the queue, and correlates every outcome', async () => {
  const opts = { ...options(), maxInFlight: 8, maxQueue: 32 };
  const responses = await Promise.all(Array.from({ length: 2000 }, () => handleAmbleApi(chat(), opts)));
  expect(opts.fetch).toHaveBeenCalledTimes(8);
  expect(responses.filter(r => r.status === 429 && r.headers.has('retry-after'))).toHaveLength(1960);
  const accepted = responses.filter(r => r.ok);
  expect(accepted.length).toBe(40);
  const bodies = await Promise.all(accepted.map(r => r.text()));
  expect(bodies.every(s => s.includes('[DONE]'))).toBe(true);
  expect(opts.fetch).toHaveBeenCalledTimes(40);
  expect(logs).toHaveLength(2000);
  expect(logs.every(l => l.build === headers['x-amble-build'] && l.call === 42 && l.inFlight <= 8)).toBe(true);
  expect(logs.some(l => l.queued && l.chunks && l.outputBytes)).toBe(true);
  expect(JSON.stringify(logs)).not.toMatch(/never log me|local-only/);
});

it('cancels queued builds without contacting the provider and releases the next slot', async () => {
  const opts = options();
  const first = await handleAmbleApi(chat(), opts);
  const next = await handleAmbleApi(chat(), opts);
  await next.body!.cancel();
  await vi.waitFor(() => expect(logs.some(l => l.status === 499)).toBe(true));
  await first.text();
  expect(opts.fetch).toHaveBeenCalledOnce();
  await (await handleAmbleApi(chat(), opts)).text();
  expect(opts.fetch).toHaveBeenCalledTimes(2);
});

it('expires waiting requests with a retryable SSE error, including when the provider never answers', async () => {
  const opts = { ...options(), deadlineMs: 150, queueMs: 10, fetch: vi.fn(() => new Promise<Response>(() => {})) };
  const first = await handleAmbleApi(chat(), opts);
  const timedOut = expect(first.text()).rejects.toThrow(/timed out/);
  const queue = await handleAmbleApi(chat(), opts);
  expect(await queue.text()).toContain('"status":429');
  expect(logs.some(l => l.refused === 'queue_timeout')).toBe(true);
  await timedOut;
  await vi.waitFor(() => expect(logs.some(l => l.timedOut && l.status === 504)).toBe(true));
  expect(opts.fetch).toHaveBeenCalledOnce();
  const recovered = await handleAmbleApi(chat(), options());
  expect(await recovered.text()).toContain('[DONE]');
});

it('rejects unavailable shared admission without spending and releases a successful lease', async () => {
  const opts = options();
  for (const refusal of ['capacity', 'site_limit'] as const) {
    expect((await handleAmbleApi(chat(), { ...opts, admission: async () => refusal })).status).toBe(429);
  }
  const broken = sharedAdmission({ AMBLE_GLOBAL_CONCURRENCY: '12' });
  expect((await handleAmbleApi(chat(), { ...opts, admission: broken })).status).toBe(503);
  expect(opts.fetch).not.toHaveBeenCalled();
  const calls: string[][] = [];
  const admit = sharedAdmission({ AMBLE_REDIS_REST_URL: 'https://redis.invalid', AMBLE_REDIS_REST_TOKEN: 'fixture', AMBLE_GLOBAL_CONCURRENCY: '12' },
    async (_, init) => { calls.push(JSON.parse(String(init?.body))); return Response.json({ result: 0 }); });
  await (await handleAmbleApi(chat(), { ...opts, admission: admit })).text();
  expect(calls.map(c => c[0])).toEqual(['EVAL', 'ZREM']);
  expect(calls[0].at(-1)).toBe(calls[1].at(-1));
  expect(JSON.stringify(calls)).not.toContain('never log me');
});

it('coalesces concurrent public reads and rechecks visibility on the next request', async () => {
  const store = memoryStore(), opts = { ...hubOptions({}, true), store };
  const data = (hidden: boolean) => Buffer.from(JSON.stringify({ projects: [{ id: 'game0000', hidden }] }));
  store.files.set('hub/index.json', data(false));
  store.files.set('hub/thumbs/game0000.jpg', new Uint8Array([1, 2, 3]));
  const read = vi.spyOn(store, 'read');
  const thumbnail = () => handleHubApi(new Request(origin + '/api/hub/game0000/thumb'), opts);
  const responses = await Promise.all(Array.from({length: 500}, thumbnail));
  expect(responses.every(r => r.ok)).toBe(true);
  expect(read).toHaveBeenCalledTimes(2);
  store.files.set('hub/index.json', data(true));
  expect((await thumbnail()).status).toBe(404);
});

it('never clears live visitor counters when capacity is hit', () => {
  const limits = new WindowLimit(100, 2);
  expect(limits.exceeded('first', 1, 0)).toBe(false);
  expect(limits.exceeded('second', 1, 10)).toBe(false);
  expect(limits.exceeded('third', 1, 20)).toBe(true);
  expect(limits.exceeded('first', 1, 30)).toBe(true);
  expect(limits.exceeded('third', 1, 100)).toBe(false);
});

it('caps chunked unicode by bytes and records numeric metrics without raw fields', async () => {
  const body = new Request(origin, { method: 'POST', body: '🌿'.repeat(30) });
  expect(await boundedText(body, 100)).toBeNull();
  const lines: string[] = [];
  const req = new Request(origin + '/api/events', { method:'POST', headers: { ...headers, 'x-amble-events':'1' },
    body: JSON.stringify({ session:headers['x-amble-session'], dropped:3, events:[{ action:'response', ms:6,seq:3,call:2,
      output:98, micros:3456, input:'private prompt', url:'private URL' }] }) });
  await collect(req, l => lines.push(l));
  expect(JSON.parse(lines[0])).toMatchObject({ dropped:3, events:[{call:2,output:98,micros:3456}] });
  expect(lines[0]).not.toContain('private');
});

it('keeps account identifiers, query strings and exceptions out of request logs', async () => {
  const req = new Request(origin + '/api/account?action=private-name&id=private-id', { headers });
  const lines: string[] = [];
  const res = await observe(req, 'account', accountAction(req), async () => { throw Error('private'); }, l => lines.push(l));
  expect(res.status).toBe(500);
  expect(JSON.parse(lines[0])).toMatchObject({ requestId: res.headers.get('x-amble-request'), operation:'unknown', status:500 });
  expect(lines[0]).not.toContain('private');
  vi.stubEnv('AMBLE_LOG', '0');
  await observe(req, 'account', 'status', async () => Response.json(null), l => lines.push(l));
  expect(lines).toHaveLength(1);
});
