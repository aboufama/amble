/**
 * Sprites and the stage of a 3D game. Game code extends them exactly as in 2D
 * (`class Hen extends Sprite { start() {...} update(dt) {...} }`), and the names match 2D wherever
 * the meaning carries over. Units are meters, y is up, play happens on the x/z ground plane, and
 * `heading` is in degrees (0 = facing +z, 90 = facing +x; it grows counter-clockwise seen from above,
 * like a 2D angle).
 */
import * as THREE from 'three';
import type { PlayOptions, SoundHandle } from '../engine/audio';
import type { Coroutine, CoroutineOwner, TimerHandle } from '../engine/coroutines';
import { normalizeKey } from '../engine/input';
import { warnOnce } from '../engine/bridge';
import type { Game, TargetDef } from './game';
import { ONE_SHOT, CLIP_BEATS, type ModelInstance, type ModelTemplate } from './models';
import type { Body, Collider } from './physics';

const DEG = Math.PI / 180;
let nextId = 1;

/** What sprite helpers accept as a target: a sprite, a sprite's name, "mouse" (the ground under the pointer), "random", or a point. */
export type TargetLike = Sprite | string | { x: number; y?: number; z: number };

export interface Point3 {
  x: number;
  y: number;
  z: number;
}

export type Ease = 'linear' | 'easeIn' | 'easeOut' | 'easeInOut' | 'bounce' | 'elastic' | 'back';

export const EASES: Record<Ease, (t: number) => number> = {
  linear: (t) => t,
  easeIn: (t) => t * t,
  easeOut: (t) => 1 - (1 - t) * (1 - t),
  easeInOut: (t) => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2),
  back: (t) => 1 + 2.70158 * Math.pow(t - 1, 3) + 1.70158 * Math.pow(t - 1, 2),
  elastic: (t) => (t === 0 || t === 1 ? t : Math.pow(2, -10 * t) * Math.sin((t * 10 - 0.75) * ((2 * Math.PI) / 3)) + 1),
  bounce: (t) => {
    const n1 = 7.5625;
    const d1 = 2.75;
    if (t < 1 / d1) return n1 * t * t;
    if (t < 2 / d1) return n1 * (t -= 1.5 / d1) * t + 0.75;
    if (t < 2.5 / d1) return n1 * (t -= 2.25 / d1) * t + 0.9375;
    return n1 * (t -= 2.625 / d1) * t + 0.984375;
  },
};

/** Speeds written in 2D's steps (pixels) per second become meters per second (100 steps to a meter). */
export function meters(v: unknown, fallback: number, limit = 60): number {
  const n = Number(v);
  if (!Number.isFinite(n) || n === 0) return n === 0 ? 0 : fallback;
  return Math.abs(n) > limit ? n / 100 : n;
}

/** Set by the game while it constructs an instance, so `super()` without arguments still works. */
let constructing: { game: Game; def: TargetDef } | null = null;

export function withConstruction<T>(game: Game, def: TargetDef, fn: () => T): T {
  const prev = constructing;
  constructing = { game, def };
  try {
    return fn();
  } finally {
    constructing = prev;
  }
}

/** Shared by sprites and the stage: coroutines, timers, messages, sounds. */
export abstract class Entity implements CoroutineOwner {
  readonly game: Game;
  readonly name: string;
  readonly id: number;
  /** @internal */ readonly _def: TargetDef;
  /** @internal */ _destroyed = false;
  /** @internal Deleted this tick while showing: others still touch it until the tick ends. */
  _goneThisTick = false;
  /** @internal */ _hookErrors: Map<string, number> = new Map();
  /** @internal */ _running = new Map<string, Coroutine>();
  private _subs: Array<() => void> = [];
  private _sounds = new Set<SoundHandle>();

  constructor(game?: Game, def?: TargetDef) {
    const ctx = game && def ? { game, def } : constructing;
    if (!ctx) throw new Error('Sprites are created by the game. Use this.game.spawn(name) instead of `new`.');
    this.game = ctx.game;
    this._def = ctx.def;
    this.name = ctx.def.name;
    this.id = nextId++;
  }

  get destroyed(): boolean {
    return this._destroyed;
  }

  /** @internal Starts one of the compiled scripts (see the 2D engine). */
  _script(method: string, restart: boolean, label?: string): Coroutine | null {
    const running = this._running.get(method);
    if (running && !running.done) {
      if (!restart) return running;
      running.stop();
    }
    const fn = (this as unknown as Record<string, unknown>)[method];
    if (typeof fn !== 'function') return null;
    const co = this.game._scheduler.start(this, label ?? method, (fn as () => Generator<unknown, unknown, unknown>).call(this));
    this._running.set(method, co);
    return co;
  }

  /** @internal */
  _divide(a: number, b: number): number {
    const q = Number(a) / Number(b);
    return Number.isFinite(q) ? q : 0;
  }

  /** @internal */
  _compare(a: unknown, op: string, b: unknown): boolean {
    const x = Number(a);
    const y = Number(b);
    if (String(a ?? '').trim() !== '' && String(b ?? '').trim() !== '' && Number.isFinite(x) && Number.isFinite(y)) {
      return op === '<' ? x < y : op === '>' ? x > y : x === y;
    }
    const s = String(a ?? '').toLowerCase();
    const t = String(b ?? '').toLowerCase();
    return op === '<' ? s < t : op === '>' ? s > t : s === t;
  }

  /** Starts a coroutine: `this.run(function* () { ...; yield* this.wait(1); ... })`. */
  run(fn: (this: this) => Generator<unknown, unknown, unknown>): Coroutine {
    return this.game._scheduler.start(this, fn.name || 'run', fn.call(this));
  }

