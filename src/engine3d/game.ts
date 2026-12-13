import * as THREE from 'three';
import type { RunCostume, RunModelCostume, RunPackage, RunTarget } from '../player/protocol';
import { STAGE_HEIGHT, STAGE_WIDTH } from '../player/protocol';
import { AudioManager } from '../engine/audio';
import { Scheduler, STOP_GAME, isGenerator, type Coroutine } from '../engine/coroutines';
import { Input } from '../engine/input';
import { Ui } from '../engine/ui';
import { reportError, warnOnce } from '../engine/bridge';
import { beginFrame, beginStep, evaluateClass, sandboxGlobals } from '../engine/sandbox';
import { evaluationOrder, lateClass } from '../engine/game';
import { CameraRig } from './camera';
import { Effects } from './effects';
import { ModelLibrary, type ModelTemplate } from './models';
import { Physics } from './physics';
import { Entity, Sprite, Stage, withConstruction, type Point3, type TargetLike } from './sprite';
import { World, valueNoise } from './world';

/** The most copies (clones and spawned sprites) that can exist at once, as in 2D. */
export const MAX_CLONES = 300;

export interface TargetDef {
  name: string;
  kind: 'stage' | 'sprite';
  run: RunTarget;
  /** sound name -> audio key */
  sounds: Map<string, string>;
  cls: new (game?: Game, def?: TargetDef) => Entity;
}

export interface GameHost {
  renderer: THREE.WebGLRenderer | null;
  canvas: HTMLCanvasElement;
  uiParent: HTMLElement;
  onStateChange(state: GameState): void;
  requestRestart(): void;
}

export type GameState = 'idle' | 'running' | 'paused' | 'stopped';

type HookName = 'start' | 'onSpawn' | 'update' | 'onKeyDown' | 'onKeyUp' | 'onClick' | 'onMessage' | 'onCollide' | 'onDestroy';

const TICK_MS = 1000 / 60;
const MAX_TICKS_PER_FRAME = 4;

/** Model costumes give heights in meters (a sketch's size in pixels, from older builds, is read as centimeters). */
function metersTall(h: number | undefined, fallback: number): number {
  const n = Number(h);
  if (!Number.isFinite(n) || n <= 0) return fallback;
  return n > 60 ? n / 100 : n;
}

/**
 * One loaded 3D game. Game code reaches it as `this.game`. Logic and physics run in fixed 60 Hz
 * ticks; drawing happens every frame, between the last two ticks.
 */
export class Game {
  readonly mode = '3d' as const;
  readonly input: Input;
  readonly camera: CameraRig;
  readonly ui: Ui;
  readonly effects: Effects;
  readonly world: World;
  readonly scene = new THREE.Scene();
  /** Three.js itself, for anything more. */
  readonly THREE = THREE;
  /** Things that go away as they touch something break into pieces by default (Sprite.quietExit, or this false, turns it off). */
  defaultJuice = true;
  vars: Record<string, any> = {};
  lastAnswer = '';
  time = 0;
  readonly dt = 1 / 60;
  readonly width = STAGE_WIDTH;
  readonly height = STAGE_HEIGHT;
  state: GameState = 'idle';
  stage!: Stage;
  /** This play's seed (procedural worlds differ each play). */
  readonly seed = Math.floor(Math.random() * 2 ** 31);

  /** @internal */ readonly _scheduler = new Scheduler();
  /** @internal */ readonly _audio: AudioManager;
  /** @internal */ readonly _physics = new Physics();
  /** @internal */ readonly _library = new ModelLibrary();
  /** @internal */ readonly _bubbles = new Set<Sprite>();
  private readonly defs = new Map<string, TargetDef>();
  private stageDef!: TargetDef;
  private all: Sprite[] = [];
  private started = new WeakSet<Entity>();
  private pendingDestroy: Sprite[] = [];
  private listeners = new Map<string, Set<{ fn: (data: unknown) => unknown; owner: Entity | null }>>();
  private props = new Map<string, { template: ModelTemplate; height: number }>();
  private tickCount = 0;
  private pendingMs = 0;
  private failedChecks = new Set<string>();
  private flashMaterials = new Map<string, THREE.Material>();
  private readonly raycaster = new THREE.Raycaster();
  private readonly pointerPoint = new THREE.Vector3();
  /** Milliseconds the last tick's game code, physics and drawing took (for the frame-time budget). */
  readonly timing = { tick: 0, draw: 0 };

