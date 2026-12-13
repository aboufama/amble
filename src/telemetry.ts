import { type EventCode, type details } from './diagnostics';

export const session = typeof window !== 'undefined' && window.crypto?.randomUUID ? window.crypto.randomUUID().replaceAll('-', '').slice(0, 16) : '';
let enabled = false;
let seq = 0;
let item = 0;
let build: string | undefined;
let recording = false;
let recordingDeadline = 0;
let stopTimer: number | undefined;
let authDeadline = Infinity;
let upload: AbortController | undefined;
export function accountExpiry(expires?: number) {
  authDeadline = expires ?? Infinity;
  if (recording && recordingDeadline > authDeadline) setRecording(false);
}
export function stopRecording() {
  if (recording) setRecording(false);
}
let timer: number | undefined;
const queue: object[] = [];
let lost = 0;
let pending = 0;
let blockedUntil = 0;
let epoch = 0;
let queuedChars = 0;
type Metrics = Partial<Record<'call'|'status'|'duration'|'first'|'chars'|'input'|'output'|'reasoning'|'micros'|'failed', number>>;
export const isRecording = () => recording && Date.now() < recordingDeadline;
export function subscribeRecording(sync: () => void) {
  window.addEventListener('amble-recording', sync);
  return () => window.removeEventListener('amble-recording', sync);
}
export function setRecording(on: boolean) {
  epoch++;
  clearTimeout(stopTimer);
  upload?.abort();
  recordingDeadline = on ? Math.min(Date.now() + 15 * 60_000, authDeadline) : 0;
  recording = on && recordingDeadline > Date.now();
  if (recording) stopTimer = window.setTimeout(stopRecording, recordingDeadline - Date.now());
  track(recording ? 'record' : 'end-recording', undefined, true);
  window.dispatchEvent(new Event('amble-recording'));
}
export const traceHeaders = (call?: number): Record<string, string> => enabled ? { 'x-amble-session': session, 'x-amble-build': build ?? '', ...(call ? { 'x-amble-call': String(call) } : {}) } : {};
const send = async (data: object, cancel?: AbortSignal) => {
  try {
    const res = await fetch('/api/events', { method: 'POST', headers: { 'content-type': 'application/json', 'x-amble-events': '1' },
      credentials: 'omit', signal: cancel ? AbortSignal.any([cancel, AbortSignal.timeout(10_000)]) : AbortSignal.timeout(10_000), keepalive: !cancel, referrerPolicy: 'no-referrer', body: JSON.stringify({ session, ...data }) });
    if (res.status === 429) blockedUntil = Date.now() + 60_000;
    return res.ok;
  } catch { return false; }
};

// Keep at most two ordinary batches in flight per tab. A dropped batch is
// counted in the next one. Never recursively log the transport's own errors.
function schedule(delay = 1600) {
  timer ??= window.setTimeout(flushEvents, Math.max(delay, blockedUntil - Date.now()));
}
export function flushEvents() {
  clearTimeout(timer);
  timer = undefined;
  if (!queue.length || pending >= 2) return;
  if (blockedUntil > Date.now()) { schedule(); return; }
  const events = queue.splice(0, 32);
  const dropped = lost;
  lost = 0;
  pending++;
  void send({ events, dropped }).then(ok => {
    pending--;
    if (!ok) {
      lost += dropped + events.length;
      blockedUntil = Math.max(blockedUntil, Date.now() + 5000);
    }
    if (queue.length) schedule(queue.length >= 32 ? 50 : 1600);
  });
}
export function track(action: EventCode, value?: number, urgent = false, version?: string, trace = build, metrics?: Metrics) {
  if (!enabled) return;
  const event = { seq: ++seq, ms: Math.round(performance.now()), build: trace, action, value, version, ...metrics };
  if (queue.length >= 256) {
    lost++;
    if (!urgent) return;
    queue.shift();
  }
  queue.push(event);
  if (urgent || queue.length >= 32) flushEvents();
  else schedule();
}

export async function apiFetch(input: string | URL, init: RequestInit = {}): Promise<Response> {
  if (!enabled) return fetch(input, init);
  const url = new URL(input, location.origin);
  if (url.origin !== location.origin) return fetch(input, init);
  const trace = build;
  const action = url.pathname === '/api/account' ? 'account-http' : url.pathname === '/api/config' ? 'config-http' : 'hub-http';
  const start = performance.now();
  const headers = new Headers(init.headers);
  for (const [key, value] of Object.entries(traceHeaders())) headers.set(key, value);
  let status = 0;
  try {
    const res = await fetch(input, { ...init, headers });
    status = res.status;
    return res;
  } finally {
    track(action, status, false, undefined, trace, { duration: Math.round(performance.now() - start) });
  }
}
export function traceBuild(id?: string) { build = id; }

