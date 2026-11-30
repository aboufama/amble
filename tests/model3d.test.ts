// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { expandModel, MODEL_EXAMPLE, MODEL_LIMITS, modelSoFar, modelSystem, modelUser, parseModel, recipeLines, sketchLayout, sketchSvg, watchModel, type ModelRecipe } from '../src/model3d';

const HEN = parseModel(MODEL_EXAMPLE);

describe('parseModel', () => {
  it('reads the worked example whole', () => {
    expect(HEN.colors.map((c) => c.id)).toEqual(['w', 'r', 'y', 'k']);
    expect(HEN.colors[3]).toEqual({ id: 'k', hex: '#2a2238', finish: 'shiny' });
    expect(HEN.joints.find((j) => j.name === 'leg')).toEqual({ name: 'leg', at: [0.11, 0.3, 0], mirror: true });
    expect(HEN.joints.find((j) => j.name === 'head')?.parent).toBe('body');
    expect(HEN.parts).toHaveLength(MODEL_EXAMPLE.split('\n').filter((l) => !/^[cja] /.test(l)).length);
    const beak = HEN.parts.find((p) => p.name === 'beak')!;
    expect(beak).toMatchObject({ shape: 'cone', at: [0, 0.82, 0.38], size: [0.12, 0.14, 0.1], color: 'y', joint: 'head', rot: [90, 0, 0] });
    const comb = HEN.parts.find((p) => p.name === 'comb')!;
    expect(comb).toMatchObject({ shape: 'fin', thick: 0.07, rot: [0, 90, 0] });
    expect(comb.outline).toHaveLength(7);
    expect(HEN.parts.find((p) => p.name === 'leg')).toMatchObject({ shape: 'tube', path: [[0, -0.15, 0.04], [0, -0.14, -0.03]], radius: [0.035, 0.03], mirror: true });
    expect(HEN.clips.map((c) => c.name)).toEqual(['idle', 'walk', 'flap']);
    expect(HEN.clips[1].motions[0]).toEqual({ joint: 'leg', channel: 'rx', amp: 32, alt: true, freq: 1 });
    expect(HEN.clips[0].motions[1]).toMatchObject({ joint: 'head', freq: 0.5 });
  });

  it('skips bad lines and keeps the good ones', () => {
    const r = parseModel(['c a #ff0000', 'hello there', 'c b #nothex', 'j', 'x ball 1 2', 'blob sphere 0 0 0 1 1 1 a', 'ok ball 0 .5 0 .4 .4 .4 a', 'a walk nowhere rx 20', '// a note', 'two box 0 .2 0 .2 .2 .2 a'].join('\n'));
    expect(r.colors).toHaveLength(1);
    expect(r.parts.map((p) => p.name)).toEqual(['ok', 'two']);
    expect(r.clips).toEqual([]);
  });

  it('clamps numbers and counts', () => {
    const r = parseModel(['c a #abc', 'big box 9 -9 0 20 -3 0 a round=3 rx=270', 'j hip 0 99 0', 'a walk hip rx 900 x50'].join('\n'));
    expect(r.colors[0].hex).toBe('#aabbcc');
    const big = r.parts[0];
    expect(big.at).toEqual([4, -4, 0]);
    expect(big.size).toEqual([4, 3, 0.01]);
    expect(big.round).toBe(0.5);
    expect(big.rot).toEqual([-90, 0, 0]);
    expect(r.joints[0].at[1]).toBe(4);
    expect(r.clips[0].motions[0]).toMatchObject({ amp: 180, freq: 8 });
    const many = Array.from({ length: 60 }, (_, i) => `p${i} ball 0 ${i / 100} 0 .1 .1 .1 a`).join('\n');
    expect(parseModel(`c a #ffffff\n${many}`).parts).toHaveLength(MODEL_LIMITS.parts);
    const colors = Array.from({ length: 12 }, (_, i) => `c k${i} #0000${String(i).padStart(2, '0')}`).join('\n');
    expect(parseModel(colors).colors).toHaveLength(MODEL_LIMITS.colors);
    const lines = Array.from({ length: 60 }, (_, i) => `j j${i} 0 0 0`).join('\n');
    expect(parseModel(lines).joints).toHaveLength(MODEL_LIMITS.lines);
    const points = Array.from({ length: 20 }, (_, i) => `.1,${i / 20}`).join(' ');
    expect(parseModel(`c a #fff000\nv lathe 0 0 0 ${points} a`).parts[0].profile).toHaveLength(MODEL_LIMITS.profilePoints);
  });

  it('falls back on unknown colours, joints and parents', () => {
    const r = parseModel(['c skin #f0c090', 'c dark #222222', 'j neck 0 .8 0 @ghost', 'head ball 0 1 0 .4 .4 .4 purple @neck', 'hat cap 0 1.2 0 .3 .1 .3 dark @nowhere', 'x ball 0 .1 0 .1 .1 .1 #00ff00'].join('\n'));
    expect(r.joints[0].parent).toBeUndefined();
    expect(r.parts[0]).toMatchObject({ color: 'skin', joint: 'neck' });
    expect(r.parts[1].color).toBe('dark');
    expect(r.parts[1].joint).toBeUndefined();
    // A part may give a hex: it becomes a colour of its own.
    expect(r.colors[2]).toEqual({ id: '#00ff00', hex: '#00ff00', finish: 'matte' });
    // No colours at all: one is made up.
    expect(parseModel('a ball 0 0 0 1 1 1 x').colors).toHaveLength(1);
  });

  it('mirrors joints and parts, a mirrored part on a mirrored joint going with its copy', () => {
    const r = parseModel(['c a #ffffff', 'j hip .1 .3 0 mirror', 'j knee .1 .15 0 @hip mirror', 'j head 0 .8 0', 'leg cyl .1 .15 0 .05 .3 .05 a @hip mirror', 'eye ball .1 .9 .2 .05 .05 .05 a @head mirror', 'ear fin .1 1 0 .02 0,0 .1,.1 0,.2 a @head mirror ry=20', 'a walk hip rx 30 alt', 'a walk hip rz 5', 'a idle head ry 10'].join('\n'));
    const solid = expandModel(r);
    expect(solid.joints.map((j) => j.name)).toEqual(['hip', 'hip~', 'knee', 'knee~', 'head']);
    expect(solid.joints[1]).toMatchObject({ at: [-0.1, 0.3, 0], mirrored: true });
    expect(solid.joints[3].parent).toBe('hip~');
    const legs = solid.parts.filter((p) => p.name === 'leg');
    expect(legs.map((p) => [p.joint, p.at[0]])).toEqual([['hip', 0.1], ['hip~', -0.1]]);
    const eyes = solid.parts.filter((p) => p.name === 'eye');
    expect(eyes.map((p) => [p.joint, p.at[0]])).toEqual([['head', 0.1], ['head', -0.1]]);
    const ear = solid.parts.filter((p) => p.name === 'ear')[1];
    expect(ear.outline).toEqual([[-0, 0], [-0.1, 0.1], [-0, 0.2]]);
    expect(ear.rot).toEqual([0, -20, -0]);
    const walk = solid.clips[0].motions;
    expect(walk).toEqual([
      { joint: 'hip', channel: 'rx', amp: 30, freq: 1 },
      { joint: 'hip~', channel: 'rx', amp: -30, freq: 1 },
      { joint: 'hip', channel: 'rz', amp: 5, freq: 1 },
      { joint: 'hip~', channel: 'rz', amp: -5, freq: 1 },
    ]);
    expect(solid.clips[1].motions).toHaveLength(1);
  });

  it('puts a thing on the -x side of a mirrored joint on its copy (a sword in the other hand)', () => {
    const r = parseModel(['c a #ffffff', 'j arm .2 .5 0 mirror', 'j sword -.25 .4 .1 @arm', 'blade box -.25 .6 .1 .05 .3 .02 a @sword', 'hilt box -.25 .4 .1 .1 .05 .05 a @arm', 'cuff ball .2 .4 0 .1 .1 .1 a @arm'].join('\n'));
    expect(r.joints[1].parent).toBe('arm~');
    expect(r.parts.map((p) => p.joint)).toEqual(['sword', 'arm~', 'arm']);
    expect(parseModel(recipeLines(r))).toEqual(r);
  });

  it('keeps the finished lines of a recipe cut off part way', () => {
    const cut = MODEL_EXAMPLE.slice(0, MODEL_EXAMPLE.indexOf('beak cone') + 18);
    const partial = parseModel(cut, { partial: true });
    expect(partial.parts.map((p) => p.name)).toEqual(['body', 'head', 'comb']);
    // Read whole, the half line is still skipped when it can't be a part.
    expect(parseModel(MODEL_EXAMPLE.slice(0, MODEL_EXAMPLE.indexOf('beak cone') + 6)).parts).toHaveLength(3);
  });

  it('is forgiving about how lines are written', () => {
    const r = parseModel('{"model":"c a #ff8800\\n- arm tube .2 .5 0 .1, .1, 0  .1,-.1,0 r=.06 > .04 a @ sh mirror\\nj sh .2 .5 0 mirror\\n3. wing fin 0 0 0 .05 0 0 .3 0 .2 .2 a"}');
    expect(r.parts).toHaveLength(2);
    expect(r.parts[0]).toMatchObject({ shape: 'tube', path: [[0.1, 0.1, 0], [0.1, -0.1, 0]], radius: [0.06, 0.04], joint: 'sh', mirror: true });
    expect(r.parts[1].outline).toEqual([[0, 0], [0.3, 0], [0.2, 0.2]]);
  });
});

