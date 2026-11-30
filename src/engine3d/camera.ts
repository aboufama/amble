/**
 * The 3D camera. By default it follows the player from a three-quarter view: about 40 degrees down,
 * about 8 times the player's height away, from the +z side (so +x is to the right on screen and -z is
 * away, up the screen), never turning with the player's heading. Other views: behind, top, side,
 * first person, orbit, and a fixed place. `shake()` adds a jolt to any of them.
 */
import * as THREE from 'three';
import type { Input } from '../engine/input';

const DEG = Math.PI / 180;

/** What the camera can look at: a sprite (its feet, its height, its heading). */
export interface CameraTarget {
  readonly destroyed: boolean;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly heading: number;
  /** Its height in meters. */
  readonly height: number;
  /** Where it is drawn this frame (between ticks). */
  _drawnAt?(out: THREE.Vector3): THREE.Vector3;
}

export interface FollowOptions {
  /** Meters away (default: 8 times its height). */
  distance?: number;
  /** Degrees down (default 40). */
  angle?: number;
  /** Degrees around (0 = from +z; default 0). */
  around?: number;
  /** 0 snaps, 0.95 is very floaty (default 0.85). */
  smooth?: number;
  /** Looks at this height above its feet (default: half its height). */
  lookHeight?: number;
}

type Mode =
  | { kind: 'fixed'; at: THREE.Vector3; look: THREE.Vector3 }
  | { kind: 'follow' | 'behind' | 'top' | 'side'; target: CameraTarget; distance: number | null; angle: number; around: number; smooth: number; lookHeight: number | null; turn: boolean }
  | { kind: 'firstPerson'; target: CameraTarget; height: number | null; mouseLook: boolean; pitch: number }
  | { kind: 'orbit'; target: CameraTarget | THREE.Vector3; distance: number; height: number; speed: number; angle: number };

export class CameraRig {
  readonly three: THREE.PerspectiveCamera;
  private mode: Mode = { kind: 'fixed', at: new THREE.Vector3(0, 7, 10), look: new THREE.Vector3(0, 0.5, 0) };
  /** Set once game code picks a view itself (the default no longer moves it to a new player). */
  chosen = false;
  private readonly at = new THREE.Vector3();
  private readonly look = new THREE.Vector3();
  private readonly wantAt = new THREE.Vector3();
  private readonly wantLook = new THREE.Vector3();
  private snap = true;
  private headingNow = 0;
  private shakeStrength = 0;
  private shakeLeft = 0;
  private shakeTotal = 0;
  private readonly tmp = new THREE.Vector3();

  constructor(private readonly input: Input | null, aspect = 4 / 3) {
    this.three = new THREE.PerspectiveCamera(50, aspect, 0.1, 900);
    this.three.position.set(0, 7, 10);
    this.three.lookAt(0, 0.5, 0);
  }

  /** The thing the camera follows (null for a fixed or orbiting view of a point). */
  get target(): CameraTarget | null {
    const m = this.mode;
    if (m.kind === 'fixed') return null;
    if (m.kind === 'orbit') return m.target instanceof THREE.Vector3 ? null : m.target;
    return m.target;
  }

  /** The default view: three-quarter, from above and in front, not turning with its heading. */
  follow(target: CameraTarget | null, opts: FollowOptions = {}): void {
    this.input?.unlockPointer();
    this.chosen = true;
    if (!target) {
      this.place(this.three.position.clone(), this.look.clone());
      return;
    }
    this.setFollow('follow', target, opts, 40, false);
  }

  /** @internal The engine's own choice (the first character), until the game chooses. */
  _default(target: CameraTarget): void {
    if (this.chosen) return;
    this.setFollow('follow', target, {}, 40, false);
    this.chosen = false;
  }

  /** Over its shoulder: behind it, turning as it turns. */
  behind(target: CameraTarget, opts: FollowOptions = {}): void {
    this.input?.unlockPointer();
    this.chosen = true;
    this.setFollow('behind', target, { distance: opts.distance ?? target.height * 4.5, ...opts }, opts.angle ?? 18, true);
  }

  /** Looking straight down on it (a map view). */
  top(target: CameraTarget, opts: FollowOptions = {}): void {
    this.input?.unlockPointer();
    this.chosen = true;
    this.setFollow('top', target, { distance: opts.distance ?? Math.max(12, target.height * 14), ...opts }, opts.angle ?? 82, false);
  }