// Only explicit, per-tab diagnostic sessions include game content. Split before
// transport so large generated pages don't truncate a single log line.
let sending = Promise.resolve();
export function record(kind: typeof details[number], data: unknown, trace = build, version?: string) {
  if (!enabled || !isRecording()) return;
  let text: string;
  try {
    text = JSON.stringify(data, (key, value) => /^(apiKey|authorization|cookie|token|password|secret)$/i.test(key) ? undefined : value)
    ?.replace(/(?:bearer\s+|sk-|sb_secret_|vercel_blob_rw_|gh[pousr]_)[\w.+=/-]{6,}/gi, '[redacted]');
  } catch { window.dispatchEvent(new Event('amble-recording-error')); return; }
  if (!text) return;
  if (queuedChars + text.length > 4_000_000 || Date.now() < blockedUntil) {
    window.dispatchEvent(new Event('amble-recording-error'));
    return;
  }
  queuedChars += text.length;
  const generation = epoch;
  const id = ++item;
  const total = Math.ceil(text.length / 7000);
  sending = sending.then(async () => {
    for (let part = 0; part < total && isRecording() && generation === epoch; part++) {
      upload = new AbortController();
      const success = await send({ record: true, kind, build: trace, version, item: id, part, total, text: text.slice(part * 7000, (part + 1) * 7000) }, upload.signal);
      upload = undefined;
      if (!success && generation === epoch) {
        window.dispatchEvent(new Event('amble-recording-error'));
        break;
      }
    }
  }).finally(() => { queuedChars -= text.length; });
}
export function fault(message: string, line?: number) {
  const name = /ReferenceError|is not defined/.test(message) ? 'ReferenceError' : /TypeError|Cannot read|not a function/.test(message) ? 'TypeError'
    : /SyntaxError/.test(message) ? 'SyntaxError' : /RangeError/.test(message) ? 'RangeError' : /webgl/i.test(message) ? 'WebGL' : 'runtime';
  track(name, line);
  record('error', { message, line });
}
const actions: [string, EventCode][] = [
  ['.home-new','new'], ['.home-make-button','idea'], ['.visibility-eye','visibility'], ['.hub-open','open-game'],
  ['.look-world','world'], ['.look-style','look'], ['.map-node','select'], ['.topbar-back','home'],
  ['.play','play'], ['.problems-btn','problems'], ['.topbar-share','share'], ['.more-key','menu'],
  ['.change-bar button','wish'], ['.hub-action','share'], ['.stage-panel','stage'], ['.map','map'],
  ['[role=dialog]','dialog'], ['button,a,[role=button]','button'], ['input,textarea,select','field'],
];
const labels: Record<string, EventCode> = {
  'Full screen':'fullscreen', 'Exit full screen':'exit', Restart:'restart', Stop:'stop', 'Turn the sound off':'sound',
  'Turn the sound on':'sound', 'Log in':'login','Log in to save':'login','Log out':'logout','Create account':'login',
  'Save a copy':'backup','Open copy':'restore', 'Refresh': 'refresh', 'Make private':'unpublish',
};
export function startEvents() {
  if (enabled || !session || location.hostname === 'aboufama.github.io') return;
  enabled = true;
  track('open');
  window.addEventListener('click', e => {
    if (!(e.target instanceof Element)) return;
    const el = e.target;
    const button = el.closest('button');
    const label = button?.getAttribute('aria-label') ?? button?.textContent?.trim() ?? '';
    const specific = /^(Remix|Share|Delete|Like|Report|Copy)\b/.exec(label);
    const code = Object.hasOwn(labels, label) ? labels[label] : specific ? specific[1].toLowerCase() as EventCode :
      actions.find(([selector]) => el.closest(selector))?.[1] ?? 'pointer';
    track(code);
  }, true);
  window.addEventListener('change', () => track('change'), true);
  window.addEventListener('submit', () => track('submit'), true);
  window.addEventListener('keydown', e => {
    if (!e.repeat && !(e.target instanceof Element && e.target.closest('input,textarea,[contenteditable]'))) track('shortcut');
  }, true);
  window.addEventListener('error', e => fault(e.message, e.lineno));
  window.addEventListener('unhandledrejection', e => { track('unhandled'); fault(String(e.reason)); });
  document.addEventListener('visibilitychange', () => track(document.hidden ? 'hidden' : 'visible', undefined, document.hidden));
  window.addEventListener('pagehide', () => { stopRecording(); track('page-hide', undefined, true); });
  window.addEventListener('pageshow', () => track('page-show'));
  window.addEventListener('online', () => track('online'));
  window.addEventListener('offline', () => track('offline'));
  window.addEventListener('focus', () => track('focus'));
  window.addEventListener('blur', () => track('blur'));
  window.addEventListener('error', e => { if (e.target instanceof Element) track('resource-error'); }, true);
  if (typeof PerformanceObserver !== 'undefined') {
    for (const type of ['paint', 'longtask']) {
      if (!PerformanceObserver.supportedEntryTypes?.includes(type)) continue;
      const observer = new PerformanceObserver(list => {
        for (const item of list.getEntries()) {
          if (type === 'paint' && item.name === 'first-contentful-paint') track('paint', Math.round(item.startTime));
          if (type === 'longtask' && item.duration >= 150) track('long-task', Math.round(item.duration));
        }
      });
      observer.observe({ type, buffered: true });
    }
  }
}
