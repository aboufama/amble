import { type EventCode, type details } from './diagnostics';

export const session = typeof window !== 'undefined' && window.crypto?.randomUUID ? window.crypto.randomUUID().replaceAll('-', '').slice(0, 16) : '';
let enabled = false;
let seq = 0;
let item = 0;
let build: string | undefined;
let recording = false;
let timer: number | undefined;
const queue: object[] = [];
export const isRecording = () => recording;
export function setRecording(on: boolean) {
  recording = on;
  track(on ? 'record' : 'end-recording', undefined, true);
  window.dispatchEvent(new Event('amble-recording'));
}
export const traceHeaders = (): Record<string, string> => enabled ? { 'x-amble-session': session, 'x-amble-build': build ?? '' } : {};
const send = async (data: object) => {
  try {
    const res = await fetch('/api/events', { method: 'POST', headers: { 'content-type': 'application/json', 'x-amble-events': '1' },
      credentials: 'omit', keepalive: true, referrerPolicy: 'no-referrer', body: JSON.stringify({ session, ...data }) });
    return res.ok;
  } catch { return false; }
};

export function flushEvents() {
  clearTimeout(timer);
  timer = undefined;
  if (queue.length) void send({ events: queue.splice(0) });
}
export function track(action: EventCode, value?: number, urgent = false, version?: string, trace = build) {
  if (!enabled) return;
  queue.push({ seq: ++seq, ms: Math.round(performance.now()), build: trace, action, value, version });
  if (urgent || queue.length >= 32) flushEvents();
  else timer ??= window.setTimeout(flushEvents, 1600);
}
export function traceBuild(id?: string) { build = id; }

// Only explicit, per-tab diagnostic sessions include game content. Split before
// transport so large generated pages don't truncate a single log line.
let sending = Promise.resolve();
export function record(kind: typeof details[number], data: unknown, trace = build, version?: string) {
  if (!enabled || !recording) return;
  const text = JSON.stringify(data, (key, value) => /^(apiKey|authorization|cookie|token|password|secret)$/i.test(key) ? undefined : value)
    ?.replace(/(?:bearer\s+|sk-|sb_secret_|vercel_blob_rw_|gh[pousr]_)[\w.+=/-]{6,}/gi, '[redacted]');
  if (!text) return;
  const id = ++item;
  const total = Math.ceil(text.length / 7000);
  sending = sending.then(async () => {
    for (let part = 0; part < total && recording; part++) {
      const success = await send({ record: true, kind, build: trace, version, item: id, part, total, text: text.slice(part * 7000, (part + 1) * 7000) });
      if (!success) {
        window.dispatchEvent(new Event('amble-recording-error'));
        break;
      }
    }
  });
}
export function fault(message: string, line?: number) {
  const name = /ReferenceError|is not defined/.test(message) ? 'ReferenceError' : /TypeError|Cannot read|not a function/.test(message) ? 'TypeError'
    : /SyntaxError/.test(message) ? 'SyntaxError' : /RangeError/.test(message) ? 'RangeError' : /webgl/i.test(message) ? 'WebGL' : 'runtime';
  track(name, line, true);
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
  if (!session || location.hostname === 'aboufama.github.io') return;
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
  window.addEventListener('pagehide', flushEvents);
}
