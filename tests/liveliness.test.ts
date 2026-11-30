import { describe, expect, it } from 'vitest';
import { BLANK, liveliness } from '../src/project/liveliness';

const W = 64;
const H = 48;

/** A picture filled by `color(x, y)` → [r, g, b]. */
function picture(color: (x: number, y: number) => [number, number, number]): Uint8ClampedArray {
  const data = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const [r, g, b] = color(x, y);
      data.set([r, g, b, 255], (y * W + x) * 4);
    }
  }
  return data;
}

describe("a game's picture", () => {
  const blank = liveliness(picture(() => [255, 255, 255]), W, H);
  // One small character on a white stage (the stage before a game that draws its world starts).
  const lone = liveliness(picture((x, y) => (x > 28 && x < 34 && y > 20 && y < 28 ? [200, 60, 60] : [255, 255, 255])), W, H);
  // A world: sky, hills, ground, and things all over.
  const busy = liveliness(
    picture((x, y) => {
      if ((x * 7 + y * 3) % 23 < 3) return [240, 200, 40];
      if (y > 34) return [110, 80, 50];
      if (y > 26 + Math.round(Math.sin(x / 5) * 4)) return [70, 160, 80];
      return [120 + y * 2, 180 + y, 240];
    }),
    W,
    H,
  );

  it('is blank for one flat colour, and never pictures a card then', () => {
    expect(blank).toBeLessThan(BLANK);
  });

  it('scores a stage full of things far above a lone character on white', () => {
    expect(lone).toBeGreaterThan(blank);
    expect(busy).toBeGreaterThan(lone * 3);
    expect(busy).toBeLessThanOrEqual(1);
  });
});