describe('recipeLines', () => {
  it('round-trips a recipe', () => {
    const again = parseModel(recipeLines(HEN));
    expect(again).toEqual(HEN);
    expect(recipeLines(again)).toBe(recipeLines(HEN));
    const odd: ModelRecipe = parseModel(['c a #123456 glow', 'j s .2 .5 0 mirror', 'arm tube .2 .5 0 .1,.1,0 0,-.2,.05 r=.06>.04 a @s mirror', 'v lathe 0 0 0 .2,0 .3,.4 0,.6 a', 'f fin 0 0 0 .05 0,0 .3,0 .2,.2 a rx=90', 'b box 0 0 0 .3 .2 .1 a round=.25 ry=-30', 'a jump s y .2 x.5'].join('\n'));
    expect(parseModel(recipeLines(odd))).toEqual(odd);
  });

  it('writes numbers short', () => {
    expect(recipeLines(parseModel('c a #ffffff\nb ball 0 0.5 -0.25 1.2 .333333 .1 a'))).toBe('c a #ffffff\nb ball 0 .5 -.25 1.2 .333 .1 a');
  });
});

describe('watchModel', () => {
  it('reports the parts as the JSON reply streams in, escapes and all, and once more when done', () => {
    const reply = JSON.stringify({ model: MODEL_EXAMPLE });
    const seen: Array<[number, boolean]> = [];
    const feed = watchModel((recipe, done) => seen.push([recipe.parts.length, done]));
    for (let i = 1; i <= reply.length; i += 7) feed(reply.slice(0, i));
    feed(reply);
    const total = HEN.parts.length;
    expect(seen[seen.length - 1]).toEqual([total, true]);
    const counts = seen.map(([n]) => n);
    expect(counts).toEqual([...counts].sort((a, b) => a - b));
    expect(seen.filter(([, d]) => !d).length).toBeGreaterThanOrEqual(total - 1);
    // A line is reported only once it is finished.
    expect(seen[0][0]).toBe(1);
  });

  it('reads a reply cut on an escape, and plain recipe text', () => {
    expect(modelSoFar('{"model":"c a #fff000\\nb ball 0 0 0 1 1 1 a\\')).toEqual({ text: 'c a #fff000\nb ball 0 0 0 1 1 1 a', done: false });
    const got: number[] = [];
    const feed = watchModel((r) => got.push(r.parts.length));
    feed('c a #fff000\nb ball 0 0 0 1 1 1 a\nc2 ball 0 1');
    feed('c a #fff000\nb ball 0 0 0 1 1 1 a\nc2 ball 0 1 0 1 1 1 a', true);
    expect(got).toEqual([1, 2]);
  });
});

