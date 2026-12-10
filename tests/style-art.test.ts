import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { STYLE_ART_IDS, StyleArt } from '../src/components/StyleArt';
import { STYLE_PRESETS } from '../src/project/styles';

describe("the art styles' pictures", () => {
  const draw = (id: string) => renderToStaticMarkup(createElement(StyleArt, { id }));

  it('has one for every style, and none for a style it does not know', () => {
    expect(STYLE_ART_IDS.sort()).toEqual(STYLE_PRESETS.map((p) => p.id).sort());
    expect(draw('no-such-style')).toBe('');
  });

  it('is a whole drawing that points only at its own parts', () => {
    for (const id of STYLE_PRESETS.map((p) => p.id)) {
      const svg = draw(id);
      expect(svg, id).toMatch(/^<svg class="style-art" viewBox="0 0 96 72"/);
      // Drawn with some care: more than a few shapes.
      expect((svg.match(/<(?:path|circle|ellipse|rect|polygon)\b/g) ?? []).length, id).toBeGreaterThanOrEqual(7);
      const ids = [...svg.matchAll(/ id="([^"]+)"/g)].map((m) => m[1]);
      expect(new Set(ids).size, id).toBe(ids.length);
      // Everything it refers to is its own, and is there.
      for (const [, ref] of svg.matchAll(/url\(#([^)]+)\)/g)) expect(ids, `${id}: ${ref}`).toContain(ref);
      for (const made of ids) expect(made, id).toMatch(/^sa[a-zA-Z0-9]+$/);
      // Nothing from outside the picture.
      expect(svg, id).not.toMatch(/https?:|<image|href=/);
      // Path data is numbers and commands only.
      for (const [, d] of svg.matchAll(/ d="([^"]+)"/g)) expect(d, id).toMatch(/^[MmLlHhVvCcSsQqTtAaZz0-9\s,.\-]+$/);
    }
  });

  it('gives two pictures of one style different ids, so both can be on a page', () => {
    const two = renderToStaticMarkup(createElement('div', null, createElement(StyleArt, { id: 'clay' }), createElement(StyleArt, { id: 'clay' })));
    const ids = [...two.matchAll(/ id="([^"]+)"/g)].map((m) => m[1]);
    expect(ids.length).toBeGreaterThan(4);
    expect(new Set(ids).size).toBe(ids.length);
  });
});
