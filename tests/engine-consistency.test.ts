import { describe, expect, it, vi } from 'vitest';
import { Clock, Body, move, platformer, touches, DT } from '../src/canvas/motion';
import { cycle } from '../src/canvas/world';
import { canvasGame } from '../src/compiler/canvasBuild';
import { planProject } from '../src/compiler/plan';
import { artStyle, STYLE_PRESETS, styleDirection } from '../src/project/styles';
import { burstDefaults } from '../src/engine/particleArt';
import { activeWarnings } from '../src/project/problems';
import { Scheduler } from '../src/engine/coroutines';
import { Sprite } from '../src/engine/sprite';
import { buildRunPackage, packageKey } from '../src/player/package';
import { ideaProject } from '../src/project/idea';
import { pageRules } from '../src/compiler/pageBuild';

describe('2D art and frame consistency', () => {
  it('uses the same style resolver for assets, stage packages and writing a 3D page', () => {
    for (const p of STYLE_PRESETS) {
      const project = ideaProject('run', 2, p.words);
      expect(buildRunPackage(project).artStyle).toBe(p.id);
      expect(pageRules(project)).toContain(styleDirection(p.words));
      expect(burstDefaults(p.id).count).toBeGreaterThan(0);
    }
    expect(artStyle('16-bit side scroller')).toBe('pixel');
    expect(artStyle('synthwave sunset')).toBe('neon');
    expect(artStyle('felt collage')).toBe('paper');
    const p = ideaProject('run', 2, 'pixel');
    expect(packageKey(p)).not.toBe(packageKey({ ...p, stage: { ...p.stage, blocks: ideaProject('run', 2, 'neon').stage.blocks } }));
  });

  it('runs a seven fps loop on the 60 Hz clock without drift or reset on repeated requests', () => {
    const game = { time: 0, _scheduler: new Scheduler() };
    const s = Object.create(Sprite.prototype, { game: { value: game }, costume: { value: '', writable: true } }) as Sprite;
    for (let i = 0; i <= 3600; i++) {
      game.time = i / 60;
      s.animate(['a', 'b', 'c'], 7);
      game._scheduler.stepAll();
      expect(s.costume).toBe('abc'[Math.floor(i * 7 / 60) % 3]);
    }
    expect(game._scheduler.size).toBe(1);
    s.animate(['x', 'y'], 10, false);
    game.time += 0.1;
    game._scheduler.stepAll();
    expect(s.costume).toBe('y');
    game.time += 0.1;
    game._scheduler.stepAll();
    expect(game._scheduler.size).toBe(0);
  });

  it('separates repair history from outstanding warnings and folds repeated diagnostics', () => {
    expect(activeWarnings(['Fixed before the first run: x', 'Reviewed and fixed: y', 'missing art'], [
      { level: 'warn', message: 'missing art' }, { level: 'log', message: 'start' }, { level: 'error', message: 'no sound' },
    ])).toEqual(['missing art', 'no sound']);
  });
});

describe('Canvas simulation', () => {
  it('matches the same input schedule across refresh rates and caps catch-up', () => {
    function simulate(hz: number) {
      const clock = new Clock(), a = new Body('runner', 0, 0, 12, 12);
      const floor = new Body('ground', 0, 10, 1000, 8);
      let ticks = 0;
      for (let i = 0; i < hz * 2; i++) clock.advance(1 / hz, () => {
        platformer(a, ticks < 120 ? 1 : -1, ticks === 52 || ticks === 185, 155, 370);
        move(a, [floor]);
        ticks++;
      });
      return { a, ticks };
    }
    const target = simulate(60);
    expect(target.ticks).toBe(240);
    for (const hz of [24, 30, 75, 90, 120, 144, 240]) expect(simulate(hz)).toEqual(target);
    const tick = vi.fn();
    new Clock().advance(16, tick);
    expect(tick).toHaveBeenCalledTimes(12);
  });

  it('sweeps thin platforms and keeps tangent speed, independent of the order of walls', () => {
    const a = new Body('runner', 0, 0, 10, 10);
    a.vx = 120; a.vy = 10000;
    move(a, [new Body('', 0, 62, 500, 1), new Body('', 0, 35, 500, 1)]);
    expect(a.x).toBeCloseTo(1);
    expect(a.y).toBeCloseTo(29.5);
    expect(a.grounded).toBe(true);
    a.gravity = 900;
    for (let i = 0; i < 120; i++) move(a, [new Body('', 0, 35, 500, 1)]);
    expect(a.y).toBeCloseTo(29.5);
  });

  it('detects crossed pickups but ignores removed actors and warps', () => {
    const a = new Body('runner', 0, 0, 6, 6), b = new Body('item', 20, 0, 2, 2);
    a.vx = 50 / DT;
    move(a, []);
    expect(touches(a, b)).toBe(true);
    a.warp(0, 0);
    expect(touches(a, b)).toBe(false);
    a.warp(20, 0);
    b.active = false;
    expect(touches(a, b)).toBe(false);
  });

  it('supports a buffered jump and a late jump, without an accidental double jump', () => {
    const a = new Body('runner', 0, 0, 12, 12);
    platformer(a, 0, true, 200, 300);
    a.grounded = true;
    platformer(a, 0, false, 200, 300);
    expect(a.vy).toBe(-300);
    a.vy = 75;
    platformer(a, 0, true, 200, 300);
    expect(a.vy).toBe(75);
    a.buffered = 0;
    a.grounded = true;
    platformer(a, 0, false, 200, 300);
    a.grounded = false;
    platformer(a, 0, true, 200, 300);
    expect(a.vy).toBe(-300);
  });

  it('builds registered poses from one asset and keeps art and identity on a code edit', () => {
    const svg = '<svg viewBox="0 0 20 20"><g id="leg-left" data-pivot="4 10"><path d="M4 10V19" stroke="red"/></g></svg>';
    const frames = cycle(svg);
    expect(frames).toHaveLength(12);
    expect(frames[0]).toBe(svg);
    expect(frames[3]).toContain('rotate(-24 4 10)');
    expect(frames[9]).toContain('rotate(24 4 10)');
    const p = ideaProject('jump', 2, 'paper');
    const role = { name: 'Runner', role: 'Hero', width: 20, height: 20, svg };
    const reply = { howToPlay: 'Jump', cast: [role], code: 'class Play extends Stage { start() { this.spawn("Runner",20,30) } update(){} draw(){} }' };
    p.compiled = canvasGame(p, reply, planProject(p), 'test');
    const first = buildRunPackage(p);
    expect(first.runtime).toBe('canvas');
    expect(first.artStyle).toBe('paper');
    p.compiled = canvasGame(p, { ...reply, cast: [{...role, svg: ''}] }, planProject(p), 'test');
    expect(buildRunPackage(p)).toEqual(first);
  });
});

it('resolves embedded spawns, preserves resting contact and clears it on the tick that leaves a ledge', () => {
  const s = new Body('runner', 0, 2, 10, 10);
  const deck = new Body('deck', 0, 8, 20, 6);
  s.gravity = 940;
  move(s, [deck]);
  expect(s.y).toBeCloseTo(0);
  expect(s.grounded).toBe(true);
  s.gravity = 0;
  move(s, [deck]);
  expect(s.grounded).toBe(true);
  s.vx = 2200;
  s.gravity = 940;
  move(s, [deck]);
  expect(s.grounded).toBe(false);
  expect(s.x).toBeGreaterThan(15);
});
