import { boundedText, observe, emit } from '../server/observability.js';
import { WindowLimit } from '../server/windowLimit.js';
import { details, eventCode, validBuild, validSession, validVersion } from '../src/diagnostics.js';

const sources = new WindowLimit(60_000);
const sessions = new WindowLimit(60_000);
const metrics = ['call','status','duration','first','chars','input','output','reasoning','micros','failed'] as const;
const reply = (status: number) => new Response(null, { status, headers: { 'cache-control': 'no-store' } });

export async function collect(req: Request, log: (entry: string) => void = console.log, requestId?: string) {
  if (req.method !== 'POST' || req.headers.get('origin') !== new URL(req.url).origin ||
    req.headers.get('x-amble-events') !== '1' || !['same-origin', null].includes(req.headers.get('sec-fetch-site'))) return reply(403);
  if (process.env.AMBLE_LOG === '0') return reply(204);
  const now = Date.now();
  const ip = req.headers.get('x-real-ip') || req.headers.get('x-forwarded-for')?.split(',')[0] || 'local';
  if (sources.exceeded(ip, 4000, now)) return reply(429);
  const raw = await boundedText(req, 60_000);
  if (raw === null) return reply(413);
  let data;
  try { data = JSON.parse(raw); } catch { return reply(400); }
  if (!validSession(data?.session)) return reply(400);
  const session = data.session;
  if (sessions.exceeded(session, 240, now)) return reply(429);
  const number = (n: unknown) => typeof n === 'number' && Number.isSafeInteger(n) && n >= 0 && n < 1e13;
  if (data.record === true) {
    if (!details.includes(data.kind) || typeof data.text !== 'string' || !number(data.part) ||
      !number(data.total) || data.part >= data.total || !number(data.item)) return reply(400);
    const text = data.text.replace(/(?:bearer\s+|sk-|sb_secret_|vercel_blob_rw_|gh[pousr]_)[\w.+=/-]{6,}/gi, '[redacted]');
    emit({ amble: 'recording', requestId, session, build: validBuild(data.build) ? data.build : undefined,
      version: validVersion(data.version) ? data.version : undefined, kind: data.kind, item: data.item, part: data.part, total: data.total, text }, log);
    return reply(204);
  }
  if (!Array.isArray(data.events) || !data.events.length || data.events.length > 40) return reply(400);
  const events = [];
  for (const e of data.events) {
    if (!eventCode(e?.action) || !number(e.ms) || !number(e.seq)) return reply(400);
    const fields = Object.fromEntries(metrics.filter(key => number(e[key])).map(key => [key, e[key]]));
    events.push({ ...fields, seq: e.seq, ms: e.ms, action: e.action, build: validBuild(e.build) ? e.build : undefined,
      version: validVersion(e.version) ? e.version : undefined, value: number(e.value) ? e.value : undefined });
  }
  emit({ amble: 'events', requestId, session, events, dropped: number(data.dropped) ? data.dropped : undefined }, log);
  return reply(204);
}
export default { fetch: (req: Request) => observe(req, 'events', 'batch', id => collect(req, console.log, id)) };
