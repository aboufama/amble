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
let idle: ReturnType<typeof setTimeout> | undefined;

/** How long the words may take (the first time, the model is downloaded too), and how long the model stays in memory unused. */
const HEAR_MS = 90_000;
const IDLE_MS = 120_000;

/** The model goes: its memory is given back (a school laptop has little), and anyone still waiting is told. The next use starts it again. */
function dropModel(why?: string): void {
  clearTimeout(idle);
  worker?.terminate();
  worker = null;
  for (const w of waiting.values()) w.reject(new Error(why ?? 'The listening model stopped.'));
  waiting.clear();
}

function rest(): void {
  clearTimeout(idle);
  if (!waiting.size) idle = setTimeout(() => dropModel(), IDLE_MS);
}

function model(): Worker {
  clearTimeout(idle);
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
    rest();
  };
  w.onerror = () => dropModel("The listening model didn't start.");
  worker = w;
  return w;
}

/** Starts getting the model ready (the first time, a download): called as soon as someone starts talking. */
export function warmModel(): void {
  model().postMessage({ type: 'load' });
}

/** Mono sound at 16,000 samples a second, into words. Never waits for ever: a download that stalls, or a model that hangs, ends it. */
export function hear(audio: Float32Array): Promise<string> {
  const id = nextId++;
  return new Promise<string>((resolve, reject) => {
    const late = setTimeout(() => dropModel('The listening model took too long.'), HEAR_MS);
    waiting.set(id, {
      resolve: (text) => (clearTimeout(late), resolve(text)),
      reject: (err) => (clearTimeout(late), reject(err)),
    });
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

/**
 * How much louder than the room a voice has to be, the quietest that ever counts as one, how long
 * the room is listened to first, how long a pause ends the talking, and how long it waits for a first word.
 */
const OVER_ROOM = 2.2;
const QUIETEST_VOICE = 0.012;
const ROOM_MS = 350;
const PAUSE_MS = 1500;
const WAIT_FOR_FIRST_MS = 8000;
const LONGEST_MS = 15_000;

/**
 * Records the microphone until `finish()`, a pause after talking, or a quarter of a minute.
 * `onWriting` is called when the recording is being turned into words, `onDone` with the words,
 * `onError` with "microphone" (refused or missing), "quiet" (nobody spoke) or "model" (it couldn't
 * be run). Resolves with null when the microphone couldn't be had.
 *
 * A classroom is never silent: what counts as a voice is measured against the room's own noise in
 * the first moment, so the talking of others at their own desks doesn't keep it listening.
 */
export async function record(on: { onWriting(): void; onDone(text: string): void; onError(why: 'microphone' | 'quiet' | 'model'): void }): Promise<Recording | null> {
  let stream: MediaStream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true } });
  } catch {
    on.onError('microphone');
    return null;
  }
  let ctx: AudioContext | null = null;
  let watch: number | undefined;
  const close = () => {
    window.clearInterval(watch);
    for (const track of stream.getTracks()) track.stop();
    void ctx?.close().catch(() => undefined);
    ctx = null;
  };
  try {
    warmModel();
    const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    ctx = new Ctx();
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
    /** The room's own loudness, from its first moment (the loudest of it, so a neighbour's word doesn't pass for a voice here). */
    let room = 0;

    const end = (cancel: boolean) => {
      if (over) return;
      over = true;
      cancelled = cancel;
      try {
        recorder.stop();
      } catch {
        close();
        if (!cancel) on.onError('model');
      }
    };
    watch = window.setInterval(() => {
      meter.getFloatTimeDomainData(level);
      let sum = 0;
      for (let i = 0; i < level.length; i++) sum += level[i] * level[i];
      const loud = Math.sqrt(sum / level.length);
      const now = performance.now();
      if (now - started < ROOM_MS) {
        room = Math.max(room, loud);
        return;
      }
      if (loud > Math.max(QUIETEST_VOICE, room * OVER_ROOM)) {
        spoke = true;
        lastVoice = now;
      }
      if (spoke ? now - lastVoice > PAUSE_MS : now - started > WAIT_FOR_FIRST_MS) end(false);
      else if (now - started > LONGEST_MS) end(false);
    }, 100);

    recorder.onstop = () => {
      close();
      if (cancelled) return on.onDone('');
      // Nothing was said: the model isn't asked (given silence, it makes words up).
      if (!spoke) return on.onError('quiet');
      on.onWriting();
      samples(new Blob(parts, { type: recorder.mimeType }))
        .then(hear)
        .then(
          (text) => (text ? on.onDone(text) : on.onError('quiet')),
          () => on.onError('model'),
        );
    };
    recorder.start();
    return { finish: () => end(false), cancel: () => end(true) };
  } catch {
    // (No recorder here after all: the microphone is let go, and the key comes back up.)
    close();
    on.onError('model');
    return null;
  }
}
