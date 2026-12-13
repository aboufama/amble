import type * as Phaser from 'phaser';
import { STAGE_HEIGHT, STAGE_WIDTH } from '../player/protocol';

export interface PhysicsOptions {
  /** "dynamic" (moved by physics), "static" (never moves: floors, walls) or "kinematic" (moved by code, pushes others). */
  type?: 'dynamic' | 'static' | 'kinematic';
  /** Collider shape. Default "box". "circle" and "sphere" are the same. */
  shape?: 'box' | 'circle' | 'sphere' | 'capsule';
  mass?: number;
  friction?: number;
  /** Bounciness 0..1 (restitution). */
  bounce?: number;
  /** Prevent the body from rotating (platformer characters). */
  fixedRotation?: boolean;
  /** Gravity multiplier (0 = floats). */
  gravity?: number;
  /** Detect overlaps (onCollide) without physically blocking. */
  sensor?: boolean;
  /** Slows movement over time (air resistance), per second. */
  damping?: number;
  /** Collider size as a fraction of the costume size (default 1). */
  scale?: number;
  /** Fix the lower edge of a reduced hitbox to the art. Upright solid actors do this by default. */
  align?: 'bottom' | 'center';
}

/** Stage pixels per second squared, up is +. */
export const DEFAULT_GRAVITY = -1600;

/** Matter measures velocity in pixels per 60 Hz step and gravity scaled by 1/1000 (see Matter's Body.update). */
const STEP = 60;
const GRAVITY_UNIT = 1000;

/** The parts of the Matter library Amble uses (Phaser bundles it as `Phaser.Physics.Matter.Matter`). */
export interface Matter {
  Body: typeof MatterJS.Body;
  Bodies: typeof MatterJS.Bodies;
  Composite: typeof MatterJS.Composite;
  Query: typeof MatterJS.Query;
  Detector: typeof MatterJS.Detector;
  Collision: { collides(a: Body, b: Body): { normal: Point; bodyA: Body } | null };
}
export type Body = MatterJS.BodyType;

/** Matter's engine as Phaser runs it (its typings miss `gravity`). */
interface Engine {
  gravity: { x: number; y: number; scale: number };
  world: MatterJS.CompositeType;
}

/** A pair of bodies that started touching (with Matter's collision data). */
interface Pair {
  bodyA: Body;
  bodyB: Body;
  collision: { normal?: Point; supports?: Point[] };
}

/** A point in stage coordinates (0, 0 is the middle of the stage, y is up). */
export interface Point {
  x: number;
  y: number;
}

/** Stage coordinates -> Phaser world coordinates (y down, 0, 0 at the stage's top left). */
export function toWorld(x: number, y: number): Point {
  return { x: x + STAGE_WIDTH / 2, y: STAGE_HEIGHT / 2 - y };
}

/** Phaser world coordinates -> stage coordinates. */
export function toStage(x: number, y: number): Point {
  return { x: x - STAGE_WIDTH / 2, y: STAGE_HEIGHT / 2 - y };
}

export interface RayHit<T> {
  body: Body;
  owner: T | null;
  distance: number;
  point: Point;
  /** Outward surface normal, null at the origin inside a body. */
  normal: Point | null;
}

export interface CollisionEvent<T> {
  a: T | null;
  b: T | null;
  /** Where they touched and the contact normal from b toward a, in stage coordinates (null for sensors). */
  point: Point | null;
  normal: Point | null;
  sensor: boolean;
}

/**
 * One game's physics, on Phaser's Matter: bodies in stage units (pixels per second, y up),
 * stepped by the game's fixed ticks, with collisions reported as pairs of owners.
 */
export class PhysicsWorld<T> {
  readonly M: Matter;
  private readonly owners = new Map<number, T>();
  private readonly gravityFactors = new Map<Body, number>();
  // One transform per tick, even when scripts assign x, y and angle separately.
  private readonly platforms = new Map<Body, { x: number; y: number; angle: number }>();
  private readonly dynamic = new Map<Body, number>();
  private pending: Array<CollisionEvent<T>> = [];
  private gravityStage: Point = { x: 0, y: DEFAULT_GRAVITY };

