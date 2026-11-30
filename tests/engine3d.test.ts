// @vitest-environment jsdom
import { beforeAll, describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { Physics, type Body, topAt } from '../src/engine3d/physics';
import { Materials, ModelLibrary, ModelTemplate, partGeometry, readRecipe, standIn } from '../src/engine3d/models';
import { Effects } from '../src/engine3d/effects';
import { hillHeight, presetNamed, PRESETS } from '../src/engine3d/world';
import { meters, type Sprite } from '../src/engine3d/sprite';
import { Game, type GameHost } from '../src/engine3d/game';
import { MODEL_EXAMPLE } from '../src/model3d/prompt';
import { farmPackage, PROPS, RECIPES } from '../dev/engine3d-package';
import type { RunPackage } from '../src/player/protocol';
import { buildRunPackage, packageKey } from '../src/player/package';
import type { Project } from '../src/project/types';

const body = (over: Partial<Body> = {}): Body => ({ x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, radius: 0.3, height: 1, gravity: true, collides: true, grounded: false, ...over });
const steps = (p: Physics, b: Body, n: number) => {
  for (let i = 0; i < n; i++) p.step(b, 1 / 60);
};

describe('3D physics', () => {
  it('falls with gravity and stands on the ground', () => {
    const p = new Physics();
    const b = body({ y: 3 });
    steps(p, b, 15);
    expect(b.y).toBeLessThan(3);
    expect(b.grounded).toBe(false);
    steps(p, b, 60);
    expect(b.y).toBe(0);
    expect(b.vy).toBe(0);
    expect(b.grounded).toBe(true);
  });

  it('lands on a box, and walks off its edge', () => {
    const p = new Physics();
    p.add({ x: 0, z: 0, y: 0, w: 2, d: 2, h: 1, heading: 0, owner: null });
    const b = body({ y: 3 });
    steps(p, b, 90);
    expect(b.y).toBeCloseTo(1, 5);
    expect(b.grounded).toBe(true);
    b.vx = 4;
    steps(p, b, 40);
    expect(b.x).toBeGreaterThan(1.3);
    expect(b.y).toBe(0);
  });

  it('is pushed out of a box it walks into, and its speed into it stops', () => {
    const p = new Physics();
    p.add({ x: 3, z: 0, y: 0, w: 2, d: 2, h: 2, heading: 0, owner: 'crate' });
    const b = body({ grounded: true, vx: 5 });
    let side = false;
    for (let i = 0; i < 60; i++) side = p.step(b, 1 / 60).some((c) => c.owner === 'crate' && c.kind === 'side') || side;
    expect(side).toBe(true);
    expect(b.x).toBeCloseTo(2 - 0.3, 5);
    expect(b.vx).toBe(0);
  });

  it('steps up a low ledge but not a tall one', () => {
    const p = new Physics();
    p.add({ x: 2, z: 0, y: 0, w: 2, d: 4, h: 0.2, heading: 0, owner: null });
    p.add({ x: 2, z: 5, y: 0, w: 2, d: 2, h: 1.5, heading: 0, owner: null });
    const low = body({ grounded: true, vx: 3 });
    steps(p, low, 40);
    expect(low.y).toBeCloseTo(0.2, 5);
    const tall = body({ z: 5, grounded: true, vx: 3 });
    steps(p, tall, 40);
    expect(tall.y).toBe(0);
    expect(tall.x).toBeLessThan(1);
  });

  it('walks up a ramp to its top', () => {
    const p = new Physics();
    const ramp = p.add({ x: 0, z: 2, y: 0, w: 2, d: 4, h: 1, heading: 0, ramp: true, owner: null });
    expect(topAt(ramp, 0, 0)).toBeCloseTo(0, 5);
    expect(topAt(ramp, 0, 4)).toBeCloseTo(1, 5);
    const b = body({ z: -0.5, grounded: true, vz: 3 });
    const heights: number[] = [];
    for (let i = 0; i < 80; i++) {
      p.step(b, 1 / 60);
      heights.push(b.y);
    }
    expect(b.z).toBeCloseTo(3.5, 5);
    expect(b.y).toBeCloseTo(0.875, 2);
    // Smoothly: never a hop of more than a few centimeters per step.
    for (let i = 1; i < heights.length; i++) expect(Math.abs(heights[i] - heights[i - 1])).toBeLessThan(0.06);
  });

  it('turned boxes (walls) push out along their own sides', () => {
    const p = new Physics();
    // A wall along the line x = z (turned 45 degrees), 0.4 thick.
    p.add({ x: 0, z: 0, y: 0, w: 0.4, d: 6, h: 2, heading: 45, owner: null });
    const b = body({ x: 1, z: -1, grounded: true, vx: -3, vz: 3 });
    steps(p, b, 60);
    // Still on its own side of the wall (x - z > 0), against it.
    expect(b.x - b.z).toBeGreaterThan(0);
    expect(Math.abs(b.x - b.z) / Math.SQRT2).toBeCloseTo(0.2 + 0.3, 2);
  });

  it('bumps its head on the underside of a floating box', () => {
    const p = new Physics();
    p.add({ x: 0, z: 0, y: 1.6, w: 2, d: 2, h: 0.5, heading: 0, owner: null });
    const b = body({ grounded: true, vy: 9 });
    let top = 0;
    for (let i = 0; i < 30; i++) {
      p.step(b, 1 / 60);
      top = Math.max(top, b.y + b.height);
    }
    expect(top).toBeLessThanOrEqual(1.6 + 1e-6);
  });

  it('flat in the middle, hills on the horizon', () => {
    expect(hillHeight(10, -20, 9)).toBe(0);
    expect(hillHeight(0, 31, 9)).toBe(0);
    expect(hillHeight(0, 90, 9)).toBeGreaterThan(2);
  });
});

describe('models from recipes', () => {
  const materials = new Materials();

  it('the hen: joints with their mirror copies, one mesh per moving part and finish', () => {
    const t = new ModelTemplate(readRecipe(RECIPES.Hen), materials);
    expect(t.fallback).toBe(false);
    expect(t.joints.map((j) => j.name).sort()).toEqual(['body', 'head', 'leg', 'leg~', 'wing', 'wing~']);
    // body, head (matte + shiny eyes), two legs, two wings.
    expect(t.drawCalls).toBe(7);
    // Every model shares the same few materials (one per finish).
    expect(materials.size).toBeLessThanOrEqual(3);
    expect(t.height).toBeGreaterThan(0.9);
    expect(t.height).toBeLessThan(1.15);
    expect(t.palette[0]).toBe('#fbf4e6');
    expect(['walk', 'idle', 'flap'].every((c) => t.clips.has(c))).toBe(true);
  });

  it('mirrored parts hang on the mirrored joint, at -x', () => {
    const t = new ModelTemplate(readRecipe(RECIPES.Hen), materials);
    t.root.updateMatrixWorld(true);
    const wing = t.root.getObjectByName('wing')!;
    const copy = t.root.getObjectByName('wing~')!;
    const box = (o: THREE.Object3D) => new THREE.Box3().setFromObject(o);
    expect(box(wing).getCenter(new THREE.Vector3()).x).toBeGreaterThan(0.2);
    expect(box(copy).getCenter(new THREE.Vector3()).x).toBeCloseTo(-box(wing).getCenter(new THREE.Vector3()).x, 5);
  });

  it('walking swings mirrored legs in turn, and wings without `alt` together', () => {
    const inst = new ModelTemplate(readRecipe(RECIPES.Hen), materials).instantiate();
    inst.play('walk');
    for (let i = 0; i < 40; i++) inst.update(1 / 60);
    const leg = inst.joints.get('leg')!.rotation.x;
    const other = inst.joints.get('leg~')!.rotation.x;
    expect(Math.abs(leg)).toBeGreaterThan(0.05);
    expect(other).toBeCloseTo(-leg, 5);
    const wing = inst.joints.get('wing')!.rotation.z;
    expect(inst.joints.get('wing~')!.rotation.z).toBeCloseTo(-wing, 5);
  });

  it('copies share the geometry and materials of their model', () => {
    const t = new ModelTemplate(readRecipe(RECIPES.Fox), materials);
    const a = t.instantiate();
    const b = t.instantiate();
    expect(a.meshes.length).toBe(t.drawCalls);
    a.meshes.forEach((m, i) => {
      expect(m.geometry).toBe(b.meshes[i].geometry);
      expect(m.material).toBe(b.meshes[i].material);
    });
  });

  it("builds every shape, and the prompt's worked example", () => {
    const shapes = new ModelTemplate(
      readRecipe(`c a #ff8800
c b #3355ff shiny
c g #ffee00 glow
ball ball 0 .3 0 .3 .3 .3 a
box box .4 .2 0 .3 .2 .3 a round=.3
cyl cyl -.4 .2 0 .2 .4 .2 b
cone cone 0 .8 0 .2 .3 .2 b rx=20
cap cap .8 .1 0 .3 .2 .3 g
pot lathe -.8 0 0 .1,0 .2,.2 .1,.4 a
arm tube 0 .5 .3 .2,.1,0 .1,.2,.1 r=.05>.02 b
sail fin 0 .5 -.3 .04 0,0 .3,0 0,.4 a ry=90`),
      materials,
    );
    expect(shapes.fallback).toBe(false);
    // Three finishes at the root: three meshes.
    expect(shapes.drawCalls).toBe(3);
    const example = new ModelTemplate(readRecipe(MODEL_EXAMPLE), materials);
    expect(example.fallback).toBe(false);
    expect(example.joints.length).toBe(7);
    for (const recipe of [...Object.values(RECIPES), ...Object.values(PROPS)]) expect(new ModelTemplate(readRecipe(recipe), materials).fallback).toBe(false);
  });

  it('a cap is a dome, flat side down, in its box', () => {
    const g = partGeometry({ name: 'c', shape: 'cap', at: [0, 1, 0], size: [0.4, 0.2, 0.4], color: 'a', mirrored: false })!;
    g.computeBoundingBox();
    expect(g.boundingBox!.min.y).toBeCloseTo(0.9, 5);
    expect(g.boundingBox!.max.y).toBeCloseTo(1.1, 5);
    expect(g.boundingBox!.max.x).toBeCloseTo(0.2, 2);
  });

  it('a failed or empty model is a tinted capsule with eyes, never a cube', () => {
    for (const text of ['', 'not a model at all', 'c a #ff0000\nj body 0 .5 0']) {
      const t = new ModelTemplate(readRecipe(text), materials, 'Blob');
      expect(t.fallback).toBe(true);
      expect(t.palette).toContain('#ffffff');
      expect(t.joints.map((j) => j.name)).toEqual(['body', 'foot', 'foot~']);
      expect(standIn('Blob').parts.some((p) => p.shape === 'box')).toBe(false);
      expect(t.clips.has('walk')).toBe(true);
    }
    // Tinted by name, so two broken models don't look the same.
    const tints = new Set(['Ann', 'Bob', 'Cat', 'Dot', 'Eve'].map((n) => standIn(n).colors[0].hex));
    expect(tints.size).toBeGreaterThan(1);
  });

  it('props flatten to one geometry per finish (drawn instanced), at lower detail', () => {
    const lib = new ModelLibrary();
    const tree = lib.get(PROPS.Tree, 'Tree', 'prop');
    expect(tree.flat()).toHaveLength(1);
    const character = lib.get(PROPS.Tree, 'Tree');
    const tris = (t: ModelTemplate) => t.flat().reduce((n, f) => n + (f.geometry.index?.count ?? 0) / 3, 0);
    expect(tris(tree)).toBeLessThan(tris(character) * 0.5);
    expect(lib.get(PROPS.Tree, 'Tree', 'prop')).toBe(tree);
  });
});

describe('effects', () => {
  it('a break throws pieces in the model’s own colours that fall, bounce and go', () => {
    const fx = new Effects();
    fx.shatter(new THREE.Vector3(0, 0.5, 0), 0.6, ['#ffc23c', '#fff6c4']);
    expect(fx.live.pieces).toBeGreaterThan(8);
    expect(fx.live.sparks).toBeGreaterThan(0);
    const colors = new Set<string>();
    const pieces = (fx as unknown as { pieces: { mesh: THREE.InstancedMesh } }).pieces.mesh;
    for (let i = 0; i < pieces.count; i++) {
      const c = new THREE.Color();
      pieces.getColorAt(i, c);
      colors.add(c.getHexString());
    }
    expect([...colors].sort()).toEqual([new THREE.Color('#ffc23c').getHexString(), new THREE.Color('#fff6c4').getHexString()].sort());
    for (let i = 0; i < 120; i++) fx._update(1 / 60);
    expect(fx.live).toEqual({ sparks: 0, pieces: 0 });
  });
});

describe('the 3D game API', () => {
  beforeAll(() => {
    class FakeAudio {
      state = 'running';
      destination = {};
      createGain() {
        return { gain: { value: 1 }, connect() {}, disconnect() {} };
      }
      resume() {
        return Promise.resolve();
      }
    }
    (window as unknown as { AudioContext: unknown }).AudioContext = FakeAudio;
  });

  const make = async (pkg: RunPackage = farmPackage()) => {
    const canvas = document.createElement('canvas');
    const ui = document.createElement('div');
    const host: GameHost = { renderer: null, canvas, uiParent: ui, onStateChange() {}, requestRestart() {} };
    const game = await Game.create(host, pkg);
    return game;
  };
  const run = (game: Game, seconds: number) => {
    for (let i = 0; i < Math.round(seconds * 60); i++) game.tick();
  };

  it('meters, or 2D steps read as centimeters', () => {
    expect(meters(4, 1)).toBe(4);
    expect(meters(250, 1)).toBe(2.5);
    expect(meters(undefined, 3)).toBe(3);
  });

  it('starts the farm: the hero walks with the arrows, relative to the camera', async () => {
    const game = await make();
    game.start();
    const hen = game.sprite('Hen')!;
    expect(hen.height).toBeCloseTo(0.9, 5);
    run(game, 0.2);
    const x0 = hen.x;
    game.input.keyDown('right');
    run(game, 0.5);
    game.input.keyUp('right');
    // The default camera looks from +z: right on screen is +x.
    expect(hen.x - x0).toBeGreaterThan(1.8);
    // It turned (smoothly) to face where it walks.
    expect(hen.heading).toBeCloseTo(90, 0);
    const z0 = hen.z;
    game.input.keyDown('up');
    run(game, 0.4);
    game.input.keyUp('up');
    expect(hen.z).toBeLessThan(z0 - 1.4);
    run(game, 0.3);
    expect(hen.velocity.x).toBe(0);
    game.dispose();
  });

  it('jumps with space, lands, and stands on a box', async () => {
    const game = await make();
    game.start();
    run(game, 0.1);
    const hen = game.sprite('Hen')!;
    hen.setPosition(4, -1.6);
    run(game, 0.1);
    game.input.keyDown('space');
    run(game, 0.05);
    game.input.keyUp('space');
    expect(hen.isOnGround()).toBe(false);
    game.input.keyDown('up');
    run(game, 0.2);
    game.input.keyUp('up');
    run(game, 0.8);
    // The box at (4, -3) is 0.8 tall.
    expect(hen.isOnGround()).toBe(true);
    expect(hen.y).toBeCloseTo(0.8, 5);
    game.dispose();
  });

  it('touching works, and something removed as it touches breaks into pieces', async () => {
    const game = await make();
    game.start();
    run(game, 0.1);
    const hen = game.sprite('Hen')!;
    const egg = game.sprite('Egg')!;
    expect(hen.touching('Egg')).toBe(null);
    hen.setPosition(egg.x + 0.1, egg.z);
    run(game, 1 / 60);
    expect(game.vars.eggs).toBe(1);
    expect(egg.destroyed).toBe(true);
    expect(game.effects.live.pieces).toBeGreaterThan(5);
    game.dispose();
  });

  it('the fox chases the hen and bumps her', async () => {
    const game = await make();
    game.start();
    const fox = game.sprite('Fox')!;
    const hen = game.sprite('Hen')!;
    const d0 = fox.distanceTo(hen);
    run(game, 1);
    expect(fox.distanceTo(hen)).toBeLessThan(d0 - 1.5);
    run(game, 3);
    expect(game.vars.bumps).toBeGreaterThan(0);
    game.dispose();
  });

  it('places and scatters props, instanced, and builds level geometry', async () => {
    const game = await make(farmPackage({ stress: true }));
    game.start();
    const counts = game.world.propCounts();
    expect(Object.values(counts).reduce((a, b) => a + b, 0)).toBe(303);
    const instanced: THREE.InstancedMesh[] = [];
    game.scene.traverse((o) => {
      if ((o as THREE.InstancedMesh).isInstancedMesh && o.parent === game.scene) instanced.push(o as THREE.InstancedMesh);
    });
    // One draw per prop kind and finish, however many there are.
    expect(instanced.length).toBeLessThanOrEqual(8);
    // Ten characters, all drawn by their own models.
    expect(game.sprites().filter((s) => s.name !== 'Egg').length).toBe(10);
    expect(game.world.heightAt(4, -3)).toBeCloseTo(0.8, 5);
    game.dispose();
  });

  it('copies, spawning, shooting and solid sprites', async () => {
    const game = await make();
    game.start();
    run(game, 0.1);
    const chick = game.sprite('Chick')!;
    chick.vars.mood = 'happy';
    (chick as unknown as { pace: number }).pace = 7;
    const copy = chick.clone({ x: 3, z: 3 }) as Sprite;
    expect(copy.isClone).toBe(true);
    expect(copy.x).toBe(3);
    expect(copy.vars.mood).toBe('happy');
    expect((copy as unknown as { pace: number }).pace).toBe(7);
    // Shots fly along the ground and go when they hit (the hen would collect an egg, so the fox throws it).
    const hen = game.sprite('Hen')!;
    hen.setPosition(12, 12);
    const fox = game.sprite('Fox')!;
    fox.setPosition(0, 0);
    const pig = game.sprite('Pig')!;
    pig.setPosition(0, -5);
    let hit: string | null = null;
    const shot = fox.shoot('Egg', { at: pig, speed: 12, hits: 'Pig', onHit: (t) => void (hit = t.name) })!;
    expect(shot.gravity).toBe(false);
    run(game, 0.8);
    expect(hit).toBe('Pig');
    expect(shot.destroyed).toBe(true);
    // A solid sprite blocks others, and they can stand on it.
    pig.setPosition(0, -5);
    pig.beSolid();
    hen.setPosition(0, -3);
    hen.velocity.z = -4;
    run(game, 0.3);
    expect(hen.z).toBeGreaterThan(pig.bounds().max.z - 0.05);
    game.dispose();
  });

  it('wears another of its models by name', async () => {
    const pkg = farmPackage();
    const chick = pkg.targets.find((t) => t.name === 'Chick')!;
    chick.costumes.push({ kind: 'model', name: 'egg', model: RECIPES.Egg, width: 0.4, height: 0.4 });
    const game = await make(pkg);
    const c = game.sprite('Chick')!;
    expect(c.costume).toBe('chick');
    const before = c.palette[0];
    c.costume = 'egg';
    expect(c.costume).toBe('egg');
    expect(c.palette[0]).not.toBe(before);
    expect(c.palette[0]).toBe('#ffc23c');
    // Its height stays its cast height.
    expect(c.height).toBeCloseTo(0.45, 5);
    game.dispose();
  });

  it('every preset sets the sky, light, fog and ground', async () => {
    const game = await make();
    for (const name of Object.keys(PRESETS)) {
      game.world.preset(name);
      expect(game.world.current).toBe(presetNamed(name));
      expect((game.scene.fog as THREE.Fog).color.getHexString()).toBe(new THREE.Color(PRESETS[name].skyBottom).getHexString());
    }
    expect(presetNamed('Sunset')).toBe(PRESETS.sunset);
    expect(presetNamed('a spooky night')).toBe(PRESETS.night);
    game.dispose();
  });
});

describe('3D run packages', () => {
  const sketch = 'data:image/svg+xml;base64,PHN2Zy8+';
  const image = (id: string, name: string, model?: string) => ({ id, name, kind: 'image' as const, dataUrl: sketch, mime: 'image/svg+xml', width: 120, height: 160, resolution: 1, centerX: 60, centerY: 80, ...(model ? { model } : {}) });
  const project = (mode: '2d' | '3d', engine3d?: 1): Project => ({
    format: 'amble',
    version: 1,
    id: 'p',
    title: 'Farm',
    notes: '',
    mode,
    ...(engine3d ? { engine3d } : {}),
    stage: { id: 'stage', name: 'Stage', kind: 'stage', description: '', costumes: [image('t', 'Tree', PROPS.Tree)], sounds: [], currentCostume: 0, blocks: null },
    sprites: [],
    compiled: {
      createdAt: 1,
      model: 'm',
      mode,
      inputHash: 'h',
      summary: '',
      howToPlay: '',
      warnings: [],
      code: [{ targetId: 'hen', targetName: 'Hen', className: 'Hen', source: 'class Hen extends Sprite {}', runSource: 'class Hen extends Sprite {}' }],
      sprites: [{ id: 'hen', name: 'Hen', description: 'a hen', x: 2, y: 0, z: -3, height: 0.9, size: 100, direction: 0, visible: true, rotationStyle: 'all around' }],
      assets: [{ ...image('a', 'hen', RECIPES.Hen), targetId: 'hen', targetName: 'Hen', request: 'a hen' }],
    },
  });

  it('a 3D game wears its models: props on the stage, characters with z and height', () => {
    const pkg = buildRunPackage(project('3d', 1));
    expect(pkg.mode).toBe('3d');
    expect(pkg.targets[0].costumes).toEqual([{ kind: 'model', name: 'Tree', model: PROPS.Tree, width: 1.2, height: 1.6 }]);
    const hen = pkg.targets.find((t) => t.name === 'Hen')!;
    expect(hen).toMatchObject({ x: 2, z: -3, height: 0.9 });
    expect(hen.costumes[0]).toMatchObject({ kind: 'model', model: RECIPES.Hen });
  });

  it('2D games (and Babylon-era 3D projects) still get pictures', () => {
    for (const p of [project('2d'), project('3d')]) {
      const pkg = buildRunPackage(p);
      expect(pkg.mode).toBe('2d');
      expect(pkg.targets.every((t) => t.costumes.every((c) => c.kind === 'image'))).toBe(true);
      expect(pkg.targets.find((t) => t.name === 'Hen')).toMatchObject({ z: 0 });
      expect(pkg.targets.find((t) => t.name === 'Hen')?.height).toBeUndefined();
    }
  });

  it('a changed model (same sketch) changes the package key', () => {
    const a = project('3d', 1);
    const b = project('3d', 1);
    b.stage.costumes[0] = { ...b.stage.costumes[0], model: PROPS.Pine };
    expect(packageKey(a)).not.toBe(packageKey(b));
  });
});
