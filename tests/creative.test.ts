import { describe, expect, it } from 'vitest';
import { creativeSeed, sparksGuide } from '../src/compiler/sparks';
import { maskFromAlpha } from '../src/engine/visuals';
import { sketchArrow, sketchRing } from '../src/components/sketch';
import { toBinary } from '../src/components/mail';

describe('creative seeds', () => {
  it('draws three different kinds of spark, differently each time', () => {
    let x = 0.1;
    const rand = () => (x = (x * 9301 + 0.49297) % 1);
    const a = creativeSeed(rand);
    const b = creativeSeed(rand);
    expect(a.sparks).toHaveLength(3);
    expect(a).not.toEqual(b);
    expect(sparksGuide(a)).toContain(a.sparks[2]);
    expect(sparksGuide(a)).toMatch(/never change what the author said/);
  });
});

describe('where a drawing is', () => {
  it('finds the box around the drawn pixels, and their colour', () => {
    const w = 10;
    const h = 8;
    const rgba = new Uint8ClampedArray(w * h * 4);
    // A red block from (2,1) to (6,5); the rest is empty margin.
    for (let y = 1; y <= 5; y++)
      for (let x = 2; x <= 6; x++) rgba.set([255, 0, 0, 255], (y * w + x) * 4);
    const m = maskFromAlpha(rgba, w, h);
    expect(m.left).toBeCloseTo(0.2);
    expect(m.right).toBeCloseTo(0.3);
    expect(m.top).toBeCloseTo(1 / 8);
    expect(m.bottom).toBeCloseTo(2 / 8);
    expect(m.color).toBe(0xff0000);
    expect(m.palette).toEqual([0xff0000]);
    expect(m.bits[1 * w + 2]).toBe(1);
    expect(m.bits[0]).toBe(0);
  });

  it('counts an empty picture as all there (so it can still be touched)', () => {
    const m = maskFromAlpha(new Uint8ClampedArray(4 * 4 * 4), 4, 4);
    expect(m.bits.every((b) => b === 1)).toBe(true);
  });
});

describe('hand-drawn arrows', () => {
  it('runs from one point to the other with an open arrowhead, the same for the same seed', () => {
    const a = sketchArrow({ x: 0, y: 0 }, { x: 200, y: 0 }, 42, 0.12);
    expect(a.d.startsWith('M0.0,0.0')).toBe(true);
    expect(a.d).toContain('L200.0,0.0');
    expect((a.d.match(/M/g) ?? []).length).toBe(2);
    expect(sketchArrow({ x: 0, y: 0 }, { x: 200, y: 0 }, 42, 0.12)).toEqual(a);
    expect(a.d2).not.toBe(a.d);
    expect(a.spots.length).toBeGreaterThan(4);
    expect(sketchRing({ x: 50, y: 50 }, 40, 30, 7)).toMatch(/^M/);
  });
});

describe('a change, mailed', () => {
  it('turns the words into bytes in binary', () => {
    expect(toBinary('hi')).toBe('01101000 01101001');
  });
});
