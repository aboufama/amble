import { randomUUID } from 'node:crypto';
import { validBuild, validSession } from '../src/diagnostics.js';

export function identifiers(req: Request) {
  const session = req.headers.get('x-amble-session');
  const build = req.headers.get('x-amble-build');
  const call = req.headers.get('x-amble-call');
  return {
    ...(validSession(session) ? { session } : {}),
    ...(validBuild(build) ? { build } : {}),
    ...(call && /^[1-9]\d{0,7}$/.test(call) ? { call: Number(call) } : {}),
  };
}

const accountActions = new Set(['status', 'register', 'login', 'verify', 'logout', 'save', 'open', 'delete']);
export function accountAction(req: Request) {
  const action = new URL(req.url).searchParams.get('action') || 'status';
  const op = new URL(req.url).searchParams.get('op') ?? '';
  if (action === 'library' && ['list', 'read', 'history', 'save', 'delete', 'picture', 'version', 'at', 'part'].includes(op)) return 'library-' + op;
  return accountActions.has(action) ? action : 'unknown';
}

export type Service = 'account' | 'hub' | 'model' | 'events';
type Log = (line: string) => void;
export function emit(entry: object, log: Log = console.log) {
  if (process.env.AMBLE_LOG === '0') return;
  try {
    log(JSON.stringify({ ...entry, release: process.env.VERCEL_GIT_COMMIT_SHA?.slice(0, 12), region: process.env.VERCEL_REGION }));
  } catch { /* Logging must never prevent a save or mask an upstream error. */ }
}

// Operation names come from fixed lists. Never include raw paths, query strings, cookies or bodies.
export async function observe(req: Request, service: Service, operation: string, run: (id: string) => Promise<Response>, log?: Log) {
  const id = randomUUID();
  const start = performance.now();
  const meta = { amble: 'http', requestId: id, service, operation, ...identifiers(req),
    method: ['GET', 'POST', 'PUT', 'DELETE', 'HEAD'].includes(req.method) ? req.method : 'other' };
  let res: Response;
  try {
    res = await run(id);
  } catch {
    res = Response.json({ error: { message: 'Request failed. Please retry.' } }, {
      status: req.signal.aborted ? 499 : 500, headers: { 'cache-control': 'no-store' },
    });
  }
  const ms = Math.round(performance.now() - start);
  res.headers.set('x-amble-request', id);
  res.headers.set('server-timing', 'amble;dur=' + ms);
  if (res.status === 429 && !res.headers.has('retry-after')) res.headers.set('retry-after', '60');
  // Accepted event batches already produce a structured line of their own.
  if (service !== 'events' || res.status !== 204) emit({ ...meta, status: res.status, ms, aborted: req.signal.aborted }, log);
  return res;
}

// Count actual bytes, including chunked bodies. A missing or inaccurate length must not
// cause an unbounded allocation before the handler can check its size.
export async function boundedText(req: Request, limit: number): Promise<string | null> {
  const bytes = await boundedBytes(req, limit);
  return bytes === null ? null : new TextDecoder().decode(bytes);
}

export async function boundedBytes(req: Request, limit: number): Promise<Buffer<ArrayBuffer> | null> {
  if (Number(req.headers.get('content-length')) > limit) return null;
  if (!req.body) return Buffer.alloc(0);
  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) return Buffer.concat(chunks, size);
      size += value.byteLength;
      if (size > limit) {
        void reader.cancel().catch(() => {});
        return null;
      }
      chunks.push(value);
    }
  } finally { reader.releaseLock(); }
}