  private constructor(
    private readonly host: GameHost,
    readonly pkg: RunPackage,
  ) {
    this.input = new Input(host.canvas, () => this.ui.tryReplay());
    this.ui = new Ui(host.uiParent, pkg.artStyle, () => host.requestRestart());
    this._audio = new AudioManager();
    this.camera = new CameraRig(this.input, STAGE_WIDTH / STAGE_HEIGHT);
    this.effects = new Effects((x, z) => this._physics.surfaceBelow(x, z, 1e6));
    this.scene.add(this.effects.group);
    this.world = new World(this.scene, this._physics, {
      prop: (name) => this.prop(name),
      spots: (names) =>
        this.all
          .filter((s) => !s.destroyed && (!names?.length || names.includes(s.name)))
          .map((s) => ({ x: s.x, z: s.z, r: Math.max(1.2, s.height * 1.2) })),
      seed: this.seed,
      warn: warnOnce,
    }, this._library);
  }

  /** Loads models and sounds, evaluates the code and places every sprite (idle until start()). */
  static async create(host: GameHost, pkg: RunPackage): Promise<Game> {
    const game = new Game(host, pkg);
    try {
      await game.build();
    } catch (err) {
      game.dispose();
      throw err;
    }
    return game;
  }

  private async build(): Promise<void> {
    const loaded = await Promise.all(
      this.pkg.targets.map(async (t) => {
        const sounds = new Map<string, string>();
        await Promise.all(
          t.sounds.map(async (snd) => {
            const key = `${t.name}/${snd.name}`;
            await this._audio.load(key, snd.url);
            if (this._audio.has(key)) sounds.set(snd.name, key);
          }),
        );
        return { t, sounds };
      }),
    );
    // The stage's models are the props.
    const stageRun = this.pkg.targets.find((t) => t.kind === 'stage');
    for (const c of stageRun?.costumes ?? []) {
      if (c.kind !== 'model') continue;
      this.props.set(c.name, { template: this._library.get(c.model, c.name, 'prop'), height: metersTall(c.height, 1) });
    }

    const classes = new Map<string, TargetDef['cls']>();
    const later = new Map(loaded.filter(({ t }) => t.kind === 'sprite' && t.className).map(({ t }) => [t.className!, lateClass(t.className!, classes)]));
    for (const { t, sounds } of evaluationOrder(loaded)) {
      const base: TargetDef['cls'] = t.kind === 'stage' ? (class extends Stage {} as TargetDef['cls']) : (class extends Sprite {} as TargetDef['cls']);
      Object.defineProperty(base, 'name', { value: t.kind === 'stage' ? 'Stage' : 'Sprite' });
      const def: TargetDef = { name: t.name, kind: t.kind, run: t, sounds, cls: base };
      def.cls = this.evaluate(t, base, classes, later);
      if (t.kind === 'sprite' && t.className && def.cls !== base) classes.set(t.className, def.cls);
      if (t.kind === 'stage') this.stageDef = def;
      else this.defs.set(t.name, def);
    }
    if (!this.stageDef) {
      const run: RunTarget = {
        kind: 'stage', name: 'Stage', className: null, code: null, costumes: [], sounds: [], costumeNumber: 1,
        x: 0, y: 0, z: 0, size: 100, direction: 0, visible: true, rotationStyle: 'all around', layerOrder: 0,
      };
      this.stageDef = { name: 'Stage', kind: 'stage', run, sounds: new Map(), cls: class extends Stage {} as TargetDef['cls'] };
    }

    beginFrame();
    this.stage = this.instantiate(this.stageDef) as Stage;
    // In cast order: the first character is the player the camera follows (until the game says otherwise).
    for (const def of this.pkg.targets.filter((t) => t.kind === 'sprite').map((t) => this.defs.get(t.name)!).filter(Boolean)) {
      beginFrame();
      this.instantiate(def);
    }
    const first = this.all.find((s) => s.visible) ?? this.all[0];
    if (first) this.camera._default(first);
    this._render(1);
  }

