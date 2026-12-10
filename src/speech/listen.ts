/**
 * Listening on this computer, for browsers whose own speech recognition isn't there or can't reach
 * its service (Firefox, Brave, a school network that blocks it): the microphone is recorded until
 * the speaker stops, and the recording is turned into words by a model in the browser
 * (whisper.worker.ts). Nothing is sent anywhere.
 */

/** Can this browser record and run the model? */
export function canListenHere(): boolean {
  return typeof window !== 'undefined' && Boolean(navigator.mediaDevices?.getUserMedia) && typeof MediaRecorder !== 'undefined' && typeof Worker !== 'undefined' && typeof WebAssembly !== 'undefined';
}

/** The model's words as the box wants them: no stage directions ("[BLANK_AUDIO]", "(music)"), one line. */
export function tidyHeard(text: string): string {
  return text
    .replace(/\[[^\]]*\]|\([^)]*\)/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

let worker: Worker | null = null;
let nextId = 1;
const waiting = new Map<number, { resolve: (text: string) => void; reject: (err: Error) => void }>();

function model(): Worker {
  if (worker) return worker;
  const w = new Worker(new URL('./whisper.worker.ts', import.meta.url), { type: 'module' });
  w.onmessage = (event: MessageEvent<{ type: 'ready' } | { type: 'heard'; id: number; text: string } | { type: 'failed'; id?: number; message: string }>) => {
    const msg = event.data;
    if (msg.type === 'heard') {
      waiting.get(msg.id)?.resolve(msg.text);
      waiting.delete(msg.id);
    } else if (msg.type === 'failed' && msg.id !== undefined) {
      waiting.get(msg.id)?.reject(new Error(msg.message));
      waiting.delete(msg.id);
    }
  };
  w.onerror = () => {
    for (const w8 of waiting.values()) w8.reject(new Error("The listening model didn't start."));
    waiting.clear();
    worker = null;
  };
  worker = w;
  return w;
}

/** Starts getting the model ready (the first time, a download): called as soon as someone starts talking. */
export function warmModel(): void {
  model().postMessage({ type: 'load' });
}

/** Mono sound at 16,000 samples a second, into words. */
export function hear(audio: Float32Array): Promise<string> {
  const id = nextId++;
  return new Promise<string>((resolve, reject) => {
    waiting.set(id, { resolve, reject });
    model().postMessage({ type: 'hear', id, audio }, [audio.buffer]);
  }).then(tidyHeard);
}

/** A recording as the model takes it: one channel, 16,000 samples a second. */
async function samples(recording: Blob): Promise<Float32Array> {
  // (An offline context: it decodes to its own rate, and needs no sound output or click to run.)
  const ctx = new OfflineAudioContext(1, 16000, 16000);
  const sound = await ctx.decodeAudioData(await recording.arrayBuffer());
  return new Float32Array(sound.getChannelData(0));
}

export interface Recording {
  /** Done talking: what was said comes to `onDone` as words. */
  finish(): void;
  /** Never mind: nothing is written. */
  cancel(): void;
}

/** How loud counts as a voice, how long a pause ends the talking, and how long it waits for a first word. */
const VOICE = 0.018;
const PAUSE_MS = 1700;
const WAIT_FOR_FIRST_MS = 9000;
const LONGEST_MS = 30_000;

/**
 * Records the microphone until `finish()`, a pause after talking, or half a minute. `onWriting` is
 * called when the recording is being turned into words, `onDone` with the words ("" if nothing was
 * said), `onError` with "microphone" (refused or missing) or "model" (it couldn't be run).
 */
export async function record(on: { onWriting(): void; onDone(text: string): void; onError(why: 'microphone' | 'model'): void }): Promise<Recording> {
  let stream: MediaStream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true } });
  } catch {
    on.onError('microphone');
    return { finish: () => undefined, cancel: () => undefined };
  }
  warmModel();
  const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  const ctx = new Ctx();
  const meter = ctx.createAnalyser();
  meter.fftSize = 1024;
  ctx.createMediaStreamSource(stream).connect(meter);
  const level = new Float32Array(meter.fftSize);

  const recorder = new MediaRecorder(stream);
  const parts: Blob[] = [];
  recorder.ondataavailable = (e) => e.data.size && parts.push(e.data);

  const started = performance.now();
  let spoke = false;
  let lastVoice = started;
  let over = false;
  let cancelled = false;

  const close = () => {
    window.clearInterval(watch);
    for (const track of stream.getTracks()) track.stop();
    void ctx.close().catch(() => undefined);
  };
  const end = (cancel: boolean) => {
    if (over) return;
    over = true;
    cancelled = cancel;
    try {
      recorder.stop();
    } catch {
      close();
    }
  };
  const watch = window.setInterval(() => {
    meter.getFloatTimeDomainData(level);
    let sum = 0;
    for (let i = 0; i < level.length; i++) sum += level[i] * level[i];
    const now = performance.now();
    if (Math.sqrt(sum / level.length) > VOICE) {
      spoke = true;
      lastVoice = now;
    }
    if (spoke ? now - lastVoice > PAUSE_MS : now - started > WAIT_FOR_FIRST_MS) end(false);
    else if (now - started > LONGEST_MS) end(false);
  }, 100);

  recorder.onstop = () => {
    close();
    // Nothing was said: the model isn't asked (given silence, it makes words up).
    if (cancelled || !spoke) return on.onDone('');
    on.onWriting();
    samples(new Blob(parts, { type: recorder.mimeType }))
      .then(hear)
      .then(
        (text) => on.onDone(text),
        () => on.onError('model'),
      );
  };
  recorder.start();
  return { finish: () => end(false), cancel: () => end(true) };
}
