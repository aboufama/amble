import { details, eventCode, validBuild, validSession, validVersion } from '../src/diagnostics.js';

const windows = new Map<string, { start: number; count: number }>();
const reply = (status: number) => new Response(null, { status, headers: { 'cache-control': 'no-store' } });

export async function collect(req: Request, log: (entry: string) => void = console.log) {
  if (req.method !== 'POST' || req.headers.get('origin') !== new URL(req.url).origin ||
    req.headers.get('x-amble-events') !== '1' || !['same-origin', null].includes(req.headers.get('sec-fetch-site'))) return reply(403);
  if (process.env.AMBLE_LOG === '0') return reply(204);
  const now = Date.now();
  const ip = req.headers.get('x-real-ip') || req.headers.get('x-forwarded-for')?.split(',')[0] || 'local';
  if (windows.size > 512) for (const [key, value] of windows) if (now - value.start >= 60000) windows.delete(key);
  const last = windows.get(ip);
  const bucket = last && now - last.start < 60000 ? last : { start: now, count: 0 };
  windows.set(ip, bucket);
  if (++bucket.count > 240) return reply(429);
  if (Number(req.headers.get('content-length')) > 60000) return reply(413);
  const raw = await req.text();
  if (raw.length > 60000) return reply(413);
  let data;
  try { data = JSON.parse(raw); } catch { return reply(400); }
  if (!validSession(data?.session)) return reply(400);
  const session = data.session;
  const number = (n: unknown) => typeof n === 'number' && Number.isSafeInteger(n) && n >= 0 && n < 1e13;
  if (data.record === true) {
    if (!details.includes(data.kind) || typeof data.text !== 'string' || !number(data.part) ||
      !number(data.total) || data.part >= data.total || !number(data.item)) return reply(400);
    const text = data.text.replace(/(?:bearer\s+|sk-|sb_secret_|vercel_blob_rw_|gh[pousr]_)[\w.+=/-]{6,}/gi, '[redacted]');
    log(JSON.stringify({ amble: 'recording', session, build: validBuild(data.build) ? data.build : undefined,
      version: validVersion(data.version) ? data.version : undefined, kind: data.kind, item: data.item, part: data.part, total: data.total, text }));
    return reply(204);
  }
  if (!Array.isArray(data.events) || !data.events.length || data.events.length > 40) return reply(400);
  const events = [];
  for (const e of data.events) {
    if (!eventCode(e?.action) || !number(e.ms) || !number(e.seq)) return reply(400);
    events.push({ seq: e.seq, ms: e.ms, action: e.action, build: validBuild(e.build) ? e.build : undefined,
      version: validVersion(e.version) ? e.version : undefined, value: number(e.value) ? e.value : undefined });
  }
  log(JSON.stringify({ amble: 'events', session, events }));
  return reply(204);
}
export default { fetch: (req: Request) => collect(req) };
