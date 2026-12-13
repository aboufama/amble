import { record, traceBuild, track } from '../telemetry';
import { eventCode } from '../diagnostics';
// Raw prompts and model output live only in this tab unless debug recording is enabled.
import { hashText } from './versions';

export interface RequestTrace {
  /** Its place in the build (1 = first sent). */
  n: number;
  kind: string;
  schema: string;
  model: string;
  effort: string;
  /** json_schema, json_object or text. */
  format: string;
  /** Routing sent with it (OpenRouter's provider, or OpenAI's service tier). */
  provider?: unknown;
  maxTokens?: number;
  /** Milliseconds after the build started when it was sent. */
  t: number;
  /** How long it took, and when its first words came. */
  ms?: number;
  first?: number;
  chars?: number;
  input?: number;
  output?: number;
  reasoning?: number;
  usd?: number | null;
  error?: string;
  /** Keys into the trace's `texts` (the same system prompt is kept once). */
  system: string;
  user: string;
  reply: string;
}

export interface TraceEvent {
  /** Milliseconds after the build started. */
  t: number;
  what: string;
  detail?: unknown;
}

export interface BuildTrace {
  id: string;
  gameId: string;
  title: string;
  /** When it started (epoch ms), and how long it ran. */
  at: number;
  ms?: number;
  status: 'running' | 'done' | 'error' | 'cancelled';
  error?: string;
  /** What it was building, in the author's words (its blocks' words). */
  words: string[];
  mode: string;
  settings: Record<string, unknown>;
  harness: unknown;
  options: Record<string, unknown>;
  requests: RequestTrace[];
  events: TraceEvent[];
  /** What happened in play after it (errors, starts and stops). */
  play: TraceEvent[];
  texts: Record<string, string>;
  /** The version it made, if it made one. */
  versionId?: string;
}

export interface TraceSummary {
  id: string;
  at: number;
  words: string;
  status: BuildTrace['status'];
  ms?: number;
  usd: number;
  requests: number;
  errors: number;
  versionId?: string;
}

/** At most this many traces per game: the oldest go first. */
export const MAX_TRACES = 12;
/** At most this many play events per trace. */
const MAX_PLAY = 80;

/** The build being traced now. */
let current: BuildTrace | null = null;
/** Recent traces, in memory (late replies, play errors and the version link land here). */
const recent = new Map<string, BuildTrace>();

const since = (trace: BuildTrace) => Date.now() - trace.at;

function keep(trace: BuildTrace): void {
  recent.set(trace.id, trace);
  while (recent.size > MAX_TRACES) recent.delete(recent.keys().next().value!);
}

function text(trace: BuildTrace, value: string): string {
  const key = hashText(value);
  trace.texts[key] ??= value;
  return key;
}

function summary(trace: BuildTrace): TraceSummary {
  return {
    id: trace.id,
    at: trace.at,
    words: trace.words.join(' / ').slice(0, 200),
    status: trace.status,
    ms: trace.ms,
    usd: trace.requests.reduce((sum, r) => sum + (r.usd ?? 0), 0),
    requests: trace.requests.length,
    errors: trace.requests.filter((r) => r.error).length + trace.play.filter((e) => e.what === 'error').length,
    ...(trace.versionId ? { versionId: trace.versionId } : {}),
  };
}

