/**
 * How much a picture of the stage shows: 0 for one flat colour (a blank stage), more for a stage full
 * of things. It weighs the share of the picture that isn't its most common colour, how many colours it
 * uses, and how much detail it has (edges). A game's picture is the best-scoring moment of its play.
 */

/** Below this a picture is (nearly) blank: a card shows the game's name instead. */
export const BLANK = 0.04;

/** `data` is RGBA, `w` × `h` (a small copy of the picture is plenty: 64 × 48). */
export function liveliness(data: ArrayLike<number>, w: number, h: number): number {
  const n = w * h;
  if (!n) return 0;
  const counts = new Map<number, number>();
  const lum = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const r = data[i * 4];
    const g = data[i * 4 + 1];
    const b = data[i * 4 + 2];
    const key = ((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4);
    counts.set(key, (counts.get(key) ?? 0) + 1);
    lum[i] = 0.3 * r + 0.59 * g + 0.11 * b;
  }
  let top = 0;
  let colors = 0;
  for (const c of counts.values()) {
    if (c > top) top = c;
    // A colour counts when it covers a little of the picture, not a stray edge pixel.
    if (c / n > 0.004) colors++;
  }
  let edges = 0;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (x + 1 < w) edges += Math.abs(lum[i] - lum[i + 1]);
      if (y + 1 < h) edges += Math.abs(lum[i] - lum[i + w]);
    }
  }
  const filled = 1 - top / n;
  const variety = Math.min(1, Math.max(0, colors - 1) / 24);
  const detail = Math.min(1, (edges / (2 * n) / 255) * 8);
  return filled * 0.5 + variety * 0.25 + detail * 0.25;
}
