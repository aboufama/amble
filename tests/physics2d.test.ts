// @ts-expect-error Phaser ships its Matter fork as untyped CommonJS.
import M from 'phaser/src/physics/matter-js/CustomMain.js';
import { describe, expect, it } from 'vitest';
import type { Game, TargetDef } from '../src/engine/game';
import { PhysicsWorld, toStage, type Body, type PhysicsOptions } from '../src/engine/physics';
import { MotionAudit } from '../src/engine/motionAudit';
import { Scheduler } from '../src/engine/coroutines';
import { Sprite } from '../src/engine/sprite';
import { missingDynamics, motionGuide, wantsPhysics } from '../src/compiler/motion2d';

// Exercise Phaser's actual Matter fork. Substitute only the display and scene wiring.
function fixture() {
  const engine = M.Engine.create();
  const world = {
    engine, add: (b: Body) => M.Composite.add(engine.world, b), remove: (b: Body) => M.Composite.remove(engine.world, b),
    step: (dt: number) => M.Engine.update(engine, dt),
    on: (_name: string, fn: () => void) => M.Events.on(engine, 'collisionStart', fn),
  };
  const scene = { matter: { world }, add: { image: () => ({
    texture: { key: 'actor' }, setTexture() {}, setPosition() {}, setScale() {}, setOrigin() {},
    setData() {}, setVisible() {}, setAngle() {}, setDepth() {},
  }) } } as unknown as Game['scene'];
  const physics = new PhysicsWorld<string>(scene, M);
  const game = { scene, _physics: physics, height: 360, dt: 1 / 60, _register() {} } as unknown as Game;
  function actor(name = 'Cart', originX = 0.5) {
    const costumes = [4, 11, 11].map((bottom, i) => ({
      name: 'frame' + i, key: 'actor', width: 60, height: 40, originX, originY: 0.5, density: 1,
      mask: { top: 0.1, bottom: bottom / 40, left: 0, right: 0 },
    }));
    return new Sprite(game, { name, run: { direction: 0, size: 100, visible: true, x: 0, y: 45 }, costumes } as unknown as TargetDef);
  }
  function deck(x = 0, y = -4, width = 200, height = 8, opts: PhysicsOptions = {}, angle = 0) {
    return physics.createBody('deck', { x, y }, { width, height }, angle, { type: 'static', ...opts });
  }
  function solve(s: Sprite, ticks = 120) {
    for (let i = 0; i < ticks; i++) { physics.step(); s._fromBody(); }
  }
  return { physics, actor, deck, solve };
}