  constructor(
    private readonly scene: Phaser.Scene,
    matter: Matter,
  ) {
    this.M = matter;
    this.gravity = this.gravityStage;
    scene.matter.world.on('collisionstart', (event: { pairs: Pair[] }) => {
      for (const pair of event.pairs) {
        const a = pair.bodyA.parent ?? pair.bodyA;
        const b = pair.bodyB.parent ?? pair.bodyB;
        const sensor = a.isSensor || b.isSensor;
        const support = pair.collision.supports?.[0];
        const n = pair.collision.normal;
        this.pending.push({
          a: this.owners.get(a.id) ?? null,
          b: this.owners.get(b.id) ?? null,
          point: !sensor && support ? toStage(support.x, support.y) : null,
          normal: !sensor && n ? { x: n.x, y: -n.y } : null,
          sensor,
        });
      }
    });
  }

  private get engine(): Engine {
    return this.scene.matter.world.engine as unknown as Engine;
  }

  /** Gravity in stage pixels per second squared (y up). */
  get gravity(): Point {
    return { ...this.gravityStage };
  }

  set gravity(g: { x?: number; y?: number }) {
    this.gravityStage = { x: Number(g.x ?? this.gravityStage.x) || 0, y: Number(g.y ?? this.gravityStage.y) || 0 };
    this.engine.gravity.x = this.gravityStage.x / GRAVITY_UNIT;
    this.engine.gravity.y = -this.gravityStage.y / GRAVITY_UNIT;
    this.engine.gravity.scale = 0.001;
  }

  /**
   * Creates a body for `owner`: `center` is the collider's middle and `angle` its rotation, in stage
   * coordinates; `size` is in stage pixels.
   */
  createBody(owner: T, center: Point, size: { width: number; height: number }, angle: number, opts: PhysicsOptions): Body {
    const { M } = this;
    const type = opts.type ?? 'dynamic';
    const k = opts.scale ?? 1;
    const w = Math.max(1, size.width * k);
    const h = Math.max(1, size.height * k);
    const at = toWorld(center.x, center.y);
    const options: MatterJS.IChamferableBodyDefinition = {
      isStatic: type !== 'dynamic',
      isSensor: Boolean(opts.sensor),
      friction: opts.friction ?? 0.5,
      frictionStatic: 0.5,
      restitution: Math.max(0, Math.min(1, opts.bounce ?? 0)),
      frictionAir: Math.max(0, Number(opts.damping) || 0) / STEP,
      label: 'amble',
    };
    const kind = opts.shape ?? 'box';
    let body: Body;
    if (kind === 'circle' || kind === 'sphere') body = M.Bodies.circle(at.x, at.y, Math.min(w, h) / 2, options);
    else if (kind === 'capsule') body = M.Bodies.rectangle(at.x, at.y, w, h, { ...options, chamfer: { radius: Math.max(0, Math.min(w, h) / 2 - 0.5) } });
    else body = M.Bodies.rectangle(at.x, at.y, w, h, options);
    M.Body.setAngle(body, (-angle * Math.PI) / 180);
    // Matter's setStatic overwrites both coefficients at construction.
    // Leave the defaults alone, but honor explicit surface properties.
    if (body.isStatic) {
      if (opts.friction !== undefined) body.friction = options.friction!;
      if (opts.bounce !== undefined) body.restitution = options.restitution!;
    }
    if (type === 'dynamic') {
      M.Body.setMass(body, Math.max(0.0001, opts.mass ?? 1));
      if (opts.fixedRotation) M.Body.setInertia(body, Infinity);
      const factor = opts.gravity ?? 1;
      if (factor === 0) (body as Body & { ignoreGravity: boolean }).ignoreGravity = true;
      else if (factor !== 1) this.gravityFactors.set(body, factor);
    }
    if (type === 'kinematic') this.platforms.set(body, { ...body.position, angle: body.angle });
    if (type === 'dynamic') this.dynamic.set(body, Math.min(w, h));
    this.owners.set(body.id, owner);
    this.scene.matter.world.add(body);
    return body;
  }