  private evaluate(t: RunTarget, base: TargetDef['cls'], sprites: ReadonlyMap<string, TargetDef['cls']>, later: ReadonlyMap<string, unknown>): TargetDef['cls'] {
    if (!t.code || !t.className) return base;
    try {
      const scope: Record<string, unknown> = {
        ...Object.fromEntries([...later].filter(([name]) => name !== t.className).map(([name, stub]) => [name, sprites.get(name) ?? stub])),
        ...sandboxGlobals(),
        THREE,
        Sprite: t.kind === 'sprite' ? base : Sprite,
        Stage: t.kind === 'stage' ? base : Stage,
      };
      beginFrame();
      const cls = evaluateClass(t.code, t.className, t.name, scope);
      if (typeof cls !== 'function' || !(cls.prototype instanceof (t.kind === 'stage' ? Stage : Sprite))) {
        throw new Error(`The code for "${t.name}" must declare \`class ${t.className} extends ${t.kind === 'stage' ? 'Stage' : 'Sprite'}\`.`);
      }
      return cls as TargetDef['cls'];
    } catch (err) {
      reportError(err, { phase: 'load', target: t.name });
      return base;
    }
  }

  private instantiate(def: TargetDef): Entity {
    try {
      return withConstruction(this, def, () => new def.cls(this, def));
    } catch (err) {
      reportError(err, { phase: 'load', target: def.name, script: 'constructor' });
      const Fallback: TargetDef['cls'] = def.kind === 'stage' ? class extends Stage {} : class extends Sprite {};
      return withConstruction(this, def, () => new Fallback(this, def));
    }
  }

  // ---------------------------------------------------------------------------
  // Models
  // ---------------------------------------------------------------------------

  private prop(name: string): { template: ModelTemplate; height: number } | null {
    const p = this.props.get(name) ?? [...this.props].find(([n]) => n.toLowerCase() === name.toLowerCase())?.[1];
    if (!p) {
      warnOnce(`There is no prop named "${name}". Props: ${[...this.props.keys()].join(', ') || 'none'}`);
      return null;
    }
    return p;
  }

  /** @internal A sprite's model (its current model costume, else its first one, else the stand-in) and height. */
  _lookOf(def: TargetDef, costumeNumber: number): { template: ModelTemplate; height: number; name: string } {
    const models = def.run.costumes.filter((c: RunCostume): c is RunModelCostume => c.kind === 'model');
    const chosen = def.run.costumes[(costumeNumber || 1) - 1];
    const look = chosen?.kind === 'model' ? chosen : models[0];
    const height = metersTall(def.run.height, metersTall(look?.height, 1));
    return { template: this._library.get(look?.model ?? null, def.name), height, name: look?.name ?? '' };
  }