  /** Coroutine helper: animates numeric properties, e.g. `yield* this.tween(this, { size: 150 }, 0.5)`. */
  *tween(target: object, props: Record<string, number>, seconds: number, ease: Ease = 'easeInOut'): Generator<void, void, unknown> {
    const obj = target as Record<string, number>;
    const from: Record<string, number> = {};
    for (const k of Object.keys(props)) from[k] = Number(obj[k]) || 0;
    const fn = EASES[ease] ?? EASES.easeInOut;
    const start = this.game.time;
    const total = Math.max(1e-6, Number(seconds) || 0);
    for (;;) {
      const t = Math.min(1, (this.game.time - start) / total);
      const e = fn(t);
      for (const k of Object.keys(props)) obj[k] = from[k] + (props[k] - from[k]) * e;
      if (t >= 1) return;
      yield;
    }
  }

  /** Coroutine helper: `yield* this.wait(0.5)`. */
  *wait(seconds: number): Generator<void, void, unknown> {
    const until = this.game.time + Math.max(0, Number(seconds) || 0);
    while (this.game.time < until - 1e-9) yield;
  }

  /** Coroutine helper: `yield* this.waitUntil(() => condition)`. */
  *waitUntil(condition: () => unknown, timeout?: number): Generator<void, boolean, unknown> {
    const until = timeout === undefined ? Infinity : this.game.time + timeout;
    while (!condition()) {
      if (this.game.time >= until) return false;
      yield;
    }
    return true;
  }

  /** Calls `fn` once after `seconds` of game time. */
  after(seconds: number, fn: () => void): TimerHandle {
    return this.game._scheduler.after(this, this.game.time, seconds, fn.bind(this), 'after');
  }

  /** Calls `fn` every `seconds` until this is destroyed (or the handle is cancelled). */
  every(seconds: number, fn: () => void): TimerHandle {
    return this.game._scheduler.every(this, this.game.time, seconds, fn.bind(this), 'every');
  }

  random(min: number, max: number): number {
    return this.game.random(min, max);
  }

  broadcast(name: string, data?: unknown): void {
    this.game.broadcast(name, data);
  }

  *broadcastAndWait(name: string, data?: unknown): Generator<void, void, unknown> {
    yield* this.game.broadcastAndWait(name, data);
  }

  /** Listens for a message; the listener goes when this is destroyed. */
  on(name: string, fn: (data: unknown) => unknown): () => void {
    const off = this.game.on(name, fn.bind(this), this);
    this._subs.push(off);
    return off;
  }

  /** @internal */
  _soundKey(name: string): string | null {
    return this.game._findSound(this._def, name);
  }

  playSound(name: string, opts: PlayOptions = {}): SoundHandle {
    const key = this._soundKey(name);
    if (!key) {
      warnOnce(`${this.name}: no sound named "${name}"`);
      return { stop() {}, playing: false };
    }
    const handle = this.game._audio.play(key, opts);
    this._sounds.add(handle);
    return handle;
  }

  *playSoundUntilDone(name: string, opts: PlayOptions = {}): Generator<void, void, unknown> {
    this.playSound(name, opts);
    const key = this._soundKey(name);
    yield* this.wait(key ? this.game._audio.duration(key) / Math.max(0.05, opts.pitch ?? 1) : 0);
  }

  stopSounds(): void {
    this._sounds.forEach((h) => h.stop());
    this._sounds.clear();
  }

  /** @internal */
  _teardown(): void {
    this._subs.forEach((off) => off());
    this._subs = [];
    this.stopSounds();
  }
}

export interface Vector3Like {
  x: number;
  y: number;
  z: number;
  set(x: number, y: number, z: number): void;
}

export interface WalkOptions {
  /** Degrees per second it turns toward where it walks (default 720). */
  turnSpeed?: number;
  /** Turn to face where it walks (default true). */
  face?: boolean;
  /** Left and right turn it, up and down go forward and back (default: only when the camera is behind it or in its eyes). */
  tank?: boolean;
  /** Hold the mouse or a finger down to walk toward it (phones and tablets). Default true. */
  touch?: boolean;
}

export interface ShootOptions {
  /** A sprite, a name (the nearest showing), "mouse", a point, or a heading in degrees (default: its own heading). */
  at?: TargetLike | number | null;
  /** Meters per second (default 14). */
  speed?: number;
  /** Meters it flies before it goes (default 40). */
  range?: number;
  hits?: string | string[];
  onHit?: (this: Sprite, target: Sprite, shot: Sprite) => unknown;
  /** Aim where a moving target will be (default true). */
  lead?: boolean;
}

interface Fx {
  kind: 'pop' | 'squash' | 'spin';
  t: number;
  dur: number;
  amount: number;
}

const RESERVED = new Set(['game', 'name', 'id', 'isClone', 'object']);

/**
 * Base class for every sprite of a 3D game. Its look is its cast entry's model, `height` meters
 * tall at size 100. Characters fall with gravity and stand on the ground, boxes and ramps.
 */
