/**
 * Speech to words on this computer: Whisper (tiny, English) run by ONNX Runtime in WebAssembly, in a
 * worker of its own so the page never stutters. The sound never leaves the browser.
 *
 * The model and the runtime come from Amble's own address (public/models: scripts/speech-model.mjs
 * puts them there) and the browser keeps them after the first time, so only that first use downloads
 * anything (about 55 MB). A copy of the site without them falls back to Hugging Face and a CDN.
 *
 * Messages in:  { type: 'load' }                    start getting the model ready
 *               { type: 'hear', id, audio }         mono sound at 16,000 samples a second
 * Messages out: { type: 'ready' }
 *               { type: 'heard', id, text }
 *               { type: 'failed', id?, message }
 */
import { env, pipeline } from '@huggingface/transformers';

const MODEL = 'Xenova/whisper-tiny.en';
const base = new URL(import.meta.env.BASE_URL ?? '/', self.location.origin).href;

type Hear = (audio: Float32Array) => Promise<{ text?: string } | Array<{ text?: string }>>;

/** Is this file on Amble's own address? (A missing one may come back as the site's page: its type tells.) */
async function ours(file: string, type: RegExp): Promise<boolean> {
  try {
    const res = await fetch(`${base}models/${file}`, { method: 'HEAD' });
    return res.ok && type.test(res.headers.get('content-type') ?? '');
  } catch {
    return false;
  }
}

let ready: Promise<Hear> | null = null;

function load(): Promise<Hear> {
  ready ??= (async () => {
    // (The model is ours only if its weights are there too, not just its description.)
    const [described, weights, runtime] = await Promise.all([ours(`${MODEL}/config.json`, /json/), ours(`${MODEL}/onnx/decoder_model_merged_quantized.onnx`, /^(?!.*html)/), ours('ort/ort-wasm-simd-threaded.wasm', /wasm/)]);
    const model = described && weights;
    env.allowLocalModels = model;
    // (A path, not a whole address: the library only looks for a model's files "locally" at a path.)
    env.localModelPath = `${new URL(base).pathname}models/`;
    env.allowRemoteModels = !model;
    const wasm = env.backends.onnx.wasm;
    if (wasm) {
      // (One thread: more would need the whole site served cross-origin isolated.)
      wasm.numThreads = 1;
      if (runtime) wasm.wasmPaths = { mjs: `${base}models/ort/ort-wasm-simd-threaded.mjs`, wasm: `${base}models/ort/ort-wasm-simd-threaded.wasm` };
    }
    const asr = await pipeline('automatic-speech-recognition', MODEL, { dtype: 'q8', device: 'wasm' });
    return asr as unknown as Hear;
  })();
  // A failed load may be tried again (the network came back).
  ready.catch(() => (ready = null));
  return ready;
}

self.onmessage = async (event: MessageEvent<{ type: 'load' } | { type: 'hear'; id: number; audio: Float32Array }>) => {
  const msg = event.data;
  try {
    const hear = await load();
    if (msg.type === 'load') return self.postMessage({ type: 'ready' });
    const out = await hear(msg.audio);
    const text = Array.isArray(out) ? out.map((o) => o.text ?? '').join(' ') : (out.text ?? '');
    self.postMessage({ type: 'heard', id: msg.id, text });
  } catch (err) {
    self.postMessage({ type: 'failed', ...(msg.type === 'hear' ? { id: msg.id } : {}), message: (err as Error)?.message ?? String(err) });
  }
};
