import { facingOf, type Facing } from '../project/facing';
import type * as Phaser from 'phaser';
import type { SoundHandle, PlayOptions } from './audio';
import type { Coroutine, CoroutineOwner, TimerHandle } from './coroutines';
import type { Body, PhysicsOptions, Point } from './physics';
import { toStage, toWorld } from './physics';
import { parseColor, supportContour, type Costume } from './visuals';
import { warnOnce } from './bridge';
import { normalizeKey } from './input';
import type { Game, TargetDef } from './game';

const DEG = Math.PI / 180;
let nextId = 1;

// Matter's broad-phase bounds include projected velocity. Use the actual
// vertices to keep the contact plane steady when the pose changes.
function contactHeight(body: Body, normal: Point): number {
  let low = Infinity;
  for (const v of body.vertices!) low = Math.min(low, normal.x * v.x - normal.y * v.y);
  return low;
}

/** What sprite helpers accept as a target: a sprite, a sprite's name, "mouse", "random", or a point. */
export type TargetLike = Sprite | string | { x: number; y: number };

/** How `shoot` fires (see Sprite.shoot). */
export interface ShootOptions {
  at?: TargetLike | number | null;
  /** Pixels per second (default 500). */
  speed?: number;
  /** Where the shot starts (default: the shooter's position). */
  from?: TargetLike;
  /** Aim where a moving target will be (default true). */
  lead?: boolean;
  /** Degrees per second the shot may turn toward its target (default 0: flies straight). */
  homing?: number;
  /** Pixels it flies before it's removed (default 1500). */
  range?: number;
  hits?: string | string[];
  onHit?: (this: Sprite, target: Sprite, shot: Sprite) => unknown;
}