export class Sprite extends Entity {
  isClone = false;
  vars: Record<string, any> = {};
  /** Leave without the default break when this goes away as it touches something. */
  quietExit = false;
  /** The Three.js object that draws it (its feet at its position, turned by its heading). */
  readonly object: THREE.Group;
  /** @internal */ readonly _body: Body;
  /** @internal */ _model: ModelInstance;
  /** @internal */ _touchedAt = -1;
  /** @internal */ _blob = -1;
  private readonly _pose = new THREE.Group();
  private readonly _fit = new THREE.Group();
  private _heading = 0;
  private _size = 100;
  private _visible = true;
  /** Meters tall at size 100. */
  private _baseHeight = 1;
  private _solid: Collider | null = null;
  private _walking: Coroutine | null = null;
  private _jumping: Coroutine | null = null;
  private _auto: string | null = null;
  private _override: { clip: string; until: number } | null = null;
  private _fx: Fx[] = [];
  private _flashUntil = -1;
  private _flashMaterial: THREE.Material | null = null;
  private _materials: THREE.Material[] = [];
  private _bubble: HTMLDivElement | null = null;
  private _bubbleUntil = Infinity;
  private _shatteredAt = -1;
  private _costumeName = '';
  private _airSpeed = 0;
  private readonly _prev = new THREE.Vector3();
  private readonly _velocityProxy: Vector3Like;

  constructor(game?: Game, def?: TargetDef) {
    super(game, def);
    const run = this._def.run;
    const look = this.game._lookOf(this._def, run.costumeNumber);
    this._costumeName = look.name;
    this._baseHeight = look.height;
    this._model = look.template.instantiate();
    this.object = new THREE.Group();
    this.object.name = this.name;
    this.object.userData.amble = this;
    this._fit.add(this._model.object);
    this._pose.add(this._fit);
    this.object.add(this._pose);
    this._materials = this._model.meshes.map((m) => m.material as THREE.Material);
    const x = Number(run.x) || 0;
    const z = Number(run.z) || 0;
    this._body = {
      x,
      y: this.game._physics.surfaceBelow(x, z, 1e6),
      z,
      vx: 0,
      vy: 0,
      vz: 0,
      radius: 0.3,
      height: 1,
      gravity: true,
      collides: true,
      grounded: true,
    };
    this._heading = Number(run.direction) || 0;
    this._size = Number(run.size) || 100;
    this._visible = run.visible !== false;
    const self = this;
    this._velocityProxy = {
      get x() {
        return self._body.vx;
      },
      set x(v: number) {
        self._body.vx = Number(v) || 0;
      },
      get y() {
        return self._body.vy;
      },
      set y(v: number) {
        self._body.vy = Number(v) || 0;
        if (v > 0) self._body.grounded = false;
      },
      get z() {
        return self._body.vz;
      },
      set z(v: number) {
        self._body.vz = Number(v) || 0;
      },
      set(x: number, y: number, z: number) {
        self.velocity = { x, y, z };
      },
    };
    this._refit();
    this._model.play(this._model.has('idle') ? 'idle' : null);
    this._blob = this.game.effects.blobs.take();
    this._prev.set(this._body.x, this._body.y, this._body.z);
    this.game._register(this);
    this._sync();
  }

  // ---------- position & heading ----------

  /** Across, in meters. */
  get x(): number {
    return this._body.x;
  }
  set x(v: number) {
    this._body.x = Number(v) || 0;
  }
  /** Up: its feet's height above the ground (0 = on the ground). */
  get y(): number {
    return this._body.y;
  }
  set y(v: number) {
    this._body.y = Number(v) || 0;
    this._body.grounded = false;
  }
  /** Along the ground, toward the camera (meters; -z is away, up the screen). */
  get z(): number {
    return this._body.z;
  }
  set z(v: number) {
    this._body.z = Number(v) || 0;
  }
  /** Where it is, as { x, y, z }. */
  get position(): Point3 {
    return { x: this._body.x, y: this._body.y, z: this._body.z };
  }
  /** Moves it to (x, z), and up to y when given (otherwise onto whatever is there). */
  setPosition(x: number, z: number, y?: number): void {
    this._body.x = Number(x) || 0;
    this._body.z = Number(z) || 0;
    this._body.y = y === undefined ? this.game._physics.surfaceBelow(this._body.x, this._body.z, this._body.y + this.height * 0.5, this._body.radius) : Number(y) || 0;
    this._body.grounded = y === undefined;
    this._prev.set(this._body.x, this._body.y, this._body.z);
  }
  /** Jumps to a target (sprite, name, "mouse", "random", or a point). */
  goTo(target: TargetLike): void {
    const p = this.game._resolvePoint(target, this);
    if (p) this.setPosition(p.x, p.z, this.gravity ? undefined : p.y);
  }