  /** @internal Is any of this box in the camera's view? */
  _inView(box: THREE.Box3): boolean {
    const cam = this.camera.three;
    cam.updateMatrixWorld();
    const frustum = new THREE.Frustum().setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse));
    return frustum.intersectsBox(box);
  }

  /** @internal A plain material in one colour, for flash(). */
  _flashMaterial(color: string): THREE.Material {
    let m = this.flashMaterials.get(color);
    if (!m) {
      const c = new THREE.Color();
      try {
        c.setStyle(color);
      } catch {
        c.set(0xffffff);
      }
      m = new THREE.MeshBasicMaterial({ color: c });
      this.flashMaterials.set(color, m);
    }
    return m;
  }

  // ---------------------------------------------------------------------------
  // Lifecycle
  // ---------------------------------------------------------------------------

  start(): void {
    if (this.state !== 'idle') return;
    this.state = 'running';
    this.time = 0;
    this.pendingMs = 0;
    this._audio.resume();
    this.host.onStateChange(this.state);
    beginFrame();
    try {
      this.started.add(this.stage);
      this.callHook(this.stage, 'start');
      for (const s of [...this.all]) {
        if (s.destroyed || this.started.has(s)) continue;
        this.started.add(s);
        this.callHook(s, s.isClone ? 'onSpawn' : 'start');
      }
    } catch (err) {
      if (err !== STOP_GAME) reportError(err, { phase: 'run', script: 'start' });
    }
  }

  stop(): void {
    if (this.state === 'stopped') return;
    this.state = 'stopped';
    this._scheduler.clear();
    this._audio.stopAll();
    this.input.unlockPointer();
    this.host.onStateChange(this.state);
  }

  pause(): void {
    if (this.state === 'running') this.state = 'paused';
  }

  resume(): void {
    if (this.state === 'paused') this.state = 'running';
  }

  /** Shows "Game Over" and stops the game. */
  over(message?: string): void {
    this.ui.showBanner('Game Over', message);
    this.stop();
    throw STOP_GAME;
  }

  gameOver(message?: string): void {
    this.over(message);
  }

  /** Shows "You Win!" and stops the game. */
  win(message?: string): void {
    this.ui.showBanner('You Win!', message);
    this.stop();
    throw STOP_GAME;
  }

  restart(): void {
    this.host.requestRestart();
    throw STOP_GAME;
  }

  dispose(): void {
    this.state = 'stopped';
    this._scheduler.clear();
    this._audio.dispose();
    this.input.dispose();
    this.ui.dispose();
    for (const s of this.all) s._dispose();
    this.all = [];
    this.world.dispose();
    this.effects.dispose();
    this._library.dispose();
    for (const m of this.flashMaterials.values()) m.dispose();
    this.scene.clear();
  }

  // ---------------------------------------------------------------------------
  // Frames and fixed ticks
  // ---------------------------------------------------------------------------

  /** @internal Every drawn frame: the ticks due, then drawing. */
  _frame(deltaMs: number): void {
    if (this.state === 'running') {
      this.pendingMs = Math.min(this.pendingMs + deltaMs, TICK_MS * MAX_TICKS_PER_FRAME);
      const t0 = performance.now();
      let ticks = 0;
      while (this.pendingMs >= TICK_MS - 0.01 && this.state === 'running') {
        this.pendingMs -= TICK_MS;
        this.tick();
        ticks++;
      }
      if (ticks) this.timing.tick = (performance.now() - t0) / ticks;
    }
    const t1 = performance.now();
    this._render(this.state === 'running' ? Math.min(1, this.pendingMs / TICK_MS) : 1, deltaMs / 1000);
    this.timing.draw = performance.now() - t1;
  }

  /** @internal One fixed step (tests drive it directly). */
  tick(): void {
    beginFrame();
    this.tickCount++;
    this.time = this.tickCount * this.dt;
    const input = this.input;
    input.beginTick();
    this.updatePointer();
    for (const s of this.all) s._beginTick();
    try {
      for (const key of input.pressedThisTick) this.ui.pressKey(key);
      const uiQueue = this.ui.queue;
      this.ui.queue = [];
      for (const fn of uiQueue) {
        try {
          const r = fn();
          if (isGenerator(r)) this._scheduler.start(null, 'button', r);
        } catch (err) {
          if (err === STOP_GAME) throw err;
          reportError(err, { phase: 'run', script: 'button' });
        }
      }
      const entities = this.entities();
      for (const key of input.pressedThisTick) for (const e of entities) this.callHook(e, 'onKeyDown', [key]);
      for (const key of input.releasedThisTick) for (const e of entities) this.callHook(e, 'onKeyUp', [key]);
      for (const click of input.clicksThisTick) this.callHook(this._pick(click.screenX, click.screenY) ?? this.stage, 'onClick');
      this._scheduler.runTimers(this.time);
      this._scheduler.stepAll();
      for (const e of this.entities()) this.callHook(e, 'update', [this.dt]);
    } catch (err) {
      if (err !== STOP_GAME) reportError(err, { phase: 'run' });
    }
    if (this.state === 'running') {
      for (const s of this.all) if (!s.destroyed) s._step(this.dt);
    }
    this.effects._update(this.dt);
    this.flushDestroyed();
  }

  private flushDestroyed(): void {
    if (!this.pendingDestroy.length) return;
    const dead = new Set(this.pendingDestroy);
    this.pendingDestroy = [];
    for (const s of dead) {
      this._bubbles.delete(s);
      s._goneThisTick = false;
      s._dispose();
    }
    this.all = this.all.filter((s) => !dead.has(s));
  }

  /** @internal Draws the frame: sprites between ticks, the camera, the sun's shadow on the player, the overlays. */
  _render(alpha = 1, frameSeconds = 1 / 60): void {
    for (const s of this.all) s._sync(alpha);
    // Standing still before the game starts (or after it stops), characters still breathe.
    if (this.state !== 'running' && this.state !== 'paused') for (const s of this.all) if (!s.destroyed) s._animate(Math.min(0.1, frameSeconds));
    this.camera._update(Math.min(0.1, frameSeconds));
    const focus = this.camera.target ? new THREE.Vector3(this.camera.target.x, this.camera.target.y, this.camera.target.z) : this.camera.focus.clone();
    this.world._follow(focus);
    this.host.renderer?.render(this.scene, this.camera.three);
    this.ui.refresh();
    for (const s of this._bubbles) s._updateBubble();
  }

  private entities(): Entity[] {
    return [this.stage, ...this.all.filter((s) => !s.destroyed)];
  }

  private callHook(e: Entity, name: HookName, args: unknown[] = []): Coroutine | null {
    if (e.destroyed && name !== 'onDestroy') return null;
    const fn = (e as unknown as Record<string, unknown>)[name];
    if (typeof fn !== 'function') return null;
    const errors = e._hookErrors.get(name) ?? 0;
    if (errors >= 3) return null;
    try {
      beginStep();
      const result = (fn as (...a: unknown[]) => unknown).apply(e, args);
      if (isGenerator(result)) {
        if (name === 'update') {
          warnOnce(`${e.name}: update() should not be a generator (use start() or this.run() for sequences).`);
          result.next();
          return null;
        }
        return this._scheduler.start(e, name, result);
      }
    } catch (err) {
      if (err === STOP_GAME) throw err;
      e._hookErrors.set(name, errors + 1);
      reportError(err, { phase: 'run', target: e.name, script: name });
    }
    return null;
  }

  /** @internal Two sprites bumped (one of them solid): both hear onCollide(other, info). */
  _collide(a: Sprite, b: Sprite, kind: string): void {
    try {
      this.callHook(a, 'onCollide', [b, { kind }]);
      this.callHook(b, 'onCollide', [a, { kind }]);
    } catch (err) {
      if (err !== STOP_GAME) reportError(err, { phase: 'run', script: 'onCollide' });
    }
  }

  // ---------------------------------------------------------------------------
  // Sprites
  // ---------------------------------------------------------------------------

  /** @internal */
  _register(sprite: Sprite): void {
    this.all.push(sprite);
    this.scene.add(sprite.object);
  }

  /**
   * With a name: the first live sprite called that (or null). Without: every live sprite. (In 3D,
   * `sprite(name)` and `sprites(name)`; 2D's find/findAll work too.)
   */
  sprite(name: string): Sprite | null {
    return this.find(name);
  }

  /** Every live sprite with this name (or every live sprite). */
  sprites(name?: string): Sprite[] {
    return name === undefined ? this.all.filter((s) => !s.destroyed) : this.findAll(name);
  }

  find(name: string): Sprite | null {
    const wanted = String(name);
    return this.all.find((s) => !s.destroyed && s.name === wanted) ?? this.all.find((s) => !s.destroyed && s.name.toLowerCase() === wanted.toLowerCase()) ?? null;
  }

  findAll(name: string): Sprite[] {
    const wanted = String(name).toLowerCase();
    return this.all.filter((s) => !s.destroyed && s.name.toLowerCase() === wanted);
  }

  count(name: string): number {
    return this.findAll(name).length;
  }

  private defNamed(name: string): TargetDef | undefined {
    return this.defs.get(name) ?? [...this.defs.values()].find((d) => d.name.toLowerCase() === String(name).toLowerCase());
  }

  /** Makes a new copy of a sprite by name and runs its onSpawn(). props: x, z, y, heading, size, and any fields. */
  spawn(name: string, props: Record<string, unknown> = {}): Sprite | null {
    const def = this.defNamed(name);
    if (!def) {
      warnOnce(`spawn("${name}"): there is no sprite with that name. Sprites: ${[...this.defs.keys()].join(', ')}`);
      return null;
    }
    if (this.atCloneLimit()) return null;
    let sprite: Sprite;
    try {
      sprite = withConstruction(this, def, () => new def.cls(this, def)) as Sprite;
    } catch (err) {
      reportError(err, { phase: 'run', target: def.name, script: 'constructor' });
      return null;
    }
    sprite.isClone = true;
    sprite.visible = true;
    applyProps(sprite, props);
    this.afterCreate(sprite);
    return sprite;
  }

  /** @internal */
  _cloneFrom(src: Sprite, props: Record<string, unknown>): Sprite | null {
    if (this.atCloneLimit()) return null;
    const def = src._def;
    let sprite: Sprite;
    try {
      sprite = withConstruction(this, def, () => new def.cls(this, def)) as Sprite;
    } catch (err) {
      reportError(err, { phase: 'run', target: def.name, script: 'constructor' });
      return null;
    }
    sprite.isClone = true;
    sprite._copyFrom(src);
    applyProps(sprite, props);
    this.afterCreate(sprite);
    return sprite;
  }

  /** A copy of a sprite (the original, as it is now), like "make a copy of". */
  cloneOf(name: string): Sprite | null {
    const matches = this.findAll(name);
    const source = matches.find((s) => !s.isClone) ?? matches[0];
    return source ? this._cloneFrom(source, {}) : this.spawn(name);
  }

  private atCloneLimit(): boolean {
    let clones = 0;
    for (const s of this.all) if (s.isClone && !s.destroyed) clones++;
    if (clones < MAX_CLONES) return false;
    warnOnce(`There are already ${MAX_CLONES} copies, the most there can be at once. New copies are made once some are removed.`);
    return true;
  }

  private afterCreate(sprite: Sprite): void {
    sprite._sync(1);
    if (this.state === 'running' || this.state === 'paused') {
      sprite._popIn();
      this.started.add(sprite);
      this.callHook(sprite, 'onSpawn');
    }
  }

  /** @internal */
  _destroy(sprite: Sprite): void {
    if (sprite.destroyed) return;
    this.callHook(sprite, 'onDestroy');
    sprite._destroyed = true;
    sprite._goneThisTick = sprite.visible;
    this._scheduler.stopOwnedBy(sprite);
    this.pendingDestroy.push(sprite);
    sprite.object.visible = false;
    if (this.state !== 'running') this.flushDestroyed();
  }

  /** @internal Sprites a touching() check considers (one removed this tick still counts until it ends). */
  _candidates(target: unknown, self: Sprite): Sprite[] {
    const alive = (s: Sprite) => s !== self && (s.destroyed ? s._goneThisTick : s.visible);
    if (target === undefined || target === null) return this.all.filter(alive);
    if (Array.isArray(target)) return target.flatMap((t) => this._candidates(t, self));
    if (target instanceof Sprite) return alive(target) ? [target] : [];
    if (typeof target === 'string') {
      const wanted = target.toLowerCase();
      if (!this.defNamed(target) && !this.all.some((s) => s.name.toLowerCase() === wanted)) warnOnce(`touching("${target}"): there is no sprite with that name.`);
      return this.all.filter((s) => alive(s) && s.name.toLowerCase() === wanted);
    }
    return [];
  }

  /** @internal The nearest showing sprite with this name (not `self`). */
  _nearest(name: string, self: Sprite): Sprite | null {
    let best: Sprite | null = null;
    let bestD = Infinity;
    for (const s of this.findAll(name)) {
      if (s === self || !s.visible) continue;
      const d = Math.hypot(s.x - self.x, s.z - self.z);
      if (d < bestD) {
        best = s;
        bestD = d;
      }
    }
    return best;
  }

  /** @internal A target (sprite, name, "mouse", "random", point) as a place. */
  _resolvePoint(target: TargetLike, self?: Sprite): Point3 | null {
    if (target instanceof Sprite) return target.destroyed ? null : target.position;
    if (typeof target === 'string') {
      if (target === 'mouse') return { ...this.pointer };
      if (target === 'random') return { x: this.random(-15, 15) + Math.random(), y: 0, z: this.random(-15, 15) + Math.random() };
      const best = self ? this._nearest(target, self) ?? this.find(target) : this.find(target);
      if (!best && !this.defNamed(target)) warnOnce(`No sprite named "${target}".`);
      return best && best !== self ? best.position : null;
    }
    if (target && typeof target === 'object' && 'x' in target) {
      return { x: Number(target.x) || 0, y: Number((target as { y?: number }).y) || 0, z: Number((target as { z?: number }).z) || 0 };
    }
    return null;
  }

  // ---------------------------------------------------------------------------
  // Pointer, picking, projection
  // ---------------------------------------------------------------------------

  /** Where the pointer is on the ground (x, y, z in meters). */
  get pointer(): Point3 {
    return { x: this.pointerPoint.x, y: this.pointerPoint.y, z: this.pointerPoint.z };
  }

  private ray(screenX: number, screenY: number): THREE.Raycaster {
    const ndc = new THREE.Vector2(screenX / (STAGE_WIDTH / 2), screenY / (STAGE_HEIGHT / 2));
    this.raycaster.setFromCamera(ndc, this.camera.three);
    return this.raycaster;
  }

  private updatePointer(): void {
    const m = this.input.mouse;
    // In 3D, mouse.x/y are where it is on the screen (stage coordinates).
    m.x = m.screenX;
    m.y = m.screenY;
    const ray = this.ray(m.screenX, m.screenY).ray;
    // Walk the ray to the ground (it has hills far away).
    const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
    const hit = ray.intersectPlane(plane, new THREE.Vector3());
    if (hit) this.pointerPoint.copy(hit);
  }

  /** @internal The sprite drawn under a screen point (stage coordinates), front first. */
  _pick(screenX: number, screenY: number): Sprite | null {
    const shown = this.all.filter((s) => !s.destroyed && s.visible);
    if (!shown.length) return null;
    this.camera.three.updateMatrixWorld();
    const hits = this.ray(screenX, screenY).intersectObjects(shown.map((s) => s.object), true);
    for (const h of hits) {
      let o: THREE.Object3D | null = h.object;
      while (o && !o.userData.amble) o = o.parent;
      if (o?.userData.amble instanceof Sprite) return o.userData.amble;
    }
    return null;
  }

  /** @internal A world point -> stage coordinates on screen (-240..240, -180..180), or null behind the camera. */
  _toStage(p: THREE.Vector3): { x: number; y: number } | null {
    const v = p.clone().project(this.camera.three);
    if (v.z > 1) return null;
    return { x: (v.x * STAGE_WIDTH) / 2, y: (v.y * STAGE_HEIGHT) / 2 };
  }

  // ---------------------------------------------------------------------------
  // Messages
  // ---------------------------------------------------------------------------

  broadcast(name: string, data?: unknown): void {
    this.dispatch(name, data);
  }

  *broadcastAndWait(name: string, data?: unknown): Generator<void, void, unknown> {
    const running = this.dispatch(name, data);
    while (running.some((c) => !c.done)) yield;
  }

  private dispatch(name: string, data: unknown): Coroutine[] {
    const started: Coroutine[] = [];
    for (const e of this.entities()) {
      const co = this.callHook(e, 'onMessage', [name, data]);
      if (co) started.push(co);
    }
    for (const l of [...(this.listeners.get(name) ?? [])]) {
      if (l.owner?.destroyed) continue;
      try {
        const r = l.fn(data);
        if (isGenerator(r)) started.push(this._scheduler.start(l.owner, `on("${name}")`, r));
      } catch (err) {
        if (err === STOP_GAME) throw err;
        reportError(err, { phase: 'run', target: l.owner?.name, script: `on("${name}")` });
      }
    }
    return started;
  }

  on(name: string, fn: (data: unknown) => unknown, owner: Entity | null = null): () => void {
    let set = this.listeners.get(name);
    if (!set) {
      set = new Set();
      this.listeners.set(name, set);
    }
    const entry = { fn, owner };
    set.add(entry);
    return () => set!.delete(entry);
  }

  // ---------------------------------------------------------------------------
  // Randomness and the rest
  // ---------------------------------------------------------------------------

  random(min: number, max: number): number {
    const lo = Math.min(Number(min), Number(max));
    const hi = Math.max(Number(min), Number(max));
    if (Number.isInteger(lo) && Number.isInteger(hi)) return lo + Math.floor(Math.random() * (hi - lo + 1));
    return lo + Math.random() * (hi - lo);
  }

  pick<T>(list: readonly T[]): T | undefined {
    return list.length ? list[Math.floor(Math.random() * list.length)] : undefined;
  }

  chance(p: number): boolean {
    return Math.random() < Number(p);
  }

  shuffle<T>(list: readonly T[]): T[] {
    const out = [...list];
    for (let i = out.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [out[i], out[j]] = [out[j], out[i]];
    }
    return out;
  }

  /** Smooth noise from 0 to 1 at (x, y): near points give near values (try x / 10 for gentle hills, in meters). */
  noise(x: number, y = 0): number {
    return valueNoise(Number(x) || 0, Number(y) || 0, this.seed);
  }

  *ask(question: string): Generator<void, string, unknown> {
    let answer: string | null = null;
    void this.ui.ask(String(question)).then((a) => {
      answer = a;
    });
    while (answer === null) yield;
    this.lastAnswer = answer;
    return answer;
  }

  /** Gravity in meters per second squared (default 24: snappy game gravity). */
  get physics(): { gravity: number } {
    const p = this._physics;
    return {
      get gravity() {
        return p.gravity;
      },
      set gravity(g: number) {
        p.gravity = Math.abs(Number(g)) || 0;
      },
    };
  }

  music(name: string | null, opts: { volume?: number } = {}): void {
    if (!name) {
      this._audio.music(null);
      return;
    }
    const key = this._findSound(this.stageDef, name);
    if (!key) {
      warnOnce(`music("${name}"): no sound with that name.`);
      return;
    }
    this._audio.music(key, opts);
  }

  stopAllSounds(): void {
    this._audio.stopAll();
  }

  /** @internal */
  _findSound(def: TargetDef, name: string): string | null {
    const exact = def.sounds.get(name) ?? this.stageDef?.sounds.get(name);
    if (exact) return exact;
    const lower = String(name).toLowerCase();
    for (const d of [def, this.stageDef, ...this.defs.values()]) {
      if (!d) continue;
      for (const [n, key] of d.sounds) if (n === name || n.toLowerCase() === lower) return key;
    }
    return null;
  }

  /** @internal */
  _checkFailed(target: string, check: string): void {
    const key = `${target}|${check}`;
    if (this.failedChecks.has(key)) return;
    this.failedChecks.add(key);
    reportError(new Error(`This check wasn't true: ${check}`), { phase: 'run', target, script: 'check' });
  }

  /** Draw calls and triangles of the last frame, and how many props are placed (for the budget). */
  stats(): { calls: number; triangles: number; sprites: number; props: Record<string, number>; tickMs: number; drawMs: number } {
    const info = this.host.renderer?.info.render;
    return { calls: info?.calls ?? 0, triangles: info?.triangles ?? 0, sprites: this.all.length, props: this.world.propCounts(), tickMs: this.timing.tick, drawMs: this.timing.draw };
  }
}

const RESERVED_FIELDS = new Set(['game', 'name', 'id', 'isClone', 'object']);

function applyProps(sprite: Sprite, props: Record<string, unknown>): void {
  const order = ['size', 'gravity', 'heading', 'angle', 'x', 'z', 'y'];
  const keys = Object.keys(props).sort((a, b) => {
    const ia = order.indexOf(a);
    const ib = order.indexOf(b);
    return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib);
  });
  for (const key of keys) {
    if (RESERVED_FIELDS.has(key)) continue;
    try {
      (sprite as unknown as Record<string, unknown>)[key] = props[key];
    } catch (err) {
      reportError(err, { phase: 'run', target: sprite.name, script: 'spawn' });
    }
  }
}