describe('2D contact and motion', () => {
  it.each([1, 0.65])('keeps visible feet on the ground across different poses at collider scale %s', scale => {
    const { actor, deck, solve } = fixture();
    const s = actor();
    deck();
    s.addPhysics({ fixedRotation: true, scale });
    solve(s);
    const base = s.bounds().bottom;
    expect(Math.abs(base)).toBeLessThan(0.06);
    for (let i = 0; i < 60; i++) {
      s.costume = 1 + i % 3;
      expect(s.bounds().bottom).toBeCloseTo(base, 4);
      expect(s.isOnGround()).toBe(true);
      solve(s, 1);
    }
    const body = s.body;
    s.size = 100;
    s.costume = 2;
    s.flipX = true;
    expect(s.body === body).toBe(true);
    s.velocity.y = 300;
    expect(s.isOnGround()).toBe(false);
    s.costume = 1;
    // A launch changes velocity immediately, but no position step has
    // happened yet. Changing the takeoff pose must not move the feet.
    expect(s.bounds().bottom).toBeCloseTo(base, 4);
    expect(s.velocity.y).toBeCloseTo(300);
    solve(s, 2);
    const height = s.y;
    s.costume = 2;
    expect(s.y).toBe(height);
    expect(s.isOnGround()).toBe(false);
  });

  it('lands a runner on the edge of a narrow ledge and rejects walls, sensors and filtered surfaces', () => {
    const { actor, deck, solve } = fixture();
    const runner = actor('Runner');
    runner.addPhysics({ fixedRotation: true });
    const support = deck(11, -4, 4);
    solve(runner);
    expect(runner.isOnGround()).toBe(true);
    support.collisionFilter.mask = 0;
    deck(0, -4, 140, 8, { sensor: true });
    deck(33.9, 18, 8, 70);
    expect(runner.isOnGround()).toBe(false);
  });

  it('matches tilted surfaces with a mirrored off-center pivot and returns real ray entries', () => {
    const { actor, deck, physics } = fixture();
    const s = actor('Sled', 0.3);
    s.flipX = true;
    s.size = 70;
    s.addPhysics({ fixedRotation: true });
    s.angle = 26;
    const a = 26 * Math.PI / 180;
    expect(s.body!.angle).toBeCloseTo(-a);
    const plane = deck(0, -4 / Math.cos(a), 200, 8, {}, 26);
    s.placeOn(0, Math.tan(a));
    const n = s.groundNormal();
    expect(n?.x).toBeCloseTo(-Math.sin(a));
    expect(n?.y).toBeCloseTo(Math.cos(a));
    s.costume = 2;
    expect(s.isOnGround()).toBe(true);
    const ray = physics.raycast({ x: 0, y: 10 }, { x: 0, y: -25 }, s.body)[0];
    expect(ray.distance).toBeCloseTo(10);
    expect(ray.normal?.y).toBeCloseTo(Math.cos(a));
    expect(ray.point.y).toBeCloseTo(0);
    physics.removeBody(plane);
    deck(0, -100, 40, 200);
    deck(0, -8, 10, 2);
    expect(physics.raycast({ x: 0, y: 10 }, { x: 0, y: -25 }, s.body).map(h => h.distance)).toEqual([10, 17]);
  });

  it('respects material settings and measures a real rebound', () => {
    const { actor, deck, solve } = fixture();
    const tile = deck(0, -4, 200, 8, { friction: 0.07, bounce: 0.7 });
    expect(tile.friction).toBe(0.07);
    const s = actor('Ball');
    s.addPhysics({ fixedRotation: true });
    let upward = 0;
    for (let i = 0; i < 60; i++) { solve(s, 1); upward = Math.max(upward, s.velocity.y); }
    expect(upward).toBeGreaterThan(180);
  });

  it('stops fast bodies on thin platforms without multiplying forces or game time', () => {
    const { physics, deck } = fixture();
    deck(0, -3, 200, 1);
    const puck = physics.createBody('puck', { x: 0, y: 14 }, { width: 10, height: 10 }, 0, { gravity: 0, fixedRotation: true });
    const free = physics.createBody('free', { x: 130, y: 0 }, { width: 20, height: 20 }, 0, { gravity: 0.5, mass: 2 });
    physics.applyForce(free, { x: 1200, y: 0 });
    physics.setVelocity(puck, { x: 0, y: -1800 });
    physics.step();
    expect(toStage(puck.position.x, puck.position.y).y).toBeCloseTo(2.5, 1);
    expect(physics.takeEvents()).toHaveLength(1);
    expect(physics.velocityOf(free).x).toBeCloseTo(10);
    expect(physics.velocityOf(free).y).toBeCloseTo(-800 / 60);
  });

  it('jumps from a rising lift without allowing another jump while airborne', () => {
    const { physics, actor, deck, solve } = fixture();
    const s = actor('Hopper');
    const lift = deck(0, -4, 200, 8, { type: 'kinematic' });
    s.addPhysics({ fixedRotation: true });
    solve(s);
    // Upward world velocity still counts as standing when the lift carries us.
    physics.setVelocity(lift, { x: 0, y: 60 });
    s.velocity.y = 60;
    expect(s.isOnGround()).toBe(true);
    const scheduler = new Scheduler();
    Object.assign(s.game, { _scheduler: scheduler, time: 0, input: { wasPressed: () => true } });
    s.jumpWith('space', 400);
    expect(s.velocity.y).toBeCloseTo(400);
    solve(s, 2);
    const airborne = s.velocity.y;
    expect(airborne).toBeLessThan(400);
    scheduler.stepAll();
    expect(s.velocity.y).toBeCloseTo(airborne);
  });

  it('combines a moving platform’s axis updates and clears stale motion when it stops', () => {
    const { physics, deck } = fixture();
    const lift = deck(0, -3, 200, 8, { type: 'kinematic' });
    physics.place(lift, { x: 2, y: -3 }, 0, true);
    physics.place(lift, { x: 2, y: -2 }, 0, true);
    physics.step();
    expect(physics.velocityOf(lift)).toEqual({ x: 120, y: 60 });
    physics.step();
    expect(Math.hypot(lift.velocity.x, lift.velocity.y)).toBe(0);
  });

  it('preserves launch velocity and applies torque only for off-center forces', () => {
    const { actor, solve } = fixture();
    const s = actor();
    s.velocity.x = 180;
    s.addPhysics({ gravity: 0 });
    solve(s, 1);
    expect(s.x).toBeCloseTo(3);
    expect(s.angle).toBeCloseTo(0);
    s.applyForce(0, 800, { x: s.x + 15, y: s.y });
    s.costume = 2;
    solve(s, 1);
    expect(s.angle).toBeGreaterThan(0);
  });

  it('keeps centered hitboxes and custom airborne motion unchanged', () => {
    const { actor } = fixture();
    const s = actor('Hover', 0.2);
    s.addPhysics({ gravity: 0, fixedRotation: true, align: 'center', scale: 0.5 });
    const body = s.body!;
    const b = s.bounds();
    expect(toStage(body.position.x, body.position.y).y).toBeCloseTo((b.top + b.bottom) / 2);
    s.costume = 2;
    expect(s.y).toBe(45);
    expect(s.groundNormal()).toBeNull();
  });
});

describe('2D generation and play checks', () => {
  it('reports sustained duplicate integration once and accepts ordinary motion and occasional warps', () => {
    const { actor } = fixture();
    const s = actor();
    const problems: string[] = [];
    const audit = new MotionAudit(message => problems.push(message));
    s.velocity.x = 120;
    for (let i = 0; i < 60; i++) {
      audit.before([s]);
      if (i % 5 === 0 || i >= 30) s.x += 2;
      audit.scripted(s, 1 / 60);
      s._integrate(1 / 60);
      if (i < 30) expect(problems).toEqual([]);
    }
    expect(problems).toHaveLength(1);
    expect(problems[0]).toMatch(/Cart.*twice on x/);
  });
  it('scopes the physical tools to relevant requests and retains them across edits', () => {
    expect(motionGuide(['paint a garden'])).toBe('');
    expect(wantsPhysics(['no realistic physics'])).toBe(false);
    expect(motionGuide(['drive across hills with realistic physics'])).toContain('relative speed');
    expect(motionGuide(['Make it better'], ['a jumping platformer'])).toContain('Refinement only');
    expect(motionGuide(['Make it faster'], ['use real physics'])).toContain('groundNormal');
    expect(missingDynamics([{ source: 'class Game { update(){ this.x += 4 } }' }])).toMatch(/Physics was requested/);
    for (const source of ['this.addPhysics()', 'this.v += 6 * dt; this.x += this.v * dt', 'this.velocity.x = 70']) {
      expect(missingDynamics([{ source: 'class Actor {update(dt){' + source + '}}' }])).toBeUndefined();
    }
  });
});