  /** Facing, in degrees: 0 = +z (toward the camera), 90 = +x, 180 = away, -90 = -x. */
  get heading(): number {
    return this._heading;
  }
  set heading(deg: number) {
    this._heading = normalizeDeg(Number(deg) || 0);
  }
  /** 2D's name for its facing (the same as heading). */
  get angle(): number {
    return this._heading;
  }
  set angle(deg: number) {
    this.heading = deg;
  }
  /** Turns by `degrees` (counter-clockwise seen from above, like a 2D angle). */
  turn(degrees: number): void {
    this.heading = this._heading + (Number(degrees) || 0);
  }
  /** Moves `distance` meters the way it faces. */
  moveForward(distance: number): void {
    const d = Number(distance) || 0;
    const h = this._heading * DEG;
    this._body.x += Math.sin(h) * d;
    this._body.z += Math.cos(h) * d;
  }
  /** Moves at a right angle to its facing (positive: to its right). */
  moveSideways(distance: number): void {
    const d = Number(distance) || 0;
    const h = (this._heading - 90) * DEG;
    this._body.x += Math.sin(h) * d;
    this._body.z += Math.cos(h) * d;
  }
  /** Turns to face a target (along the ground). */
  pointTowards(target: TargetLike): void {
    const p = this.game._resolvePoint(target, this);
    if (!p || (Math.abs(p.x - this.x) < 1e-6 && Math.abs(p.z - this.z) < 1e-6)) return;
    this.heading = Math.atan2(p.x - this.x, p.z - this.z) / DEG;
  }
  /** The heading toward a target. */
  directionTo(target: TargetLike): number {
    const p = this.game._resolvePoint(target, this);
    return p ? Math.atan2(p.x - this.x, p.z - this.z) / DEG : this._heading;
  }
  /** Meters to a target (Infinity if there is none). */
  distanceTo(target: TargetLike): number {
    const p = this.game._resolvePoint(target, this);
    return p ? Math.hypot(p.x - this.x, p.y - this.y, p.z - this.z) : Infinity;
  }
  /** Moves up to `step` meters toward a target along the ground. True once it is there. */
  moveTowards(target: TargetLike, step: number): boolean {
    const p = this.game._resolvePoint(target, this);
    if (!p) return false;
    const dx = p.x - this.x;
    const dz = p.z - this.z;
    const dist = Math.hypot(dx, dz);
    if (dist <= step || dist === 0) {
      this._body.x = p.x;
      this._body.z = p.z;
      return true;
    }
    this._body.x += (dx / dist) * step;
    this._body.z += (dz / dist) * step;
    return false;
  }
  /** Coroutine helper: glides to a target over `seconds`. */
  *glideTo(target: TargetLike, seconds: number, ease: Ease = 'easeInOut'): Generator<void, void, unknown> {
    const p = this.game._resolvePoint(target, this);
    if (!p) return;
    const props: Record<string, number> = { x: p.x, z: p.z };
    if (!this.gravity && typeof target === 'object' && target !== null && 'y' in target && typeof target.y === 'number') props.y = target.y;
    yield* this.tween(this, props, seconds, ease);
  }

  /** Meters per second, { x, y, z }: `this.velocity.x = 3` or `this.velocity = { x: 0, y: 6, z: -2 }`. */
  get velocity(): Vector3Like {
    return this._velocityProxy;
  }
  set velocity(v: { x?: number; y?: number; z?: number }) {
    if (v.x !== undefined) this._body.vx = Number(v.x) || 0;
    if (v.y !== undefined) this.velocity.y = Number(v.y) || 0;
    if (v.z !== undefined) this._body.vz = Number(v.z) || 0;
  }

  /** Falls and lands on things (on by default; off for things that float or fly). */
  get gravity(): boolean {
    return this._body.gravity;
  }
  set gravity(on: boolean) {
    this._body.gravity = Boolean(on);
  }

  /** Stands on something (the ground, a box, a ramp, a solid sprite). */
  isOnGround(): boolean {
    return this._body.grounded;
  }

  // ---------- controls ----------

  /**
   * From now on the player steers it: "arrow keys", "WASD", "arrows and WASD", "left and right
   * arrows", "A and D" or "the mouse". Arrows move relative to the camera (up is away from it), it
   * turns smoothly toward where it walks, and plays "walk" while it moves and "idle" when still.
   * speed: meters per second (default 4).
   */
  walkWith(controls = 'arrow keys', speed = 4, opts: WalkOptions = {}): void {
    this._walking?.stop();
    const c = String(controls).toLowerCase();
    const both = c.includes('arrow') && c.includes('wasd');
    const letters = !both && (c === 'wasd' || c === 'a and d');
    const sideways = c === 'left and right arrows' || c === 'a and d';
    const mouse = c.includes('mouse');
    const v = meters(speed, 4);
    const turnSpeed = Number(opts.turnSpeed) > 0 ? Number(opts.turnSpeed) : 720;
    const input = this.game.input;
    const key = (arrow: string, letter: string) => ((both ? input.isDown(arrow) || input.isDown(letter) : input.isDown(letters ? letter : arrow)) ? 1 : 0);
    this.game.camera._default(this);
    const fwd = new THREE.Vector3();
    this._walking = this.run(function* walk() {
      for (;;) {
        let mx = 0;
        let mz = 0;
        const dx = mouse ? 0 : key('right', 'd') - key('left', 'a');
        const dy = mouse || sideways ? 0 : key('up', 'w') - key('down', 's');
        const camera = this.game.camera;
        const tank = opts.tank ?? camera._turnsWithTarget(this);
        if (tank && !mouse) {
          this.heading = this._heading - dx * (turnSpeed / 4) * this.game.dt;
          const h = this._heading * DEG;
          mx = Math.sin(h) * dy;
          mz = Math.cos(h) * dy;
        } else {
          camera.forward(fwd);
          // Right on screen is forward × up.
          mx = -fwd.z * dx + fwd.x * dy;
          mz = fwd.x * dx + fwd.z * dy;
          if (!dx && !dy && (mouse || opts.touch !== false) && input.mouse.down) {
            const p = this.game.pointer;
            const tx = p.x - this.x;
            const tz = p.z - this.z;
            const d = Math.hypot(tx, tz);
            if (d > Math.max(0.15, v * this.game.dt)) {
              mx = tx / d;
              mz = tz / d;
            }
          }
        }
        const len = Math.hypot(mx, mz);
        if (len > 1) {
          mx /= len;
          mz /= len;
        }
        this._body.vx = mx * v;
        this._body.vz = mz * v;
        if (len > 0.01 && opts.face !== false && !tank) this._turnToward(Math.atan2(mx, mz) / DEG, turnSpeed * this.game.dt);
        yield;
      }
    });
  }

