/**
 * Puts the on-device speech model where the site serves it from (public/models, not in git):
 * Whisper tiny (English), about 41 MB, from Hugging Face, and ONNX Runtime's WebAssembly build,
 * about 14 MB, from node_modules. `npm run build` runs this first; `npm run speech-model` runs it
 * alone (for the dev server). Files already there are kept.
 *
 * If the download fails the build goes on: a browser that finds no model on the site fetches it
 * from Hugging Face itself (src/speech/whisper.worker.ts).
 */
import { copyFile, mkdir, rename, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const MODEL = 'Xenova/whisper-tiny.en';
const FILES = ['config.json', 'generation_config.json', 'preprocessor_config.json', 'tokenizer.json', 'tokenizer_config.json', 'onnx/encoder_model_quantized.onnx', 'onnx/decoder_model_merged_quantized.onnx'];
const RUNTIME = ['ort-wasm-simd-threaded.mjs', 'ort-wasm-simd-threaded.wasm'];

const there = async (file) => (await stat(file).catch(() => null))?.size > 0;

async function main() {
  const ort = path.join(root, 'public/models/ort');
  await mkdir(ort, { recursive: true });
  for (const name of RUNTIME) await copyFile(path.join(root, 'node_modules/onnxruntime-web/dist', name), path.join(ort, name));

  let fetched = 0;
  for (const name of FILES) {
    const to = path.join(root, 'public/models', MODEL, name);
    if (await there(to)) continue;
    await mkdir(path.dirname(to), { recursive: true });
    const res = await fetch(`https://huggingface.co/${MODEL}/resolve/main/${name}`);
    if (!res.ok) throw new Error(`${name}: ${res.status} ${res.statusText}`);
    // Whole or not at all: a file cut short would be served as the model.
    await writeFile(`${to}.part`, new Uint8Array(await res.arrayBuffer()));
    await rename(`${to}.part`, to);
    fetched++;
  }
  console.log(`speech model: ${MODEL} is in public/models (${fetched} file${fetched === 1 ? '' : 's'} fetched)`);
}

main().catch(async (err) => {
  // All of it or none: half a model on the site would be found, trusted and fail in every browser.
  await rm(path.join(root, 'public/models', MODEL.split('/')[0]), { recursive: true, force: true }).catch(() => undefined);
  console.warn(`speech model: not fetched (${err.message}). Browsers will get it from Hugging Face instead.`);
});
