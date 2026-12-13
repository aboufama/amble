import { it, expect } from 'vitest';
import { PerspectiveCamera, Scene, Vector3, Matrix4 } from 'three';
import { controls, fixed, random } from '../src/runtime/v1/core';
import { mouseLook } from '../src/runtime/v1/look';
import { spring, sweep } from '../src/runtime/v1/motion';
import { particles } from '../src/runtime/v1/particles';
import { physics } from '../src/runtime/v1/rigid';
import { isPolish, polishRegression, runtimeGuide } from '../src/compiler/quality';
import { pageDocument } from '../src/player/pageFrame';

it('uses one simulation timeline across displays with bounded stall recovery and reset', () => {
  for (const hz of [24, 30, 60, 90, 120, 144]) {
    let x = 0, draws = 0, alpha = 0;
    const clock = fixed(dt => x += dt * 10, a => { draws++; alpha = a; });
    for (let i = 0; i <= hz * 10; i++) clock.frame(i * 1000 / hz);
    expect(clock.ticks).toBe(600);
    expect(x).toBeCloseTo(100, 8);
    expect(draws).toBe(10 * hz + 1);
    expect(alpha).toBeCloseTo(0);
    clock.frame(20000);
    expect(clock.ticks).toBe(608);
    expect(clock.dropped).toBe(592);
    clock.reset();
    clock.frame(30000);
    expect(clock.ticks + clock.dropped).toBe(0);
  }
});

it('holds two bindings independently, buffers a tap, clears on blur and disposes', () => {
  const win = new EventTarget() as Window;
  const keys = controls({left:['KeyA','ArrowLeft'],right:['KeyD']}, win);
  const send = (type:string,code:string) => win.dispatchEvent(Object.assign(new Event(type),{code}));
  send('keydown','KeyA'); send('keydown','ArrowLeft'); send('keyup','KeyA');
  expect(keys.axis('left','right')).toBe(-1);
  send('keyup','ArrowLeft');
  expect(keys.take('left')).toBe(true);
  expect(keys.take('left')).toBe(false);
  send('keydown','KeyD'); send('blur','');
  expect(keys.down('right') || keys.take('right')).toBe(false);
  keys.dispose(); send('keydown','KeyA');
  expect(keys.down('left')).toBe(false);
});

it('hits a thin collider at speed, misses clear paths, and springs follow elapsed time', () => {
  const box = new Vector3(0,0,0), extents = new Vector3(.01,.5,1);
  const hit = sweep(new Vector3(-10,0,0),new Vector3(10,0,0),box,extents);
  expect(hit?.t).toBeCloseTo(.4995);
  expect(hit?.nx).toBe(-1);
  expect(sweep(new Vector3(10,1,0),new Vector3(-10,1,0),box,extents)).toBeNull();
  const a = spring(0), b = spring(0);
  for (let i=0;i<29;i++) a.step(5,1/60);
  expect(a.step(5,1/60)).toBeCloseTo(b.step(5,.5),8);
  expect(b.snap(-1)).toBe(-1);
});

it('limits live particles, emits by elapsed time and keeps source material independent of randomness', () => {
  const scene = new Scene(), at = new Vector3();
  for (const hz of [30,60,120]) {
    const pool = particles(scene,{capacity:120,life:4,random:random(1),colors:[0xffffff],gravity:0,speed:0});
    const trail = pool.trail(60);
    at.x = 0; trail.step(at,0);
    for (let i=1;i<=hz;i++) {
      at.x = i/hz;
      trail.step(at,1/hz);
      pool.step(1/hz);
    }
    pool.draw();
    expect(pool.mesh.count).toBe(60);
    const m = new Matrix4();
    pool.mesh.getMatrixAt(29,m);
    expect(m.elements[12]).toBeCloseTo(.5);
    pool.burst(at,100000);
    expect(pool.count).toBe(120);
    expect(pool.dropped).toBe(99940);
    pool.step(4); pool.draw();
    expect(pool.mesh.count).toBe(0);
    pool.dispose(); pool.dispose();
    expect(scene.children).toHaveLength(0);
  }
});

it('supports opt-in rigid contacts without touching the legacy import map', async () => {
  const opts = {base:'https://example.org/',origin:'https://example.org',run:true};
  expect(pageDocument('<canvas></canvas>',opts)).not.toContain('/lib/amble/');
  const {world,R,step,dispose} = await physics();
  try {
    world.createCollider(R.ColliderDesc.cuboid(5,.1,5).setTranslation(0,-.1,0));
    const body = world.createRigidBody(R.RigidBodyDesc.dynamic().setTranslation(0,5,0).setCcdEnabled(true));
    world.createCollider(R.ColliderDesc.ball(.25),body);
    for(let i=0;i<240;i++) step(1/60);
    expect(body.translation().y).toBeCloseTo(.25,1);
  } finally { dispose(); }
});

it('limits capabilities by request and distinguishes open polish from an explicit addition', () => {
  expect(runtimeGuide('quiet garden')).not.toContain('/rigid');
  expect(runtimeGuide('tumbling crates')).toContain('/rigid');
  expect(runtimeGuide('change my music', "from 'amble/1/particles'")).toContain('pool.burst');
  expect(isPolish('Make the whole game even better!')).toBe(true);
  expect(isPolish('Make it better by adding inventory')).toBe(false);
  expect(polishRegression("import {particles} from 'amble/1/particles'", "function particles(){}")).toMatch(/engine imports/);
  expect(polishRegression('<canvas>', '<canvas><button>Shop</button>')).toMatch(/controls/);
  expect(polishRegression('<canvas>', '<canvas><script>const x = "KeyG"</script>')).toMatch(/bindings/);
});

it('offers pointer lock for first person aiming and keeps ordinary cameras unchanged', () => {
  for (const ask of ['first-person exploration', 'FPS controls', 'make an FPS', 'lock the mouse', 'aim with the mouse', 'mouse look']) {
    expect(runtimeGuide(ask)).toContain('amble/1/look:');
  }
  expect(runtimeGuide('improve frame rate to 60 fps')).not.toContain('amble/1/look:');
  expect(runtimeGuide('an overhead maze')).toBe('');
});

it('falls back to dragging on denied mouse capture and clears movement on blur', async () => {
  const win = new EventTarget();
  const doc = Object.assign(new EventTarget(), { defaultView: win, pointerLockElement: null });
  const canvas = Object.assign(new EventTarget(), {
    ownerDocument: doc, focus() {}, requestPointerLock: async () => { throw new Error('denied'); },
  });
  const camera = new PerspectiveCamera();
  const look = mouseLook(canvas as unknown as HTMLCanvasElement, camera);
  const down = () => canvas.dispatchEvent(Object.assign(new Event('pointerdown'), {
    button: 0, pointerType: 'mouse', pointerId: 4,
  }));
  const move = () => doc.dispatchEvent(Object.assign(new Event('mousemove'), { movementX: 100, movementY: -10 }));
  down();
  await Promise.resolve();
  expect(look.fallback).toBe(true);
  expect(look.take()).toBe(false);
  move();
  expect(look.yaw).toBe(0);
  down();
  move();
  const dir = camera.getWorldDirection(new Vector3());
  expect(dir.x).toBeGreaterThan(0);
  expect(dir.y).toBeGreaterThan(0);
  expect(look.take()).toBe(false);
  const yaw = look.yaw;
  win.dispatchEvent(new Event('blur'));
  move();
  expect(look.dragging).toBe(false);
  expect(look.yaw).toBe(yaw);
  look.dispose();
  down();
  expect(look.dragging).toBe(false);
});