  /** From now on the key makes it jump when it stands on something. power: meters per second upward (default 8). */
  jumpWith(key = 'space', power = 8): void {
    this._jumping?.stop();
    this.gravity = true;
    const k = normalizeKey(key);
    const v = meters(power, 8, 40);
    this._jumping = this.run(function* jump() {
      for (;;) {
        if (this.game.input.wasPressed(k) && this.isOnGround()) this.jump(v);
        yield;
      }
    });
  }

  /** Jumps now (when on the ground): `power` meters per second upward. */
  jump(power = 8): void {
    if (!this.isOnGround()) return;
    this._body.vy = meters(power, 8, 40);
    this._body.grounded = false;
    if (this._model.has('jump')) this.play('jump');
    this._startFx('squash', 0.22, -0.12);
  }

  /** Others can't pass through it, and can stand on it. */
  beSolid(): void {
    if (this._solid) return;
    this._solid = this.game._physics.add({ x: this.x, z: this.z, y: this.y, w: 1, d: 1, h: 1, heading: 0, owner: this });
    this._body.self = this._solid;
    this._updateSolid();
  }

  // ---------- looks ----------

  /** Plays one of its model's clips ("idle", "walk", "run", "jump", "attack", "hurt", "flap"...). For `seconds` when given; attack, hurt and jump play once. */
  play(clip: string, seconds?: number): void {
    const name = String(clip);
    if (!this._model.has(name)) {
      if (!['idle', 'walk', 'run', 'jump', 'attack', 'hurt', 'flap'].includes(name)) warnOnce(`${this.name}: its model has no "${name}" clip. Clips: ${[...this._model.template.clips.keys()].join(', ') || 'none'}`);
      return;
    }
    const once = ONE_SHOT.has(name) ? 1 / (CLIP_BEATS[name] ?? 1.5) : Infinity;
    const length = seconds !== undefined && Number(seconds) > 0 ? Number(seconds) : once;
    this._override = { clip: name, until: this.game.time + length };
  }

  /** Stops a clip started with play() (walking and standing take over again). */
  stopClip(): void {
    this._override = null;
  }

  /** Its model's name (a costume of kind "model"). Set by name or 1-based number to wear another of its models. */
  get costume(): string {
    return this._costumeName;
  }
  set costume(value: string | number) {
    const list = this._def.run.costumes;
    let index = typeof value === 'number' ? Math.round(value) - 1 : list.findIndex((c) => c.name === value);
    if (index < 0 && typeof value === 'string') index = list.findIndex((c) => c.name.toLowerCase() === value.toLowerCase());
    if (index < 0 || index >= list.length || list[index].kind !== 'model') {
      warnOnce(`${this.name}: no model named "${value}". Models: ${list.filter((c) => c.kind === 'model').map((c) => c.name).join(', ') || 'none'}`);
      return;
    }
    if (list[index].name === this._costumeName) return;
    const look = this.game._lookOf(this._def, index + 1);
    this._costumeName = list[index].name;
    this._wear(look.template, look.height);
  }

  /** 2D's falling: in 3D, gravity is on (it is already, for characters). */
  fallWithGravity(): void {
    this.gravity = true;
  }

  /** Keeps it on the flat play area (within `radius` meters of the middle, default 30). */
  keepOnStage(radius = 30): void {
    const r = Math.hypot(this.x, this.z);
    if (r > radius) {
      this._body.x *= radius / r;
      this._body.z *= radius / r;
    }
  }

  /** Is it out of the camera's view? */
  isOffStage(): boolean {
    return !this.game._inView(this.bounds());
  }

  /** Percent of its own height (100 = its cast height). */
  get size(): number {
    return this._size;
  }
  set size(v: number) {
    this._size = Math.max(0, Number(v) || 0);
    this._refit();
  }

  /** Its height in meters now (its cast height times size). */
  get height(): number {
    return this._baseHeight * (this._size / 100);
  }

  get visible(): boolean {
    return this._visible;
  }
  set visible(v: boolean) {
    if (this._visible && !v && !this._destroyed) this._breakIfTouched();
    this._visible = Boolean(v);
    if (!this._visible) this._hideBubble();
  }
  show(): void {
    this.visible = true;
  }
  hide(): void {
    this.visible = false;
  }

  /** Flashes a colour for a moment (default white): a hit, a pickup. */
  flash(color = '#ffffff'): void {
    this._flashMaterial = this.game._flashMaterial(color);
    this._flashUntil = this.game.time + 0.1;
    for (const m of this._model.meshes) m.material = this._flashMaterial;
  }

  /** A squash and a bounce back (a landing, a hit). */
  squash(amount = 0.25): void {
    this._startFx('squash', 0.38, Math.max(-0.6, Math.min(0.6, Number(amount) || 0.25)));
  }

  /** A quick full turn. */
  spin(turns = 1): void {
    this._startFx('spin', 0.5 * Math.max(0.25, Math.abs(Number(turns) || 1)), Number(turns) || 1);
  }

  /** Its model's colours ("#rrggbb", most used first): use them for its effects, so they match it. */
  get palette(): string[] {
    return [...this._model.template.palette];
  }

  /** Breaks it into small pieces of its own colours that fly apart. Doesn't remove it (destroy() does). */
  shatter(): void {
    if (!this._visible || this._shatteredAt === this.game.time) return;
    this._shatteredAt = this.game.time;
    const box = this.bounds();
    const center = new THREE.Vector3((box.min.x + box.max.x) / 2, (box.min.y + box.max.y) / 2, (box.min.z + box.max.z) / 2);
    const size = Math.max(box.max.x - box.min.x, box.max.y - box.min.y, box.max.z - box.min.z);
    this.game.effects.shatter(center, size, this.palette, new THREE.Vector3(this._body.vx, Math.max(0, this._body.vy), this._body.vz));
  }