describe('sketchSvg', () => {
  const box = { width: 120, height: 160 };

  it('is a valid SVG of the asked size', () => {
    const svg = sketchSvg(HEN, box);
    const doc = new DOMParser().parseFromString(svg, 'image/svg+xml');
    expect(doc.querySelector('parsererror')).toBeNull();
    const root = doc.documentElement;
    expect(root.tagName).toBe('svg');
    expect(root.getAttribute('width')).toBe('120');
    expect(root.getAttribute('viewBox')).toBe('0 0 120 160');
    expect(svg).not.toMatch(/NaN|Infinity|undefined/);
  });

  it('draws every part, mirror copies included, and the shadow', () => {
    const svg = sketchSvg(HEN, box);
    const doc = new DOMParser().parseFromString(svg, 'image/svg+xml');
    const parts = expandModel(HEN).parts.length;
    const drawn = [...doc.querySelectorAll('ellipse, path')].filter((e) => e.getAttribute('fill')?.startsWith('url('));
    expect(drawn).toHaveLength(parts);
    expect(sketchLayout(HEN, box).drawn).toHaveLength(parts);
    for (const shape of ['ball', 'box', 'cyl', 'cone', 'cap', 'lathe', 'tube', 'fin']) {
      const r = parseModel(`c a #ff0000\nx ${shape} 0 .5 0 ${shape === 'lathe' ? '.2,0 .3,.3 0,.5' : shape === 'tube' ? '.1,.2,0 0,.2,.1 r=.05' : shape === 'fin' ? '.05 0,0 .3,0 .2,.3' : '.4 .4 .4'} a`);
      expect(r.parts, shape).toHaveLength(1);
      expect(new DOMParser().parseFromString(sketchSvg(r, box), 'image/svg+xml').querySelectorAll('[fill^="url("]'), shape).toHaveLength(1);
    }
  });

  it('fits the box, feet at the bottom', () => {
    for (const size of [{ width: 96, height: 96 }, { width: 300, height: 120 }, { width: 80, height: 240 }]) {
      const layout = sketchLayout(HEN, size);
      const pts: Array<[number, number]> = [];
      for (const d of [...layout.drawn.map((x) => x.piece), layout.shadow!]) {
        if (d.kind === 'shape') d.polys.forEach((p) => pts.push(...p));
        else {
          const a = (d.angle * Math.PI) / 180;
          const hw = Math.hypot(d.rx * Math.cos(a), d.ry * Math.sin(a));
          const hh = Math.hypot(d.rx * Math.sin(a), d.ry * Math.cos(a));
          pts.push([d.c[0] - hw, d.c[1] - hh], [d.c[0] + hw, d.c[1] + hh]);
        }
      }
      const xs = pts.map((p) => p[0]);
      const ys = pts.map((p) => p[1]);
      expect(Math.min(...xs)).toBeGreaterThanOrEqual(0);
      expect(Math.max(...xs)).toBeLessThanOrEqual(size.width);
      expect(Math.min(...ys)).toBeGreaterThanOrEqual(0);
      expect(Math.max(...ys)).toBeLessThanOrEqual(size.height);
      // It touches the bottom margin, and fills the box one way or the other.
      expect(size.height - Math.max(...ys)).toBeLessThan(size.height * 0.08);
      expect(Math.max(Math.max(...xs) - Math.min(...xs), (Math.max(...ys) - Math.min(...ys)) * (size.width / size.height))).toBeGreaterThan(size.width * 0.8);
    }
  });

  it('shows a band (a hat band, a belt) around what it wraps, its top hidden inside', () => {
    const hat = parseModel(['c k #222233', 'c r #e23344', 'crown cyl 0 .95 0 .36 .4 .36 k', 'band cyl 0 .82 0 .38 .08 .38 r', 'brim cyl 0 .76 0 .6 .04 .6 k'].join('\n'));
    const layout = sketchLayout(hat, box);
    expect(layout.drawn.map((d) => d.part.name)).toEqual(['brim', 'crown', 'band']);
    expect(layout.wraps).toHaveLength(1);
    const doc = new DOMParser().parseFromString(sketchSvg(hat, box), 'image/svg+xml');
    expect(doc.querySelectorAll('clipPath')).toHaveLength(1);
    // The crown is drawn once more over the band, all but the band's side.
    expect(doc.querySelectorAll('[clip-path]')).toHaveLength(1);
  });

  it('draws an empty recipe as an empty picture', () => {
    expect(sketchSvg(parseModel(''), { width: 10, height: 10 })).toBe('<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10" viewBox="0 0 10 10"></svg>');
  });
});

describe('the prompt', () => {
  it('carries the example, the look and the moves', () => {
    expect(modelSystem()).toContain(MODEL_EXAMPLE);
    expect(modelSystem('neon glow on dark')).toContain('neon glow on dark');
    const user = modelUser({ name: 'Fox', description: 'an orange fox', moves: ['Run', 'walk', 'jump', 'run'], height: 0.8, gameTitle: 'Woods' });
    expect(user).toContain('Clips: idle, walk, run, jump.');
    expect(user).toContain('Build: Fox: an orange fox');
  });
});