  removeBody(body: Body): void {
    this.owners.delete(body.id);
    this.gravityFactors.delete(body);
    this.dynamic.delete(body);
    this.platforms.delete(body);
    this.scene.matter.world.remove(body);
  }

  ownerOf(body: Body): T | null {
    return this.owners.get((body.parent ?? body).id) ?? null;
  }

  /** Moves a body (keeping its velocity, unless `carry` turns the move into velocity, for kinematic bodies). */
  place(body: Body, center: Point, angle: number | null, carry = false): void {
    const at = toWorld(center.x, center.y);
    this.M.Body.setPosition(body, at, carry);
    if (angle !== null) this.M.Body.setAngle(body, (-angle * Math.PI) / 180, carry);
  }

  /** Velocity in stage pixels per second (y up). */
  velocityOf(body: Body): Point {
    return { x: body.velocity.x * STEP, y: -body.velocity.y * STEP };
  }

  setVelocity(body: Body, v: Point): void {
    this.M.Body.setVelocity(body, { x: v.x / STEP, y: -v.y / STEP });
  }

  /** A push over one tick, in mass * pixels per second squared. */
  applyForce(body: Body, force: Point, at?: Point): void {
    // Matter turns force / mass into pixels per step, per step, times the step in milliseconds squared:
    // (1/60 s)^2 * (1000/60 ms)^2 makes one unit of Matter force a millionth of ours.
    const k = 1 / (STEP * STEP * (1000 / STEP) ** 2);
    this.M.Body.applyForce(body, at ? toWorld(at.x, at.y) : body.position, { x: force.x * k, y: -force.y * k });
  }

  /** Steps the world one fixed tick. */
  step(): void {
    const g = this.engine.gravity;
    for (const [body, factor] of this.gravityFactors) {
      body.force.x += body.mass * g.x * g.scale * (factor - 1);
      body.force.y += body.mass * g.y * g.scale * (factor - 1);
    }
    // Only subdivide ticks at risk of skipping right through a thin surface.
    // Scripts, inputs and animations still advance exactly once. Matter clears
    // forces after each integration, so hold the same force for the entire tick.
    let steps = 1;
    for (const [body, width] of this.dynamic) {
      const travel = Math.max(Math.abs(body.velocity.x), Math.abs(body.velocity.y));
      steps = Math.max(steps, Math.min(8, Math.ceil(travel / (width * 0.5))));
    }
    if (steps === 1 && !this.platforms.size) {
      this.scene.matter.world.step(1000 / STEP);
      return;
    }
    const forces = [];
    if (steps > 1) {
      for (const body of this.dynamic.keys()) {
        if (body.force.x || body.force.y || body.torque) forces.push({ body, ...body.force, torque: body.torque });
      }
    }
    const moving = [];
    for (const [body, prev] of this.platforms) {
      const vx = body.position.x - prev.x, vy = body.position.y - prev.y;
      const angle = body.angle - prev.angle;
      const spin = Math.atan2(Math.sin(angle), Math.cos(angle));
      if (steps > 1 && (vx || vy || spin)) {
        moving.push({ body, vx, vy, spin });
        this.M.Body.setPosition(body, prev);
        this.M.Body.setAngle(body, body.angle - spin);
      }
      prev.x += vx;
      prev.y += vy;
      prev.angle += angle;
      this.M.Body.setVelocity(body, { x: vx / steps, y: vy / steps });
      this.M.Body.setAngularVelocity(body, spin / steps);
    }
    for (let i = 0; i < steps; i++) {
      for (const { body, vx, vy, spin } of moving) {
        this.M.Body.setPosition(body, { x: body.position.x + vx / steps, y: body.position.y + vy / steps });
        this.M.Body.setAngle(body, body.angle + spin / steps);
      }
      if (i) for (const f of forces) {
        f.body.force.x += f.x;
        f.body.force.y += f.y;
        f.body.torque += f.torque;
      }
      this.scene.matter.world.step(1000 / (STEP * steps));
    }
    for (const { body, vx, vy, spin } of moving) {
      this.M.Body.setVelocity(body, { x: vx, y: vy });
      this.M.Body.setAngularVelocity(body, spin);
    }
  }