  /** Speech bubble above it; `say("")` hides it. With `seconds`, it goes by itself. */
  say(text: unknown, seconds?: number): void {
    const s = text === null || text === undefined ? '' : String(text);
    if (!s) {
      this._hideBubble();
      return;
    }
    if (!this._bubble) this._bubble = this.game.ui.createBubble();
    this._bubble.textContent = s;
    this._bubble.style.display = this._visible ? '' : 'none';
    this._bubbleUntil = seconds !== undefined && Number(seconds) > 0 ? this.game.time + Number(seconds) : Infinity;
    this.game._bubbles.add(this);
  }

  /** Coroutine helper: says something for `seconds`. */
  *sayFor(text: unknown, seconds: number): Generator<void, void, unknown> {
    this.say(text);
    yield* this.wait(seconds);
    this.say('');
  }

  private _hideBubble(): void {
    if (this._bubble) this._bubble.style.display = 'none';
    this.game._bubbles.delete(this);
  }

  /** @internal Puts the bubble over its head (stage coordinates). */
  _updateBubble(): void {
    if (!this._bubble || this._bubble.style.display === 'none') return;
    if (this.game.time >= this._bubbleUntil) {
      this._hideBubble();
      return;
    }
    const top = this.object.position.clone();
    top.y += this.height * 1.08;
    const p = this.game._toStage(top);
    if (!p) {
      this._bubble.style.visibility = 'hidden';
      return;
    }
    this._bubble.style.visibility = '';
    const width = this._bubble.offsetWidth;
    const want = 240 + p.x;
    const x = width ? Math.min(480 - 4 - width / 2, Math.max(4 + width / 2, want)) : want;
    this._bubble.style.left = `${x}px`;
    this._bubble.style.setProperty('--tail', width ? `${Math.min(width - 14, Math.max(14, width / 2 + want - x))}px` : '50%');
    this._bubble.style.top = `${180 - p.y - 6}px`;
  }

  // ---------- sensing ----------

  /** The box around what its model draws, in the world (turned with its heading). */
  bounds(): THREE.Box3 {
    const t = this._model.template;
    const s = this._scale();
    const b = t.bbox;
    const h = this._heading * DEG;
    const cos = Math.cos(h);
    const sin = Math.sin(h);
    let minX = Infinity;
    let maxX = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;
    for (const lx of [b.min.x * s, b.max.x * s])
      for (const lz of [b.min.z * s, b.max.z * s]) {
        const wx = lx * cos + lz * sin;
        const wz = -lx * sin + lz * cos;
        minX = Math.min(minX, wx);
        maxX = Math.max(maxX, wx);
        minZ = Math.min(minZ, wz);
        maxZ = Math.max(maxZ, wz);
      }
    const x = this._body.x;
    const z = this._body.z;
    const y = this._body.y;
    return new THREE.Box3(new THREE.Vector3(x + minX, y, z + minZ), new THREE.Vector3(x + maxX, y + (b.max.y - b.min.y) * s, z + maxZ));
  }

  /**
   * Is it touching something (the boxes around their models overlap)? Returns the first sprite it
   * touches (or null). target: a name, a sprite, a list of either, or nothing (any sprite).
   * Also `touching("ground")` and `touching("mouse")` (true or false).
   */
  touching(target?: TargetLike | TargetLike[] | 'ground' | 'mouse' | 'edge'): Sprite | boolean | null {
    if (target === 'ground') return this.isOnGround();
    if (target === 'edge') return false;
    if (!this._visible || this._destroyed) return target === 'mouse' ? false : null;
    if (target === 'mouse') return this.game._pick(this.game.input.mouse.screenX, this.game.input.mouse.screenY) === this;
    const a = this.bounds();
    shrink(a, 0.08);
    for (const other of this.game._candidates(target, this)) {
      const b = other.bounds();
      shrink(b, 0.08);
      if (a.intersectsBox(b)) {
        this._touchedAt = other._touchedAt = this.game.time;
        return other;
      }
    }
    return null;
  }

  // ---------- spawning ----------

  /** Makes a copy (position, heading, size and fields) and runs its onSpawn(). opts override: { x, z, y, heading, size, ... }. */
  clone(opts: Record<string, unknown> = {}): Sprite | null {
    return this.game._cloneFrom(this, opts);
  }

  /** Removes it from the game (after onDestroy). Gone as it touches something, it breaks into pieces. */
  destroy(): void {
    if (!this._destroyed && this._visible) this._breakIfTouched();
    this.game._destroy(this);
  }