/** Where to aim from `from` so a shot at `speed` meets a target at `p` moving at `v` (pixels per second). */
export function intercept(from: { x: number; y: number }, speed: number, p: { x: number; y: number }, v: { x: number; y: number }): { x: number; y: number } {
  const dx = p.x - from.x;
  const dy = p.y - from.y;
  const a = v.x * v.x + v.y * v.y - speed * speed;
  const b = 2 * (dx * v.x + dy * v.y);
  const c = dx * dx + dy * dy;
  let t: number;
  if (Math.abs(a) < 1e-6) t = b < 0 ? -c / b : NaN;
  else {
    const disc = b * b - 4 * a * c;
    if (disc < 0) return p;
    const r = Math.sqrt(disc);
    const t1 = (-b - r) / (2 * a);
    const t2 = (-b + r) / (2 * a);
    t = Math.min(...[t1, t2].filter((x) => x > 0));
  }
  if (!Number.isFinite(t) || t <= 0 || t > 4) return p;
  return { x: p.x + v.x * t, y: p.y + v.y * t };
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
  /** The running game: input, camera, ui, vars, spawning, messages... */
  readonly game: Game;
  /** The sprite's name as shown in the editor. */
  readonly name: string;
  /** Unique number for this instance. */
  readonly id: number;
  /** @internal */ readonly _def: TargetDef;
  /** @internal */ _destroyed = false;
  /** @internal Deleted this tick while showing: other sprites still touch it until the tick ends. */
  _goneThisTick = false;
  /** @internal */ _hookErrors: Map<string, number> = new Map();
  /** @internal Compiled scripts that are running, by method name. */
  _running = new Map<string, Coroutine>();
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

  /**
   * @internal Starts one of this target's compiled scripts. If its trigger fires again while it
   * still runs, `restart` starts it over (clicks, messages) or leaves it running (keys, timers).
   */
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

  /** @internal The ÷ block: dividing by zero gives 0 (never NaN or Infinity). */
  _divide(a: number, b: number): number {
    const q = Number(a) / Number(b);
    return Number.isFinite(q) ? q : 0;
  }

  /** @internal The compare block: numbers when both sides are numbers, otherwise words (ignoring case). */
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

  // ---------- coroutines & timers (game clock) ----------

  /** Starts a coroutine: `this.run(function* () { ...; yield* this.wait(1); ... })`. */
  run(fn: (this: this) => Generator<unknown, unknown, unknown>): Coroutine {
    return this.game._scheduler.start(this, fn.name || 'run', fn.call(this));
  }

  /**
   * Coroutine helper: animates numeric properties of any object, e.g. `yield* this.tween(this, { size: 150 }, 0.5)`.
   * On sprites and the stage alike (the stage's game piece animates its HUD text and scenery with it).
   */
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

  /** Coroutine helper: `yield* this.wait(0.5)` pauses for 0.5 seconds of game time. */
  *wait(seconds: number): Generator<void, void, unknown> {
    const until = this.game.time + Math.max(0, Number(seconds) || 0);
    while (this.game.time < until - 1e-9) yield;
  }

  /** Coroutine helper: `yield* this.waitUntil(() => condition)`. Optional timeout in seconds. */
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

  /** Calls `fn` every `seconds` of game time until this sprite is destroyed (or the handle is cancelled). */
  every(seconds: number, fn: () => void): TimerHandle {
    return this.game._scheduler.every(this, this.game.time, seconds, fn.bind(this), 'every');
  }

  /** Random number between min and max (inclusive integers if both are integers). */
  random(min: number, max: number): number {
    return this.game.random(min, max);
  }

  // ---------- messages ----------

  /** Sends a message to every sprite and the stage (their onMessage(name, data) and `on` listeners). */
  broadcast(name: string, data?: unknown): void {
    this.game.broadcast(name, data);
  }

  /** Coroutine helper: broadcasts and waits until every handler (including coroutines) has finished. */
  *broadcastAndWait(name: string, data?: unknown): Generator<void, void, unknown> {
    yield* this.game.broadcastAndWait(name, data);
  }

  /** Listens for a message; the listener is removed when this sprite is destroyed. */
  on(name: string, fn: (data: unknown) => unknown): () => void {
    const off = this.game.on(name, fn.bind(this), this);
    this._subs.push(off);
    return off;
  }

  // ---------- sound ----------

  /** @internal */
  _soundKey(name: string): string | null {
    return this.game._findSound(this._def, name);
  }

  /** Plays a sound by name (this sprite's sounds first, then the stage's, then anyone's). */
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

  /** Coroutine helper: plays a sound and waits until it finishes. */
  *playSoundUntilDone(name: string, opts: PlayOptions = {}): Generator<void, void, unknown> {
    const handle = this.playSound(name, opts);
    const key = this._soundKey(name);
    const length = key ? this.game._audio.duration(key) / Math.max(0.05, opts.pitch ?? 1) : 0;
    yield* this.wait(length);
    void handle;
  }

  /** Stops sounds started by this sprite. */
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

export interface VectorLike {
  x: number;
  y: number;
  /** Sets both components at once. */
  set(x: number, y: number): void;
}

/**
 * Base class for every sprite. Compiled game code extends it:
 * `class Player extends Sprite { start() {...} update(dt) {...} }`.
 * Positions are stage pixels (0, 0 is the middle, y is up); angles are degrees counter-clockwise.
 */
export class Sprite extends Entity {
  /** True for instances created with clone()/spawn(). */
  isClone = false;
  /** This sprite's own variables ("for this sprite only"). Each copy gets its own copy. */
  vars: Record<string, any> = {};
  /** The Phaser image that draws this sprite (for Phaser's effects: postFX, blend modes, masks...). */
  image: Phaser.GameObjects.Image;
  /** @internal The same image (game code may reuse the name `image` for its own things). */ readonly _image: Phaser.GameObjects.Image;
  /** @internal */ _body: Body | null = null;
  /** @internal */ _physicsOpts: PhysicsOptions | null = null;
  /** @internal */ _vel: Point = { x: 0, y: 0 };
  private _x = 0;
  private _y = 0;
  private _costumeIndex = 0;
  private _size = 100;
  private _flipX = false;
  private _visible = true;
  private _layer = 0;
  private _opacity = 1;
  private _tint: string | null = null;
  private _angle = 0;
  private readonly _facing?: Facing;
  private _lastX = 0;
  private _lastY = 0;
  private _rotationStyle: 'all around' | 'left-right' | "don't rotate" = 'all around';
  private _animation: Coroutine | null = null;
  private _animationKey = '';
  private _walking: Coroutine | null = null;
  private _jumping: Coroutine | null = null;
  private _bubble: HTMLDivElement | null = null;
  private _velocityProxy: VectorLike;

  constructor(game?: Game, def?: TargetDef) {
    super(game, def);
    this._image = this.game.scene.add.image(0, 0, '__DEFAULT');
    this._image.setData('amble', this);
    this.image = this._image;
    const self = this;
    this._velocityProxy = {
      get x() {
        return self._readVelocity().x;
      },
      set x(v: number) {
        self.velocity = { x: v };
      },
      get y() {
        return self._readVelocity().y;
      },
      set y(v: number) {
        self.velocity = { y: v };
      },
      set(x: number, y: number) {
        self.velocity = { x, y };
      },
    };
    const init = this._def.run;
    this._x = Number(init.x) || 0;
    this._y = Number(init.y) || 0;
    this._rotationStyle = init.rotationStyle ?? 'all around';
    this._facing = facingOf(init.facing);
    this._lastX = this._x;
    this._lastY = this._y;
    this._angle = this._facing === 'none' ? 0 : normalizeDeg(init.direction);
    if (this._facing === 'travel' || this._facing === 'aim') this._rotationStyle = 'all around';
    if (this._facing === 'horizontal') {
      this._rotationStyle = 'left-right';
      this._flipX = Math.cos(this._angle * DEG) < -1e-6;
    }
    this._size = init.size;
    this._visible = init.visible;
    this._layer = init.layerOrder;
    this._costumeIndex = Math.max(0, Math.min(this._def.costumes.length - 1, (init.costumeNumber || 1) - 1));
    this._sync();
    this.game._register(this);
  }

  // ---------- position & rotation ----------

  /** Horizontal position in stage pixels (0 = center, right is +). */
  get x(): number {
    return this._x;
  }
  set x(v: number) {
    this._x = Number(v) || 0;
    this._moved();
  }
  /** Vertical position in stage pixels (up is +). */
  get y(): number {
    return this._y;
  }
  set y(v: number) {
    this._y = Number(v) || 0;
    this._moved();
  }
  /** Where the sprite is now, as { x, y }. */
  get position(): Point {
    return { x: this._x, y: this._y };
  }
  setPosition(x: number, y: number): void {
    this._x = Number(x) || 0;
    this._y = Number(y) || 0;
    this._moved();
  }

  /** Rotation in degrees, counter-clockwise, 0 = facing right, 90 = up. */
  get angle(): number {
    return this._angle;
  }
  set angle(deg: number) {
    this._angle = normalizeDeg(Number(deg) || 0);
    this._moved();
  }

  /** "all around" | "left-right" (only flips horizontally) | "don't rotate": how `angle` is drawn. */
  get rotationStyle(): string {
    return this._rotationStyle;
  }
  set rotationStyle(v: string) {
    this._rotationStyle = v === 'left-right' || v === "don't rotate" ? v : 'all around';
    this._moved();
  }

  /** Rotates by `degrees` (counter-clockwise). */
  turn(degrees: number): void {
    this.angle = this._angle + (Number(degrees) || 0);
  }

  /** Moves in the facing direction. */
  moveForward(distance: number): void {
    const d = Number(distance) || 0;
    const a = this._angle * DEG;
    this.setPosition(this._x + Math.cos(a) * d, this._y + Math.sin(a) * d);
  }

  /** Moves at a right angle to the facing direction (positive = to the right of it). */
  moveSideways(distance: number): void {
    const d = Number(distance) || 0;
    const a = (this._angle - 90) * DEG;
    this.setPosition(this._x + Math.cos(a) * d, this._y + Math.sin(a) * d);
  }

  /** Points at a target (sprite, sprite name, "mouse", or {x, y}). */
  pointTowards(target: TargetLike): void {
    const p = this.game._resolvePoint(target, this);
    if (!p || (p.x === this._x && p.y === this._y)) return;
    this.angle = Math.atan2(p.y - this._y, p.x - this._x) / DEG;
  }

  /** Direction to a target in degrees (counter-clockwise from facing right). */
  directionTo(target: TargetLike): number {
    const p = this.game._resolvePoint(target, this);
    return p ? Math.atan2(p.y - this._y, p.x - this._x) / DEG : this._angle;
  }

  /** Distance to a target (Infinity if it doesn't exist). */
  distanceTo(target: TargetLike): number {
    const p = this.game._resolvePoint(target, this);
    return p ? Math.hypot(p.x - this._x, p.y - this._y) : Infinity;
  }

  /** Moves up to `step` pixels toward a target. Returns true once it arrives. */
  moveTowards(target: TargetLike, step: number): boolean {
    const p = this.game._resolvePoint(target, this);
    if (!p) return false;
    const dx = p.x - this._x;
    const dy = p.y - this._y;
    const dist = Math.hypot(dx, dy);
    if (dist <= step || dist === 0) {
      this.setPosition(p.x, p.y);
      return true;
    }
    const k = step / dist;
    this.setPosition(this._x + dx * k, this._y + dy * k);
    return false;
  }

  /** Jumps to a target (sprite, name, "mouse", "random", or {x, y}). */
  goTo(target: TargetLike): void {
    const p = this.game._resolvePoint(target, this);
    if (p) this.setPosition(p.x, p.y);
  }

  /** Coroutine helper: glides to a target over `seconds`. */
  *glideTo(target: TargetLike, seconds: number, ease: Ease = 'easeInOut'): Generator<void, void, unknown> {
    const p = this.game._resolvePoint(target, this);
    if (!p) return;
    yield* this.tween(this, { x: p.x, y: p.y }, seconds, ease);
  }

  // ---------- looks ----------

  /** Current costume name. Set by name (or 1-based number) to switch. */
  get costume(): string {
    return this._def.costumes[this._costumeIndex]?.name ?? '';
  }
  set costume(value: string | number) {
    const list = this._def.costumes;
    if (!list.length) return;
    let index = -1;
    if (typeof value === 'number') index = Math.round(value) - 1;
    else {
      index = list.findIndex((c) => c.name === value);
      if (index < 0) index = list.findIndex((c) => c.name.toLowerCase() === String(value).toLowerCase());
    }
    if (index < 0 || index >= list.length) {
      warnOnce(`${this.name}: no costume named "${value}". Costumes: ${list.map((c) => c.name).join(', ')}`);
      return;
    }
    if (index === this._costumeIndex) return;
    const old = this._body && this._collider();
    this._costumeIndex = index;
    this._refreshCollider(old);
  }
  /** Names of this sprite's costumes (yours first, then compiled ones). */
  get costumes(): string[] {
    return this._def.costumes.map((c) => c.name);
  }
  nextCostume(): void {
    const n = this._def.costumes.length;
    if (n) this.costume = ((this._costumeIndex + 1) % n) + 1;
  }
  previousCostume(): void {
    const n = this._def.costumes.length;
    if (n) this.costume = ((this._costumeIndex - 1 + n) % n) + 1;
  }

  /** Flip-book animation through costumes (default: all), `fps` frames per second. */
  animate(costumes?: string[], fps = 8, loop = true): void {
    const frames = costumes?.length ? [...costumes] : this.costumes;
    const rate = Math.max(0.1, Math.min(60, Number(fps) || 8));
    const key = JSON.stringify([frames, rate]);
    // A movement script may request the same cycle every tick. Keep its original phase.
    if (loop && this._animation && !this._animation.done && key === this._animationKey) return;
    this.stopAnimation();
    if (!frames.length) return;
    this._animationKey = loop ? key : '';
    const start = this.game.time;
    this._animation = this.run(function* animation() {
      let last = -1;
      for (;;) {
        // Derive phase from the simulation clock. Rounding each frame's wait to ticks accumulates drift.
        const frame = Math.floor((this.game.time - start) * rate + 1e-8);
        if (!loop && frame >= frames.length) return;
        if (frame !== last) this.costume = frames[frame % frames.length];
        last = frame;
        yield;
      }
    });
  }
  stopAnimation(): void {
    this._animation?.stop();
    this._animation = null;
    this._animationKey = '';
  }

  /** Size in percent (100 = costume's natural size). */
  get size(): number {
    return this._size;
  }
  set size(v: number) {
    const size = Math.max(0, Number(v) || 0);
    if (size === this._size) return;
    const old = this._body && this._collider();
    this._size = size;
    this._refreshCollider(old);
  }
  /** Mirror horizontally. */
  get flipX(): boolean {
    return this._flipX;
  }
  set flipX(v: boolean) {
    if (this._flipX === Boolean(v)) return;
    this._flipX = Boolean(v);
    this._moved();
  }
  get visible(): boolean {
    return this._visible;
  }
  set visible(v: boolean) {
    if (this._visible && !v && !this._destroyed) this._popIfTouched();
    this._visible = Boolean(v);
    this._sync();
    if (!this._visible) this._hideBubble();
  }
  show(): void {
    this.visible = true;
  }
  hide(): void {
    this.visible = false;
  }
  /** 0 = invisible, 1 = solid. */
  get opacity(): number {
    return this._opacity;
  }
  set opacity(v: number) {
    this._opacity = Math.max(0, Math.min(1, Number(v)));
    this._image.setAlpha(this._opacity);
  }
  /** Multiplies the costume's colors ("#ff8080" = reddish). null = none. */
  get tint(): string | null {
    return this._tint;
  }
  set tint(color: string | null) {
    this._tint = color || null;
    if (this._tint) this._image.setTint(parseColor(this._tint));
    else this._image.clearTint();
  }
  /** Draw order: higher layers draw on top. */
  get layer(): number {
    return this._layer;
  }
  set layer(v: number) {
    this._layer = Number(v) || 0;
    this._image.setDepth(this._layer);
  }
  bringToFront(): void {
    this.layer = this.game._maxLayer() + 1;
  }
  sendToBack(): void {
    this.layer = this.game._minLayer() - 1;
  }

  /** Speech bubble above the sprite. `say(null)` or `say("")` hides it. */
  say(text: unknown): void {
    const s = text === null || text === undefined ? '' : String(text);
    if (!s) {
      this._hideBubble();
      return;
    }
    if (!this._bubble) this._bubble = this.game.ui.createBubble();
    this._bubble.textContent = s;
    this._bubble.style.display = this._visible ? '' : 'none';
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
  /** @internal */
  _updateBubble(): void {
    if (!this._bubble || this._bubble.style.display === 'none') return;
    const b = this.bounds();
    const screen = this.game._toScreen({ x: (b.left + b.right) / 2, y: b.top });
    // Keep the whole bubble on the stage; its tail still points at the sprite.
    const width = this._bubble.offsetWidth;
    const want = 240 + screen.x;
    const x = width ? Math.min(480 - 4 - width / 2, Math.max(4 + width / 2, want)) : want;
    this._bubble.style.left = `${x}px`;
    this._bubble.style.setProperty('--tail', width ? `${Math.min(width - 14, Math.max(14, width / 2 + want - x))}px` : '50%');
    this._bubble.style.top = `${180 - screen.y - 6}px`;
  }

  // ---------- sensing ----------

  /**
   * The box around what the look draws (its visible pixels, not the picture's empty margin), in the
   * look's own frame: x right and y up from the sprite's position, before it turns.
   */
  private _drawnBox(): { x0: number; x1: number; y0: number; y1: number } {
    const look = this._look()!;
    const s = this._size / 100;
    const w = look.width * s;
    const h = look.height * s;
    const m = look.mask;
    let x0 = ((m?.left ?? 0) - look.originX) * w;
    let x1 = (1 - (m?.right ?? 0) - look.originX) * w;
    if (this._drawnFlipped()) [x0, x1] = [-x1, -x0];
    return { x0, x1, y0: (look.originY - (1 - (m?.bottom ?? 0))) * h, y1: (look.originY - (m?.top ?? 0)) * h };
  }

  /** @internal Is something drawn at this stage point (by the look's map of its visible pixels)? */
  _drawnAt(p: Point): boolean {
    const look = this._look();
    if (!look) return false;
    const m = look.mask;
    const s = this._size / 100;
    const w = look.width * s;
    const h = look.height * s;
    const a = -this._drawnAngle() * DEG;
    const dx = p.x - this._x;
    const dy = p.y - this._y;
    let lx = dx * Math.cos(a) - dy * Math.sin(a);
    const ly = dx * Math.sin(a) + dy * Math.cos(a);
    if (this._drawnFlipped()) lx = -lx;
    const u = lx / w + look.originX;
    const v = look.originY - ly / h;
    if (u < 0 || u >= 1 || v < 0 || v >= 1) return false;
    if (!m) return true;
    return m.bits[Math.floor(v * m.h) * m.w + Math.floor(u * m.w)] === 1;
  }

  /** Do this sprite's drawn pixels meet the other's anywhere in the box where their bounds overlap? */
  private _pixelsMeet(other: Sprite, box: { left: number; right: number; bottom: number; top: number }): boolean {
    if (!this._look()?.mask && !other._look()?.mask) return true;
    const w = box.right - box.left;
    const h = box.top - box.bottom;
    const nx = Math.min(14, Math.max(2, Math.ceil(w / 2)));
    const ny = Math.min(14, Math.max(2, Math.ceil(h / 2)));
    for (let i = 0; i < nx; i++)
      for (let j = 0; j < ny; j++) {
        const p = { x: box.left + ((i + 0.5) * w) / nx, y: box.bottom + ((j + 0.5) * h) / ny };
        if (this._drawnAt(p) && other._drawnAt(p)) return true;
      }
    return false;
  }

  /** Bounds of what the current look draws, in stage coordinates (rotation included). */
  bounds(shrink = 1): { left: number; right: number; bottom: number; top: number } {
    if (!this._look()) return { left: this._x, right: this._x, bottom: this._y, top: this._y };
    const { x0, x1, y0, y1 } = this._drawnBox();
    const a = this._drawnAngle() * DEG;
    const cos = Math.cos(a);
    const sin = Math.sin(a);
    const cx = this._x + ((x0 + x1) * cos - (y0 + y1) * sin) / 2;
    const cy = this._y + ((x0 + x1) * sin + (y0 + y1) * cos) / 2;
    const hw = (Math.abs((x1 - x0) * cos) + Math.abs((y1 - y0) * sin)) * shrink / 2;
    const hh = (Math.abs((x1 - x0) * sin) + Math.abs((y1 - y0) * cos)) * shrink / 2;
    return { left: cx - hw, right: cx + hw, bottom: cy - hh, top: cy + hh };
  }

  /**
   * Overlap test (no physics needed). Returns the first touching sprite (or null).
   * target: a sprite name, a sprite, an array of either, or nothing (any sprite).
   * Also: touching("edge") and touching("mouse") (true/false).
   */
  touching(target?: TargetLike | TargetLike[] | 'edge' | 'mouse'): Sprite | boolean | null {
    if (!this._visible || this._destroyed) return target === 'edge' || target === 'mouse' ? false : null;
    if (target === 'edge') return this._touchingEdge();
    if (target === 'mouse') return this.game._mouseOver(this);
    // Touching means touching: where both have something drawn, not where their pictures' empty margins overlap.
    const candidates = this.game._candidates(target, this);
    const a = this.bounds();
    for (const other of candidates) {
      const b = other.bounds();
      if (!(a.left < b.right && a.right > b.left && a.bottom < b.top && a.top > b.bottom)) continue;
      const box = { left: Math.max(a.left, b.left), right: Math.min(a.right, b.right), bottom: Math.max(a.bottom, b.bottom), top: Math.min(a.top, b.top) };
      if (this._pixelsMeet(other, box)) {
        this._touchedAt = other._touchedAt = this.game.time;
        return other;
      }
    }
    return null;
  }

  private _touchingEdge(): boolean {
    const v = this.game.camera.view();
    const b = this.bounds();
    return b.left < v.left || b.right > v.right || b.bottom < v.bottom || b.top > v.top;
  }

  /** True when completely outside the visible area. */
  isOffStage(): boolean {
    const v = this.game.camera.view();
    const b = this.bounds();
    return b.right < v.left || b.left > v.right || b.top < v.bottom || b.bottom > v.top;
  }

  /** Pushes the sprite back inside the visible area. */
  keepOnStage(): void {
    const v = this.game.camera.view();
    const b = this.bounds();
    let dx = 0;
    let dy = 0;
    if (b.left < v.left) dx = v.left - b.left;
    else if (b.right > v.right) dx = v.right - b.right;
    if (b.bottom < v.bottom) dy = v.bottom - b.bottom;
    else if (b.top > v.top) dy = v.top - b.top;
    if (dx || dy) this.setPosition(this._x + dx, this._y + dy);
  }

  /** Bounces off the edges of the visible area (flips angle and velocity). Returns true if it bounced. */
  bounceOffEdges(): boolean {
    const v = this.game.camera.view();
    const b = this.bounds();
    let bounced = false;
    const vel = this.velocity;
    const a = this._angle;
    if ((b.left < v.left && Math.cos(a * DEG) < 0) || (b.right > v.right && Math.cos(a * DEG) > 0)) {
      this.angle = 180 - a;
      bounced = true;
    }
    const a2 = this._angle;
    if ((b.bottom < v.bottom && Math.sin(a2 * DEG) < 0) || (b.top > v.top && Math.sin(a2 * DEG) > 0)) {
      this.angle = -a2;
      bounced = true;
    }
    if ((b.left < v.left && vel.x < 0) || (b.right > v.right && vel.x > 0)) {
      vel.x = -vel.x;
      bounced = true;
    }
    if ((b.bottom < v.bottom && vel.y < 0) || (b.top > v.top && vel.y > 0)) {
      vel.y = -vel.y;
      bounced = true;
    }
    if (bounced) this.keepOnStage();
    return bounced;
  }

  // ---------- velocity & physics ----------

  /**
   * Velocity in pixels per second. Works with or without physics: without a body the engine
   * moves the sprite by velocity * dt every tick. `this.velocity.x = 200` or `this.velocity = {x: 0, y: 300}`.
   */
  get velocity(): VectorLike {
    return this._velocityProxy;
  }
  set velocity(v: { x?: number; y?: number }) {
    const cur = this._readVelocity();
    const next = { x: Number(v.x ?? cur.x) || 0, y: Number(v.y ?? cur.y) || 0 };
    if (this._isDynamic()) this.game._physics.setVelocity(this._body!, next);
    else this._vel = next;
  }

  private _isDynamic(): boolean {
    return Boolean(this._body && !this._body.isStatic);
  }

  private _readVelocity(): Point {
    return this._isDynamic() ? this.game._physics.velocityOf(this._body!) : { ...this._vel };
  }

  /**
   * Gives this sprite a physics body (Matter). Options: type ("dynamic" | "static" | "kinematic"),
   * shape ("box" | "circle" | "capsule"), mass, friction, bounce, fixedRotation, gravity, sensor, damping, scale, align.
   * Collisions call `onCollide(other, info)` on both sprites.
   */
  addPhysics(opts: PhysicsOptions = {}): Body {
    this.removePhysics();
    this._physicsOpts = { ...opts };
    this._body = this._createBody(opts);
    // A spawn can supply velocity before onSpawn gives the sprite a body.
    if (!this._body.isStatic) {
      this.game._physics.setVelocity(this._body, this._vel);
      this._vel = { x: 0, y: 0 };
    }
    return this._body;
  }

  removePhysics(): void {
    if (this._body) this.game._physics.removeBody(this._body);
    this._body = null;
    this._physicsOpts = null;
  }

  /** The Matter physics body (null until addPhysics). */
  get body(): Body | null {
    return this._body;
  }

  /** Instant push (units: mass * velocity). Without physics it changes velocity directly. */
  applyImpulse(x: number, y: number): void {
    const dx = Number(x) || 0;
    const dy = Number(y) || 0;
    if (this._isDynamic()) {
      const m = this._body!.mass || 1;
      const v = this.game._physics.velocityOf(this._body!);
      this.game._physics.setVelocity(this._body!, { x: v.x + dx / m, y: v.y + dy / m });
    } else {
      this._vel = { x: this._vel.x + dx, y: this._vel.y + dy };
    }
  }

  /** Continuous push for this tick (units: mass * pixels per second squared). */
  applyForce(x: number, y: number, at?: Point): void {
    const fx = Number(x) || 0;
    const fy = Number(y) || 0;
    if (this._isDynamic()) this.game._physics.applyForce(this._body!, { x: fx, y: fy }, at);
    else this._vel = { x: this._vel.x + fx * this.game.dt, y: this._vel.y + fy * this.game.dt };
  }

  /** True while supported by a solid surface and not separating from it. */
  isOnGround(): boolean {
    return this.groundNormal() !== null;
  }

  /** @internal This actor expects the lower edge to match its support. */
  _checkFooting(): boolean {
    return this._physicsOpts?.align !== 'center' && this._physicsOpts?.fixedRotation === true;
  }

  /** Unit normal in stage coordinates, or null in the air. */
  groundNormal(): Point | null {
    if (this.game._motionAudit && (!this._body || this._body.isSensor)) {
      warnOnce(this.name + ' (motion): Ground test without a solid body. Use a dynamic collider or test against the same terrain function used for drawing.');
    }
    return this._body && this.game._physics.supportNormal(this._body);
  }

  /** Place the visible lower edge on a line through (this.x, surfaceY).
   * Slope is rise/run in stage coordinates. For spawn or scripted support
   * only. This does not change velocity, tilt the sprite or create a body. */
  placeOn(surfaceY: number, slope = 0): void {
    if (!Number.isFinite(surfaceY) || !Number.isFinite(slope)) return;
    this.y = surfaceY + this.supportHeight(slope);
  }

  /** Vertical distance from an angled support line to the pivot when the
   * current pose just touches it. A pure query for custom contact solvers. */
  supportHeight(slope = 0): number {
    const look = this._look();
    if (!look || !Number.isFinite(slope)) return 0;
    const a = this._drawnAngle() * DEG;
    // The lowest signed height above the line in the sprite's own frame.
    const u = Math.sin(a) - slope * Math.cos(a);
    const v = Math.cos(a) + slope * Math.sin(a);
    // A rectangular bound would lift a rotated round sprite by its
    // transparent corners. Project only the filled portion of each column.
    if (look.mask?.bits && Math.abs(u) > 1e-8 && Math.abs(v) > 1e-8) {
      const columns = supportContour(look.mask);
      const ax = u * look.width * (this._drawnFlipped() ? -1 : 1);
      const ay = v * look.height;
      let low = Infinity;
      for (let i = 0; i < columns.length; i += 4) {
        const x = columns[i + (ax < 0 ? 1 : 0)] - look.originX;
        const y = look.originY - columns[i + (ay < 0 ? 2 : 3)];
        low = Math.min(low, x * ax + y * ay);
      }
      if (Number.isFinite(low)) return -low * this._size / 100;
    }
    const { x0, x1, y0, y1 } = this._drawnBox();
    return -Math.min(x0 * u, x1 * u) - Math.min(y0 * v, y1 * v);
  }

  /** The collider: costume size, its middle relative to the rotation center (unrotated), all in stage pixels. */
  private _collider(): { width: number; height: number; dx: number; dy: number } {
    const look = this._look();
    if (!look) return { width: 1, height: 1, dx: 0, dy: 0 };
    const { x0, x1, y0, y1 } = this._drawnBox();
    const width = Math.max(1, x1 - x0), height = Math.max(1, y1 - y0);
    const opts = this._physicsOpts;
    const upright = opts?.fixedRotation && !opts.sensor && (opts.type ?? 'dynamic') === 'dynamic';
    const bottom = opts?.align === 'bottom' || (!opts?.align && upright);
    const diameter = opts?.shape === 'circle' || opts?.shape === 'sphere';
    const bodyHeight = Math.max(1, (diameter ? Math.min(width, height) : height) * (opts?.scale ?? 1));
    return { width, height, dx: (x0 + x1) / 2, dy: bottom ? y0 + bodyHeight / 2 : (y0 + y1) / 2 };
  }

  /** The angle the look is drawn at. */
  private _drawnAngle(): number {
    return this._rotationStyle === 'all around' ? this._angle : 0;
  }

  private _bodyCenter(): Point {
    const c = this._collider();
    const a = this._drawnAngle() * DEG;
    return { x: this._x + c.dx * Math.cos(a) - c.dy * Math.sin(a), y: this._y + c.dx * Math.sin(a) + c.dy * Math.cos(a) };
  }

  private _createBody(opts: PhysicsOptions): Body {
    const c = this._collider();
    return this.game._physics.createBody(this, this._bodyCenter(), { width: c.width, height: c.height }, this._drawnAngle(), opts);
  }

  // ---------- ready-made game behaviors (the Game blocks) ----------

  /** Blocks measure distance in steps: one step is one pixel. */
  _fromSteps(steps: number): number {
    return Number(steps) || 0;
  }

  /**
   * From now on the player steers this sprite. controls: "arrow keys", "WASD", "arrows and WASD",
   * "left and right arrows", "A and D" or "the mouse". speed: steps per second. Options (all off
   * unless given, so blocks walk as they always have): `touch` (hold the mouse or a finger down to
   * walk toward it when no key is pressed: phones and tablets), `stayOnStage`, `frames` and `fps`
   * (costumes cycled while it moves; the first shows when it stands), and `face: false` (never mirror).
   */
  walkWith(controls = 'arrow keys', speed = 200, opts: { touch?: boolean; stayOnStage?: boolean; frames?: string[]; fps?: number; face?: boolean } = {}): void {
    this._walking?.stop();
    const c = String(controls).toLowerCase();
    const both = c.includes('arrow') && c.includes('wasd');
    const letters = !both && (c === 'wasd' || c === 'a and d');
    const sideways = c === 'left and right arrows' || c === 'a and d';
    const mouse = c.includes('mouse');
    const v = this._fromSteps(speed);
    const input = this.game.input;
    const frames = Array.isArray(opts.frames) && opts.frames.length ? opts.frames.map(String) : null;
    const fps = Number(opts.fps) || 8;
    const key = (arrow: string, letter: string) => (both ? input.isDown(arrow) || input.isDown(letter) : input.isDown(letters ? letter : arrow)) ? 1 : 0;
    let moving = false;
    this._walking = this.run(function* walk() {
      for (;;) {
        let dx = 0;
        let dy = 0;
        if (mouse) {
          const before = { x: this.x, y: this.y };
          this.moveTowards({ x: input.mouse.x, y: input.mouse.y }, v * this.game.dt);
          dx = this.x - before.x;
          dy = this.y - before.y;
          if (dx && opts.face !== false && !this._facing) this.flipX = dx < 0;
        } else {
          dx = key('right', 'd') - key('left', 'a');
          dy = sideways ? 0 : key('up', 'w') - key('down', 's');
          // No key down: a held mouse or finger leads the way.
          if (!dx && !dy && opts.touch && input.mouse.down) {
            const tx = input.mouse.x - this.x;
            const ty = sideways ? 0 : input.mouse.y - this.y;
            const d = Math.hypot(tx, ty);
            if (d > Math.max(4, v * this.game.dt)) {
              dx = tx / d;
              dy = ty / d;
            }
          }
          // A jump key must not reduce horizontal speed when physics owns the vertical axis.
          const falling = this._isDynamic() && this._physicsOpts?.gravity !== 0 && this.game._physics.gravity.y !== 0;
          if (falling) dy = 0;
          // Diagonals no faster than straight lines.
          const len = Math.hypot(dx, dy);
          if (len > 1) {
            dx /= len;
            dy /= len;
          }
          this.velocity.x = dx * v;
          // With gravity, up and down belong to jumping and falling.
          if (!falling) this.velocity.y = dy * v;
          if (dx && opts.face !== false && !this._facing) this.flipX = dx < 0;
        }
        if (opts.stayOnStage) this.keepOnStage();
        const now = Boolean(dx || dy);
        if (frames && now !== moving) {
          moving = now;
          if (now) this.animate(frames, fps);
          else {
            this.stopAnimation();
            this.costume = frames[0];
          }
        }
        yield;
      }
    });
  }

  /** From now on the key makes this sprite jump when it stands on something. Turns on gravity. strength: steps per second upward. */
  jumpWith(key = 'space', strength = 600): void {
    this._jumping?.stop();
    if (!this._isDynamic()) this.fallWithGravity();
    const k = normalizeKey(key);
    const v = this._fromSteps(strength);
    this._jumping = this.run(function* jump() {
      let lastGround = -Infinity, pressed = -Infinity;
      for (;;) {
        const t = this.game.time;
        if (this.game.input.wasPressed(k)) pressed = t;
        const supported = this.isOnGround();
        if (supported) lastGround = t;
        // Brief input buffering and ledge grace. Consume both on takeoff.
        if (t - pressed <= 0.1 && t - lastGround <= 0.085 && (supported || this.velocity.y <= 1)) {
          this.velocity.y = v;
          lastGround = pressed = -Infinity;
        }
        yield;
      }
    });
  }

  /** Falls and lands on solid things. The bottom of the screen is solid too. */
  fallWithGravity(): void {
    if (!this._isDynamic()) this.addPhysics({ type: 'dynamic', fixedRotation: true });
    this.game._ensureFloor();
  }

  /** Others can stand on this sprite, like a floor or a platform. */
  beSolid(): void {
    this.addPhysics({ type: 'static' });
  }

  // ---------- spawning ----------

  /** Makes a copy of this sprite (like a Scratch clone) and runs its start(). Props override copied values. */
  clone(props: Record<string, unknown> = {}): Sprite | null {
    return this.game._cloneFrom(this, props);
  }

  /** Removes this sprite from the game (after onDestroy). */
  destroy(): void {
    if (!this._destroyed && this._visible) this._popIfTouched();
    this.game._destroy(this);
  }

  /** The main colours of its drawing ("#rrggbb", most used first): use them for its effects, so they match it. */
  get palette(): string[] {
    const m = this._look()?.mask;
    return (m?.palette ?? [m?.color ?? 0xffffff]).map((c) => `#${c.toString(16).padStart(6, '0')}`);
  }

  /** Breaks its picture into pieces that fly apart (its own pixels, so it always matches). Doesn't remove it. */
  shatter(): void {
    if (this._look() && this._visible) this.game.effects.shatter(this._image, Math.max(this._look()!.width, this._look()!.height) * (this._size / 100) < 60 ? 3 : 4);
  }

  /** @internal When it last touched something (or was touched), in game seconds. */
  _touchedAt = -1;
  /** Leave without the default pop when this goes away as it touches something (the game draws its own). */
  quietExit = false;

  /**
   * Things that go away as they touch something (a coin collected, an enemy hit) never just vanish:
   * unless the game made its own burst there, the picture pops and a puff in its colours flies out.
   */
  private _popIfTouched(): void {
    if (this.quietExit || this._touchedAt < 0 || this.game.time - this._touchedAt > 0.25 || !this._look()) return;
    if (this.game.defaultJuice === false || this.isOffStage()) return;
    const b = this.bounds();
    const x = (b.left + b.right) / 2;
    const y = (b.bottom + b.top) / 2;
    const size = Math.max(b.right - b.left, b.top - b.bottom);
    if (this.game.effects._burstNear(x, y, Math.max(40, size))) return;
    this._touchedAt = -1;
    this.game.effects.pop(this._image, x, y, this._look()!.mask?.palette ?? [this._look()!.mask?.color ?? 0xffffff], size);
  }

  /**
   * Fires a projectile: a new copy of the sprite `name` that starts here and flies at `speed`
   * pixels per second toward `at` (a sprite, a sprite's name (the nearest one showing), "mouse",
   * { x, y }, or a direction in degrees; this sprite's own direction when left out). It turns to
   * face where it flies (draw it pointing right) and is removed once it is well off the screen or
   * has flown `range` pixels. Aimed at a sprite, it leads it (aims where it will be when the shot
   * gets there); `homing` (degrees per second) lets it curve after one that dodges. With `hits`
   * (a sprite name or a list), the first one it touches gets `onHit(target, shot)` and the shot
   * is removed (unless onHit returns false: it flies on). Returns the shot, or null.
   */
  shoot(name: string, opts: ShootOptions = {}): Sprite | null {
    const game = this.game;
    const speed = Number(opts.speed) > 0 ? Number(opts.speed) : 500;
    const from = opts.from ? game._resolvePoint(opts.from, this) : { x: this._x, y: this._y };
    if (!from) return null;
    const target = opts.at instanceof Sprite ? (opts.at.destroyed ? null : opts.at) : typeof opts.at === 'string' && opts.at !== 'mouse' && opts.at !== 'random' ? this._nearestShowing(opts.at) : null;
    let dir: number;
    if (typeof opts.at === 'number') dir = opts.at;
    else if (opts.at === undefined || opts.at === null) dir = this._rotationStyle === 'left-right' || this._rotationStyle === "don't rotate" ? (this.flipX ? 180 : 0) : this._angle;
    else {
      const p = target ? { x: target.x, y: target.y } : game._resolvePoint(opts.at, this);
      if (!p) return null;
      const aim = target && opts.lead !== false ? intercept(from, speed, p, target.velocity) : p;
      dir = Math.atan2(aim.y - from.y, aim.x - from.x) / DEG;
    }
    const shot = game.spawn(name, { x: from.x, y: from.y, angle: dir, rotationStyle: 'all around', velocity: { x: Math.cos(dir * DEG) * speed, y: Math.sin(dir * DEG) * speed } });
    if (!shot) return null;
    const range = Number(opts.range) > 0 ? Number(opts.range) : 1500;
    const homing = Number(opts.homing) > 0 ? Number(opts.homing) : 0;
    const hits = opts.hits === undefined ? null : Array.isArray(opts.hits) ? opts.hits : [opts.hits];
    const onHit = opts.onHit;
    shot.run(function* fly(this: Sprite) {
      let flown = 0;
      for (;;) {
        const v = this.velocity;
        const s = Math.hypot(v.x, v.y);
        if (homing && target && !target.destroyed && target.visible && s > 0) {
          const want = Math.atan2(target.y - this.y, target.x - this.x) / DEG;
          const now = Math.atan2(v.y, v.x) / DEG;
          let turn = ((want - now + 540) % 360) - 180;
          const max = homing * this.game.dt;
          turn = Math.max(-max, Math.min(max, turn));
          const a = (now + turn) * DEG;
          this.velocity = { x: Math.cos(a) * s, y: Math.sin(a) * s };
        }
        if (s > 0) this.angle = Math.atan2(this.velocity.y, this.velocity.x) / DEG;
        flown += s * this.game.dt;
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
        const view = this.game.camera.view();
        const margin = 160;
        if (flown > range || this.x < view.left - margin || this.x > view.right + margin || this.y < view.bottom - margin || this.y > view.top + margin) {
          this.destroy();
          return;
        }
        yield;
      }
    });
    return shot;
  }

  /** The nearest showing sprite with this name (not this one), or null. */
  private _nearestShowing(name: string): Sprite | null {
    let best: Sprite | null = null;
    let bestD = Infinity;
    for (const s of this.game.findAll(name)) {
      if (s === this || !s.visible) continue;
      const d = Math.hypot(s.x - this._x, s.y - this._y);
      if (d < bestD) {
        best = s;
        bestD = d;
      }
    }
    return best;
  }

  // ---------- internals ----------

  /** @internal The current costume. */
  _look(): Costume | null {
    return this._def.costumes[this._costumeIndex] ?? null;
  }

  private _drawnFlipped(): boolean {
    let flip = this._flipX;
    if (this._facing !== 'horizontal' && this._rotationStyle === 'left-right' && Math.cos(this._angle * DEG) < -1e-6) flip = !flip;
    return flip;
  }

  /** @internal Draws the sprite as it is now. */
  _sync(): void {
    const img = this._image;
    const look = this._look();
    if (!look) {
      img.setVisible(false);
      return;
    }
    if (img.texture.key !== look.key) img.setTexture(look.key);
    img.setOrigin(look.originX, look.originY);
    const s = this._size / 100 / look.density;
    img.setScale(this._drawnFlipped() ? -s : s, s);
    img.setAngle(-this._drawnAngle());
    const at = toWorld(this._x, this._y);
    img.setPosition(at.x, at.y);
    img.setDepth(this._layer);
    img.setVisible(this._visible && !this._destroyed);
  }

  /** @internal The sprite moved or turned (by code): draw it there, and take its body along. */
  _moved(): void {
    this._sync();
    if (this._body) {
      const kinematic = this._physicsOpts?.type === 'kinematic';
      this.game._physics.place(this._body, this._bodyCenter(), this._drawnAngle(), kinematic);
    }
  }

  /** Face resolved displacement, including scripted movement. A blocked actor
   * keeps its heading. Leave manual aim, decorative spin and old games alone. */
  _faceMotion(): void {
    if (this._facing !== 'horizontal' && this._facing !== 'travel') return;
    const dx = this._x - this._lastX, dy = this._y - this._lastY;
    this._lastX = this._x;
    this._lastY = this._y;
    if (!this._visible || Math.abs(dx) + Math.abs(dy) > 200) return;
    if (this._facing === 'horizontal') {
      if (Math.abs(dx) < 0.01) return;
      this._angle = dx < 0 ? 180 : 0;
      this.flipX = dx < 0;
    } else if (dx * dx + dy * dy > 0.0001) {
      const angle = Math.atan2(dy, dx) / DEG;
      if (Math.abs(this._angle - angle) > 0.001) this.angle = angle;
    }
  }

  /** @internal Integrates velocity for sprites without a dynamic body. */
  _integrate(dt: number): void {
    if (this._isDynamic()) return;
    const v = this._vel;
    if (v.x === 0 && v.y === 0) return;
    this.setPosition(this._x + v.x * dt, this._y + v.y * dt);
  }

  /** @internal After a physics step: a dynamic body moves the sprite. */
  _fromBody(): void {
    const body = this._body;
    if (!body || body.isStatic) return;
    const free = this._rotationStyle === 'all around' && !this._physicsOpts?.fixedRotation;
    if (free) this._angle = normalizeDeg((-body.angle * 180) / Math.PI);
    const c = this._collider();
    const a = this._drawnAngle() * DEG;
    const center = toStage(body.position.x, body.position.y);
    this._x = center.x - (c.dx * Math.cos(a) - c.dy * Math.sin(a));
    this._y = center.y - (c.dx * Math.sin(a) + c.dy * Math.cos(a));
    this._sync();
  }

  /** A pose change must not launch a standing actor or reset motion.
   * Reuse identical shapes so an animation cannot restart every contact. */
  private _refreshCollider(old: { width: number; height: number } | null): void {
    const body = this._body, opts = this._physicsOpts;
    if (!old || !body || !opts) { this._sync(); return; }
    const next = this._collider();
    const resize = old.width !== next.width || old.height !== next.height;
    // A jump command ends eligibility for another jump immediately. Until
    // the body actually separates, a new pose still shares the launch plane.
    const normal = opts.fixedRotation && !body.isStatic ? this.game._physics.supportNormal(body, true) : null;
    const base = normal ? contactHeight(body, normal) : 0;
    if (resize) {
      const vel = this._readVelocity();
      this.game._physics.removeBody(body);
      this._body = this._createBody(opts);
      if (!this._body.isStatic) {
        this.game._physics.setVelocity(this._body, vel);
        this._body.force.x = body.force.x;
        this._body.force.y = body.force.y;
        this._body.torque = body.torque;
        if (!opts.fixedRotation) this.game._physics.M.Body.setAngularVelocity(this._body, body.angularVelocity);
      }
    } else {
      this.game._physics.place(body, this._bodyCenter(), this._drawnAngle());
    }
    if (normal) {
      this._y += (base - contactHeight(this._body!, normal)) / normal.y;
      this.game._physics.place(this._body!, this._bodyCenter(), this._drawnAngle());
    }
    this._sync();
  }

  /** @internal */
  _dispose(): void {
    this._teardown();
    this.stopAnimation();
    this._hideBubble();
    this._bubble?.remove();
    this.removePhysics();
    this._image.destroy();
  }
}

/** Base class for the stage (game-wide scripts and backdrops): `class Level extends Stage { ... }`. */
export class Stage extends Entity {
  /** Current backdrop name. */
  get backdrop(): string {
    return this.game.backdrop;
  }
  set backdrop(name: string | number) {
    this.game.backdrop = name;
  }
  get backdrops(): string[] {
    return this.game._backdropNames();
  }
  nextBackdrop(): void {
    this.game.nextBackdrop();
  }
  /** @internal */
  _dispose(): void {
    this._teardown();
  }
}

export function normalizeDeg(deg: number): number {
  let d = deg % 360;
  if (d > 180) d -= 360;
  if (d <= -180) d += 360;
  return d;
}