  /** Collisions that started during the last step. */
  takeEvents(): Array<CollisionEvent<T>> {
    const events = this.pending;
    this.pending = [];
    return events;
  }

  /** Test the actual collider, including narrow and tilted supports. Project
   * it down a fraction of a pixel so flush spawns work before the first step.
   * Never move a live body or generate a collision event for a query. */
  supportNormal(body: Body, includeSeparating = false): Point | null {
    if (body.isSensor) return null;
    const gap = 0.25;
    const bounds = body.bounds;
    let probe: Body | undefined;
    for (const other of this.M.Composite.allBodies(this.engine.world) as Body[]) {
      if (other === body || other.isSensor || !this.M.Detector.canCollide(body.collisionFilter, other.collisionFilter)) continue;
      const b = other.bounds;
      if (b.max.x <= bounds.min.x || b.min.x >= bounds.max.x || b.min.y > bounds.max.y + gap || b.max.y <= bounds.min.y) continue;
      probe ??= { ...body, position: { x: body.position.x, y: body.position.y + gap },
        vertices: body.vertices!.map(v => ({ ...v, y: v.y + gap })) };
      const parts = other.parts;
      for (let i = parts.length > 1 ? 1 : 0; i < parts.length; i++) {
        if (parts[i].isSensor) continue;
        const hit = this.M.Collision.collides(probe, parts[i]);
        if (!hit) continue;
        // Matter's normal points from B towards A in screen coordinates.
        const sign = hit.bodyA === probe ? 1 : -1;
        if (hit.normal.y * sign >= -0.5) continue;
        const vx = body.velocity.x - other.velocity.x, vy = body.velocity.y - other.velocity.y;
        if (includeSeparating || (vx * hit.normal.x + vy * hit.normal.y) * sign <= 0.01) {
          return { x: hit.normal.x * sign, y: -hit.normal.y * sign };
        }
      }
    }
    return null;
  }

  /** Exact segment entry into solid convex parts, nearest first. A wide
   * surface can start much closer than the center of a small obstacle. */
  raycast(from: Point, to: Point, ignore?: Body | null): RayHit<T>[] {
    const a = toWorld(from.x, from.y), b = toWorld(to.x, to.y);
    const dx = b.x - a.x, dy = b.y - a.y;
    const length = Math.hypot(dx, dy);
    const out: RayHit<T>[] = [];
    for (const body of this.M.Composite.allBodies(this.engine.world) as Body[]) {
      if (body === ignore || body.isSensor) continue;
      const { min, max } = body.bounds;
      if (min.x > Math.max(a.x, b.x) || max.x < Math.min(a.x, b.x) ||
          min.y > Math.max(a.y, b.y) || max.y < Math.min(a.y, b.y)) continue;
      let t = this.M.Query.point([body], a).length ? 0 : Infinity;
      let normal: Point | null = null;
      for (let i = body.parts.length > 1 ? 1 : 0; i < body.parts.length && t; i++) {
        const part = body.parts[i];
        if (part.isSensor) continue;
        const vs = part.vertices!;
        for (let j = 0; j < vs.length; j++) {
          const v = vs[j], next = vs[(j + 1) % vs.length];
          const ex = next.x - v.x, ey = next.y - v.y;
          const cross = dx * ey - dy * ex;
          if (!cross) continue;
          const x = v.x - a.x, y = v.y - a.y;
          const u = (x * dy - y * dx) / cross;
          const along = (x * ey - y * ex) / cross;
          if (u < 0 || u > 1 || along < 0 || along > 1 || along >= t) continue;
          t = along;
          const k = -Math.sign(cross) / Math.hypot(ex, ey);
          normal = { x: ey * k, y: ex * k };
        }
      }
      if (Number.isFinite(t)) out.push({ body, owner: this.ownerOf(body), distance: t * length,
        point: toStage(a.x + t * dx, a.y + t * dy), normal });
    }
    return out.sort((p, q) => p.distance - q.distance);
  }
}