  /**
   * Fires a copy of the sprite `name` from here along the ground toward `at` (a sprite, a name, a
   * point, "mouse", or a heading in degrees; its own heading when left out), at `speed` meters per
   * second. With `hits`, the first one it touches gets `onHit(target, shot)` and the shot goes
   * (unless onHit returns false). Returns the shot.
   */
  shoot(name: string, opts: ShootOptions = {}): Sprite | null {
    const game = this.game;
    const speed = meters(opts.speed, 14, 80);
    const range = meters(opts.range, 40, 200);
    let dir = this._heading;
    const target = opts.at instanceof Sprite ? opts.at : typeof opts.at === 'string' && opts.at !== 'mouse' && opts.at !== 'random' ? game._nearest(opts.at, this) : null;
    if (typeof opts.at === 'number') dir = opts.at;
    else if (opts.at !== undefined && opts.at !== null) {
      const p = target ? target.position : game._resolvePoint(opts.at as TargetLike, this);
      if (!p) return null;
      let aim = { x: p.x, z: p.z };
      if (target && opts.lead !== false) {
        const vx = target._body.vx;
        const vz = target._body.vz;
        const t = Math.hypot(p.x - this.x, p.z - this.z) / speed;
        aim = { x: p.x + vx * Math.min(2, t), z: p.z + vz * Math.min(2, t) };
      }
      dir = Math.atan2(aim.x - this.x, aim.z - this.z) / DEG;
    }
    const h = dir * DEG;
    const out = this._body.radius + 0.1;
    const shot = game.spawn(name, { x: this.x + Math.sin(h) * out, z: this.z + Math.cos(h) * out, y: this.y + this.height * 0.45, heading: dir, gravity: false });
    if (!shot) return null;
    shot._body.collides = false;
    shot._body.vx = Math.sin(h) * speed;
    shot._body.vz = Math.cos(h) * speed;
    shot._body.vy = 0;
    const hits = opts.hits === undefined ? null : Array.isArray(opts.hits) ? opts.hits : [opts.hits];
    const onHit = opts.onHit;
    const start = { x: shot.x, z: shot.z };
    shot.run(function* fly(this: Sprite) {
      for (;;) {
        if (hits) {
          const hit = this.touching(hits);
          if (hit instanceof Sprite) {
            const keep = onHit ? onHit.call(this, hit, this) : undefined;
            if (keep !== false) {
              this.destroy();
              return;
            }
          }
        }
        if (Math.hypot(this.x - start.x, this.z - start.z) > range) {
          this.destroy();
          return;
        }
        yield;
      }
    });
    return shot;
  }

  // ---------- internals ----------

  /** Model units to meters. */
  private _scale(): number {
    return (this._baseHeight / this._model.template.height) * (this._size / 100);
  }

  private _refit(): void {
    const t = this._model.template;
    const s = this._scale();
    this._fit.scale.setScalar(s);
    this._fit.position.y = -t.bbox.min.y * s;
    const footprint = Math.min(t.bbox.max.x - t.bbox.min.x, t.bbox.max.z - t.bbox.min.z) * s;
    this._body.radius = Math.max(0.06, Math.min(3, footprint * 0.45));
    this._body.height = Math.max(0.05, this.height);
    this._updateSolid();
  }

  private _updateSolid(): void {
    const c = this._solid;
    if (!c) return;
    const b = this.bounds();
    c.x = (b.min.x + b.max.x) / 2;
    c.z = (b.min.z + b.max.z) / 2;
    c.y = b.min.y;
    c.w = Math.max(0.05, b.max.x - b.min.x);
    c.d = Math.max(0.05, b.max.z - b.min.z);
    c.h = Math.max(0.05, b.max.y - b.min.y);
  }

  private _turnToward(want: number, maxStep: number): void {
    const diff = ((want - this._heading + 540) % 360) - 180;
    this.heading = this._heading + Math.max(-maxStep, Math.min(maxStep, diff));
  }

  private _startFx(kind: Fx['kind'], dur: number, amount: number): void {
    this._fx = this._fx.filter((f) => f.kind !== kind);
    this._fx.push({ kind, t: 0, dur, amount });
  }

  /** @internal Things spawned while the game runs pop in. */
  _popIn(): void {
    this._startFx('pop', 0.32, 1);
  }

  /** @internal A gone-as-it-touches break: pieces of its colours (unless the game made its own burst there). */
  private _breakIfTouched(): void {
    if (this.quietExit || this._touchedAt < 0 || this.game.time - this._touchedAt > 0.25) return;
    if (this.game.defaultJuice === false) return;
    const b = this.bounds();
    const size = Math.max(b.max.x - b.min.x, b.max.y - b.min.y);
    if (this.game.effects._burstNear((b.min.x + b.max.x) / 2, (b.min.y + b.max.y) / 2, (b.min.z + b.max.z) / 2, Math.max(1, size))) return;
    this._touchedAt = -1;
    this.shatter();
  }

  /** @internal Before the tick's scripts: where it was (to draw between ticks). */
  _beginTick(): void {
    this._prev.set(this._body.x, this._body.y, this._body.z);
  }

  /** @internal One physics step, then its looks for this tick. */
  _step(dt: number): void {
    const body = this._body;
    const wasGrounded = body.grounded;
    if (!wasGrounded) this._airSpeed = Math.min(this._airSpeed, body.vy);
    const contacts = this.game._physics.step(body, dt);
    this._updateSolid();
    if (!wasGrounded && body.grounded) {
      const impact = -this._airSpeed;
      if (impact > 3.5) this._startFx('squash', 0.34, Math.min(0.32, impact * 0.025));
      this._airSpeed = 0;
    }
    if (body.grounded) this._airSpeed = 0;
    for (const c of contacts) if (c.owner instanceof Sprite && c.owner !== this) this.game._collide(this, c.owner, c.kind);
    // Anything that goes along the ground walks (runs when fast), flaps in the air if it can, else stands.
    if (dt > 0) {
      const speed = Math.hypot(body.x - this._prev.x, body.z - this._prev.z) / dt;
      const h = Math.max(0.2, this.height);
      if (!body.grounded && body.gravity && this._model.has('flap') && body.vy < 0.5) this._auto = 'flap';
      else if (speed > 0.15 * h + 0.1) this._auto = speed > h * 3.4 && this._model.has('run') ? 'run' : 'walk';
      else this._auto = 'idle';
      this._model.tempo = Math.max(0.6, Math.min(1.9, speed / (h * 2.2)));
    }
    this._animate(dt);
  }

