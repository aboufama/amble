/**
 * A model as it streams in: the artist's reply is `{"model": "<lines>"}`, and every finished line
 * of the recipe can be shown at once, so a preview grows part by part while the model writes.
 */
import { parseModel } from './parse';
import type { ModelRecipe } from './types';

/** The "model" string of a JSON reply streaming in: its text so far (escapes decoded), and whether it is complete. */
export function modelSoFar(json: string): { text: string; done: boolean } | null {
  const m = /"model"\s*:\s*"/.exec(json);
  if (!m) return null;
  const read = decodeFrom(json, m.index + m[0].length);
  return { text: read.text, done: read.done };
}

/** A JSON string's text from `start` (just after its opening quote), up to its end or the last whole escape. */
function decodeFrom(json: string, start: number, prefix = ''): { text: string; done: boolean; pos: number } {
  let out = prefix;
  let i = start;
  for (; i < json.length; i++) {
    const c = json[i];
    if (c === '"') return { text: out, done: true, pos: i + 1 };
    if (c !== '\\') {
      out += c;
      continue;
    }
    const e = json[i + 1];
    if (e === undefined) break;
    if (e === 'u') {
      const hex = json.slice(i + 2, i + 6);
      if (hex.length < 4) break;
      out += String.fromCharCode(parseInt(hex, 16));
      i += 5;
    } else {
      out += e === 'n' ? '\n' : e === 't' ? '\t' : e === 'r' ? '\r' : e === 'b' || e === 'f' ? '' : e;
      i += 1;
    }
  }
  return { text: out, done: false, pos: i };
}

/**
 * Returns a function to call with the reply so far, each time more arrives (and with `done` once
 * it has all arrived, for a reply that isn't JSON). `onParts` is called with the recipe of the lines
 * finished so far whenever it has a part more, and once more, with `done`, when the recipe is
 * complete. The reply may be the JSON object or the bare recipe text; each call reads only what is new.
 */
export function watchModel(onParts: (recipe: ModelRecipe, done: boolean) => void): (text: string, done?: boolean) => void {
  let mode: 'json' | 'text' | null = null;
  let pos = 0;
  let decoded = '';
  let finished = false;
  let shown = 0;
  let lines = 0;
  return (text: string, done = false) => {
    if (finished) return;
    if (mode === null) {
      const first = /\S/.exec(text);
      if (!first) return;
      mode = first[0] === '{' ? 'json' : 'text';
      if (mode === 'json') {
        const m = /"model"\s*:\s*"/.exec(text);
        if (!m) {
          mode = null;
          return;
        }
        pos = m.index + m[0].length;
      }
    }
    let complete = done;
    if (mode === 'json') {
      const read = decodeFrom(text, pos, decoded);
      decoded = read.text;
      pos = read.pos;
      complete = complete || read.done;
    } else {
      decoded = text;
    }
    // Only a newline can finish a line, so nothing changes until one comes.
    const count = (decoded.match(/\n|\\n|;/g) ?? []).length;
    if (!complete && count === lines) return;
    lines = count;
    const recipe = parseModel(decoded, { partial: !complete });
    if (complete) finished = true;
    if (complete || recipe.parts.length > shown) {
      shown = recipe.parts.length;
      onParts(recipe, complete);
    }
  };
}