/** A build starts: everything it sends is traced until endTrace. Returns its id. */
export function beginTrace(info: Pick<BuildTrace, 'gameId' | 'title' | 'words' | 'mode' | 'settings' | 'harness' | 'options'>): string {
  if (current?.status === 'running') endTrace('cancelled', 'Another build started');
  const id = `t${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  current = { id, at: Date.now(), status: 'running', requests: [], events: [], play: [], texts: {}, ...info };
  traceBuild(id);
  track('start');
  record('idea', { words: info.words, title: info.title });
  keep(current);
  return id;
}

export const currentTraceId = (): string | null => (current?.status === 'running' ? current.id : null);

/** Something happened in the build being traced (a stage, the answers, a retry, its result). */
export function traceEvent(what: string, detail?: unknown): void {
  if (!current) return;
  if (eventCode(what)) track(what);
  record('event', { what, detail });
  current.events.push({ t: since(current), what, ...(detail === undefined ? {} : { detail }) });
}

/** The build ended. Requests still finishing land in its trace as they end. */
export function endTrace(status: Exclude<BuildTrace['status'], 'running'>, error?: string): void {
  const trace = current;
  if (!trace || trace.status !== 'running') return;
  track(status, since(trace), true, undefined, trace.id);
  if (error) record('error', error, trace.id);
  trace.status = status;
  trace.ms = since(trace);
  if (error) trace.error = error;
  trace.events.push({ t: trace.ms, what: status, ...(error ? { detail: error } : {}) });
  current = null;
}

/** A request being sent (each retry is one): its handle, to finish with traceReply. Null outside a build. */
export function traceRequest(info: { kind: string; schema: string; model: string; effort: string; format: string; provider?: unknown; maxTokens?: number; system: string; user: string }): { trace: BuildTrace; entry: RequestTrace } | null {
  const trace = current;
  if (!trace) return null;
  const { system, user, ...rest } = info;
  const entry: RequestTrace = { n: trace.requests.length + 1, ...rest, t: since(trace), system: text(trace, system), user: text(trace, user), reply: '' };
  track('request', entry.n);
  record('prompt', { n: entry.n, ...info }, trace.id);
  trace.requests.push(entry);
  return { trace, entry };
}

/** A request ended: its reply (whole, or as far as it got), timings, tokens, cost or error. */
export function traceReply(handle: { trace: BuildTrace; entry: RequestTrace } | null, fields: Partial<Omit<RequestTrace, 'reply' | 'system' | 'user'>>, reply: string): void {
  if (!handle) return;
  track('response', handle.entry.n, false, undefined, handle.trace.id, {
    call: handle.entry.n, duration: fields.ms, first: fields.first, chars: fields.chars,
    input: fields.input, output: fields.output, reasoning: fields.reasoning,
    micros: fields.usd == null ? undefined : Math.round(fields.usd * 1_000_000),
    failed: handle.entry.error || fields.error ? 1 : 0,
  });
  record('output', { n: handle.entry.n, ...fields, reply }, handle.trace.id);
  Object.assign(handle.entry, fields);
  handle.entry.reply = text(handle.trace, reply);
}

/** The newest trace of a game (in memory, or as saved). */
async function newestOf(gameId: string): Promise<BuildTrace | null> {
  const mine = [...recent.values()].filter((t) => t.gameId === gameId).sort((a, b) => b.at - a.at)[0];
  return mine ?? null;
}

/** Something happened in play (an error, a start or stop): it goes with the build being played. null denotes a historical version with no trace. */
export async function tracePlay(gameId: string, what: string, detail?: unknown, traceId?: string | null): Promise<void> {
  if (traceId === null) return;
  const trace = traceId === undefined ? await newestOf(gameId)
    : recent.get(traceId);
  if (!trace || trace.gameId !== gameId || trace.play.length >= MAX_PLAY) return;
  keep(trace);
  trace.play.push({ t: since(trace), what, ...(detail === undefined ? {} : { detail }) });
}

/** The build made this version. */
export async function linkTraceVersion(traceId: string, versionId: string): Promise<void> {
  const trace = recent.get(traceId);
  if (!trace) return;
  keep(trace);
  trace.versionId = versionId;
}

export async function listTraces(gameId: string): Promise<TraceSummary[]> {
  return [...recent.values()].filter(t => t.gameId === gameId).sort((a,b) => b.at - a.at).map(summary);
}

/** A trace with its prompts and replies written out in full. */
export async function loadTrace(id: string): Promise<(Omit<BuildTrace, 'texts'> & { requests: Array<RequestTrace> }) | null> {
  const trace = recent.get(id);
  if (!trace) return null;
  const { texts, ...rest } = trace;
  return { ...rest, requests: trace.requests.map((r) => ({ ...r, system: texts[r.system] ?? r.system, user: texts[r.user] ?? r.user, reply: texts[r.reply] ?? r.reply })) };
}

/** Every trace of a game, oldest first, written out in full. */
export async function gameTraces(gameId: string): Promise<NonNullable<Awaited<ReturnType<typeof loadTrace>>>[]> {
  const list = await listTraces(gameId);
  const all = await Promise.all(list.map((s) => loadTrace(s.id)));
  return all.filter((t): t is NonNullable<typeof t> => Boolean(t)).sort((a, b) => a.at - b.at);
}

export function dropAllTraces() {
  current = null;
  recent.clear();
}

export async function deleteTraces(gameId: string) {
  for (const [id, trace] of recent) if (trace.gameId === gameId) recent.delete(id);
}

// In the console, for debugging: __ambleTraces.list(gameId?), .get(id), .all(gameId?), .current().
if (typeof window !== 'undefined') {
  const open = () => (window as unknown as { __ambleStore?: { getState(): { project: { id: string } } } }).__ambleStore?.getState().project.id ?? '';
  (window as unknown as Record<string, unknown>).__ambleTraces = {
    list: (gameId?: string) => listTraces(gameId ?? open()),
    get: loadTrace,
    all: (gameId?: string) => gameTraces(gameId ?? open()),
    current: () => current,
  };
}