  /** @internal Its clip (one it was told to play, else walking or standing), flash and squash for this step. */
  _animate(dt: number): void {
    if (this._override && this.game.time >= this._override.until) this._override = null;
    const auto = this._auto && this._model.has(this._auto) ? this._auto : this._auto === 'run' && this._model.has('walk') ? 'walk' : null;
    this._model.play(this._override?.clip ?? auto ?? (this._model.has('idle') ? 'idle' : null));
    this._model.update(dt);
    if (this._flashUntil >= 0 && this.game.time >= this._flashUntil) {
      this._flashUntil = -1;
      this._model.meshes.forEach((m, i) => (m.material = this._materials[i]));
    }
    this._applyFx(dt);
  }

  private _applyFx(dt: number): void {
    let sx = 1;
    let sy = 1;
    let spin = 0;
    for (const f of this._fx) {
      f.t += dt;
      const t = Math.min(1, f.t / f.dur);
      if (f.kind === 'pop') {
        const s = EASES.back(t);
        sx *= s;
        sy *= s;
      } else if (f.kind === 'squash') {
        // A damped spring: squat, stretch a little, settle.
        const k = f.amount * Math.cos(t * Math.PI * 2.2) * (1 - t);
        sy *= 1 - k;
        sx *= 1 + k * 0.6;
      } else if (f.kind === 'spin') spin += EASES.easeInOut(t) * 360 * f.amount;
    }
    this._fx = this._fx.filter((f) => f.t < f.dur);
    this._pose.scale.set(sx, sy, sx);
    this._pose.rotation.y = spin * DEG;
  }

  /** @internal Where it is drawn this frame (between the last tick and this one). */
  _drawnAt(out: THREE.Vector3): THREE.Vector3 {
    return out.copy(this.object.position);
  }

  /** @internal Places the Three.js object for this frame. */
  _sync(alpha = 1): void {
    const b = this._body;
    const o = this.object;
    const far = Math.abs(b.x - this._prev.x) + Math.abs(b.z - this._prev.z) > 3;
    if (far || alpha >= 1) o.position.set(b.x, b.y, b.z);
    else o.position.set(this._prev.x + (b.x - this._prev.x) * alpha, this._prev.y + (b.y - this._prev.y) * alpha, this._prev.z + (b.z - this._prev.z) * alpha);
    o.rotation.y = this._heading * DEG;
    const shown = this._visible && !this._destroyed;
    o.visible = shown;
    if (this._blob >= 0) {
      const floor = this.game._physics.surfaceBelow(o.position.x, o.position.z, o.position.y + 0.05, b.radius);
      this.game.effects.blobs.set(this._blob, o.position.x, floor, o.position.z, b.radius * 2.6, o.position.y - floor, shown && this.height > 0.02);
    }
  }

  /** @internal */
  _dispose(): void {
    this._teardown();
    this._hideBubble();
    this._bubble?.remove();
    this.game._physics.remove(this._solid);
    this.game.effects.blobs.release(this._blob);
    this._blob = -1;
    this.object.removeFromParent();
  }

  /** @internal Copies the look and fields of `src` (a clone). */
  _copyFrom(src: Sprite): void {
    this._body.x = src._body.x;
    this._body.y = src._body.y;
    this._body.z = src._body.z;
    this._body.vx = src._body.vx;
    this._body.vy = src._body.vy;
    this._body.vz = src._body.vz;
    this._body.gravity = src._body.gravity;
    this._body.collides = src._body.collides;
    this._body.grounded = src._body.grounded;
    this._heading = src._heading;
    this._size = src._size;
    if (src._costumeName !== this._costumeName) this.costume = src._costumeName;
    this._baseHeight = src._baseHeight;
    this._visible = src._visible;
    this._refit();
    for (const key of Object.keys(src)) {
      if (key.startsWith('_') || RESERVED.has(key)) continue;
      const value = (src as unknown as Record<string, unknown>)[key];
      if (typeof value === 'function') continue;
      (this as unknown as Record<string, unknown>)[key] = value;
    }
    this.vars = { ...src.vars };
    this._prev.set(this._body.x, this._body.y, this._body.z);
  }

  /** @internal Changes its model (a costume of kind "model"). */
  _wear(template: ModelTemplate, height: number): void {
    this._model.object.removeFromParent();
    this._model = template.instantiate();
    this._fit.add(this._model.object);
    this._materials = this._model.meshes.map((m) => m.material as THREE.Material);
    this._baseHeight = height;
    this._refit();
  }
}

/** Base class for the stage (game-wide scripts: the world, waves, the HUD): `class Level extends Stage { ... }`. */
export class Stage extends Entity {
  /** The world: `this.world.preset("sunset")` (the same as this.game.world). */
  get world() {
    return this.game.world;
  }
  /** @internal */
  _dispose(): void {
    this._teardown();
  }
}

function shrink(b: THREE.Box3, k: number): void {
  const dx = (b.max.x - b.min.x) * k * 0.5;
  const dz = (b.max.z - b.min.z) * k * 0.5;
  b.min.x += dx;
  b.max.x -= dx;
  b.min.z += dz;
  b.max.z -= dz;
}

export function normalizeDeg(deg: number): number {
  let d = deg % 360;
  if (d > 180) d -= 360;
  if (d <= -180) d += 360;
  return d;
}