  /** From the side, nearly level (a side-scroller's view): +x is to the right. */
  side(target: CameraTarget, opts: FollowOptions = {}): void {
    this.input?.unlockPointer();
    this.chosen = true;
    this.setFollow('side', target, { distance: opts.distance ?? Math.max(6, target.height * 9), ...opts }, opts.angle ?? 8, false);
  }

  /** Through its eyes. With `mouseLook`, a click captures the mouse and moving it looks around. */
  firstPerson(target: CameraTarget, opts: { height?: number; mouseLook?: boolean } = {}): void {
    this.chosen = true;
    this.mode = { kind: 'firstPerson', target, height: opts.height ?? null, mouseLook: opts.mouseLook ?? false, pitch: 0 };
    if (opts.mouseLook) this.input?.lockPointer();
    this.snap = true;
  }

  /** Circles slowly around a sprite or a point. */
  orbit(target: CameraTarget | { x: number; y?: number; z: number }, opts: { distance?: number; height?: number; speed?: number } = {}): void {
    this.input?.unlockPointer();
    this.chosen = true;
    const t = isTarget(target) ? target : new THREE.Vector3(Number(target.x) || 0, Number(target.y) || 0, Number(target.z) || 0);
    const h = isTarget(target) ? target.height : 1;
    this.mode = { kind: 'orbit', target: t, distance: opts.distance ?? Math.max(6, h * 8), height: opts.height ?? Math.max(3, h * 4), speed: opts.speed ?? 15, angle: 0 };
  }

  /** A fixed camera at (x, y, z), looking at `look` (default: the middle of the ground). */
  place(at: { x: number; y: number; z: number }, look: { x: number; y: number; z: number } = { x: 0, y: 0, z: 0 }): void {
    this.input?.unlockPointer();
    this.chosen = true;
    this.mode = { kind: 'fixed', at: new THREE.Vector3(at.x, at.y, at.z), look: new THREE.Vector3(look.x, look.y, look.z) };
    this.snap = true;
  }

  set position(p: { x: number; y: number; z: number }) {
    this.place(p, this.mode.kind === 'fixed' ? this.mode.look : this.look);
  }

  get position(): THREE.Vector3 {
    return this.three.position;
  }

  lookAt(x: number, y: number, z: number): void {
    if (this.mode.kind !== 'fixed') this.place(this.three.position.clone(), { x, y, z });
    else this.mode.look.set(x, y, z);
  }

  /** A jolt: `strength` meters, fading over `seconds`. */
  shake(strength = 0.25, seconds = 0.3): void {
    this.shakeStrength = Math.max(this.shakeStrength, Math.max(0, Number(strength) || 0));
    this.shakeLeft = this.shakeTotal = Math.max(0.05, Number(seconds) || 0.3);
  }

  /** Field of view in degrees (default 50). */
  get fov(): number {
    return this.three.fov;
  }
  set fov(v: number) {
    this.three.fov = Math.max(10, Math.min(120, Number(v) || 50));
    this.three.updateProjectionMatrix();
  }

  /** The way "up" on the arrow keys goes on the ground: away from the camera (a unit vector in x/z). */
  forward(out = new THREE.Vector3()): THREE.Vector3 {
    out.set(this.look.x - this.at.x, 0, this.look.z - this.at.z);
    if (out.lengthSq() < 1e-8) {
      // Looking straight down: "up" is the way the view's top points.
      const m = this.mode;
      const a = m.kind === 'follow' || m.kind === 'top' || m.kind === 'side' || m.kind === 'behind' ? m.around * DEG : 0;
      out.set(-Math.sin(a), 0, -Math.cos(a));
    }
    return out.normalize();
  }

  private setFollow(kind: 'follow' | 'behind' | 'top' | 'side', target: CameraTarget, opts: FollowOptions, angle: number, turn: boolean): void {
    this.mode = {
      kind,
      target,
      distance: opts.distance ?? null,
      angle: opts.angle ?? angle,
      around: opts.around ?? 0,
      smooth: Math.max(0, Math.min(0.98, opts.smooth ?? 0.85)),
      lookHeight: opts.lookHeight ?? null,
      turn,
    };
    this.headingNow = target.heading;
    this.snap = true;
  }

  /** @internal Places the camera for this frame. */
  _update(dt: number): void {
    const m = this.mode;
    const p = this.tmp;
    let smooth = 0;
    switch (m.kind) {
      case 'fixed':
        this.wantAt.copy(m.at);
        this.wantLook.copy(m.look);
        break;
      case 'follow':
      case 'behind':
      case 'top':
      case 'side': {
        const t = m.target;
        if (t.destroyed) break;
        targetPoint(t, p);
        const h = Math.max(0.2, t.height);
        const dist = m.distance ?? h * 8;
        const lookY = m.lookHeight ?? h * 0.5;
        let around = m.around * DEG;
        if (m.turn) {
          // Behind it: turn with it, smoothly.
          const diff = ((t.heading - this.headingNow + 540) % 360) - 180;
          this.headingNow += diff * Math.min(1, dt * 4);
          around = (this.headingNow + 180) * DEG;
        }
        const down = m.angle * DEG;
        this.wantLook.set(p.x, p.y + lookY, p.z);
        this.wantAt.set(p.x + Math.sin(around) * Math.cos(down) * dist, p.y + lookY + Math.sin(down) * dist, p.z + Math.cos(around) * Math.cos(down) * dist);
        smooth = m.smooth;
        break;
      }
      case 'firstPerson': {
        const t = m.target;
        if (t.destroyed) break;
        targetPoint(t, p);
        const eye = m.height ?? t.height * 0.88;
        if (m.mouseLook && this.input) {
          const target = t as unknown as { heading: number };
          target.heading = target.heading + this.input.mouse.dx * 0.15;
          m.pitch = Math.max(-80, Math.min(80, m.pitch + this.input.mouse.dy * 0.15));
        }
        const hd = t.heading * DEG;
        const pitch = m.pitch * DEG;
        this.wantAt.set(p.x, p.y + eye, p.z);
        this.wantLook.set(p.x + Math.sin(hd) * Math.cos(pitch), p.y + eye + Math.sin(pitch), p.z + Math.cos(hd) * Math.cos(pitch));
        break;
      }
      case 'orbit': {
        m.angle += m.speed * dt;
        const c = m.target instanceof THREE.Vector3 ? p.copy(m.target) : targetPoint(m.target, p);
        const a = m.angle * DEG;
        this.wantLook.set(c.x, c.y + 0.5, c.z);
        this.wantAt.set(c.x + Math.sin(a) * m.distance, c.y + m.height, c.z + Math.cos(a) * m.distance);
        smooth = 0.6;
        break;
      }
    }
    if (this.snap || smooth <= 0) {
      this.at.copy(this.wantAt);
      this.look.copy(this.wantLook);
      this.snap = false;
    } else {
      // Frame-rate independent: `smooth` is how much of the gap is left after 1/60 s.
      const k = 1 - Math.pow(smooth, dt * 60 * 0.55);
      this.at.lerp(this.wantAt, k);
      this.look.lerp(this.wantLook, k);
    }
    this.three.position.copy(this.at);
    if (this.shakeLeft > 0) {
      this.shakeLeft = Math.max(0, this.shakeLeft - dt);
      const s = this.shakeStrength * (this.shakeLeft / this.shakeTotal);
      this.three.position.add(new THREE.Vector3((Math.random() - 0.5) * 2 * s, (Math.random() - 0.5) * 2 * s, (Math.random() - 0.5) * 2 * s));
      if (!this.shakeLeft) this.shakeStrength = 0;
    }
    this.three.lookAt(this.look);
  }

  /** @internal Does the view turn with this target (behind it, or through its eyes)? Then arrows steer like a car. */
  _turnsWithTarget(t: CameraTarget): boolean {
    const m = this.mode;
    return (m.kind === 'firstPerson' || (m.kind === 'behind' && m.turn)) && m.target === t;
  }

  /** Where the camera looks (the middle of the view). */
  get focus(): THREE.Vector3 {
    return this.look;
  }
}

function isTarget(t: unknown): t is CameraTarget {
  return Boolean(t && typeof t === 'object' && 'destroyed' in t && 'heading' in t);
}

function targetPoint(t: CameraTarget, out: THREE.Vector3): THREE.Vector3 {
  return t._drawnAt ? t._drawnAt(out) : out.set(t.x, t.y, t.z);
}
