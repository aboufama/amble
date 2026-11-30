/**
 * Amble 3D's physics: small and plain (no wasm). Characters are upright capsules; level geometry
 * (world.box, ramp, wall) and solid sprites are boxes turned about y. Fixed 60 Hz steps: gravity,
 * standing on the ground, on boxes and on ramps (stepping up small ledges), and being pushed out of
 * boxes sideways. Pure maths, so it runs (and is tested) without a browser.
 */

const DEG = Math.PI / 180;

/** A solid box (or wedge), turned `heading` degrees about y around its middle. */
export interface Collider {
  /** Middle of its footprint. */
  x: number;
  z: number;
  /** Its bottom. */
  y: number;
  /** Width (local x), depth (local z) and height. */
  w: number;
  d: number;
  h: number;
  heading: number;
  /** A ramp: its top rises from `y` at local -z to `y + h` at local +z. */
  ramp?: boolean;
  /** The sprite it belongs to (a solid sprite), or null for level geometry. */
  owner: unknown;
}

/** One moving thing: its feet at (x, y, z). */
export interface Body {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  radius: number;
  height: number;
  gravity: boolean;
  /** Bumps into boxes and solid sprites (off for shots and ghosts). */
  collides: boolean;
  grounded: boolean;
  /** Its own collider when it is solid (skipped when it moves). */
  self?: Collider | null;
}

export interface Contact {
  /** The collider's owner (a sprite) or null for level geometry and the ground. */
  owner: unknown;
  /** 'ground', 'top' (standing on it), 'side' or 'below' (bumped its head). */
  kind: 'ground' | 'top' | 'side' | 'below';
}

export const DEFAULT_GRAVITY = 24;

export class Physics {
  /** Meters per second squared, downward. */
  gravity = DEFAULT_GRAVITY;
  readonly colliders = new Set<Collider>();
  /** The ground's height at (x, z): hills far out, flat where play happens. */
  groundAt: (x: number, z: number) => number = () => 0;

  add(c: Collider): Collider {
    this.colliders.add(c);
    return c;
  }

  remove(c: Collider | null | undefined): void {
    if (c) this.colliders.delete(c);
  }

  /** The highest surface under (x, z) at or below `fromY` (ground, box tops, ramps). */
  surfaceBelow(x: number, z: number, fromY: number, radius = 0): number {
    let best = this.groundAt(x, z);
    for (const c of this.colliders) {
      const top = topAt(c, x, z, radius * 0.5);
      if (top !== null && top <= fromY + 1e-6 && top > best) best = top;
    }
    return best;
  }

  /** Moves a body one step: velocity, gravity, then out of whatever it went into. */
  step(b: Body, dt: number): Contact[] {
    const contacts: Contact[] = [];
    const wasGrounded = b.grounded;
    if (b.gravity) b.vy -= this.gravity * dt;
    b.x += b.vx * dt;
    b.y += b.vy * dt;
    b.z += b.vz * dt;
    b.grounded = false;
    if (b.collides) {
      const stepUp = Math.min(0.5, 0.35 * b.height);
      for (const c of this.colliders) {
        if (c === b.self) continue;
        const kind = resolve(b, c, stepUp, wasGrounded);
        if (kind) contacts.push({ owner: c.owner, kind });
      }
    }
    const ground = this.groundAt(b.x, b.z);
    // Walking down a gentle slope (or off a low step) keeps it on the ground instead of hopping.
    const snap = b.gravity && wasGrounded && !b.grounded && b.vy <= 0 && b.y - ground < 0.12;
    if (b.y <= ground + 1e-6 || snap) {
      b.y = ground;
      if (b.vy < 0) b.vy = 0;
      b.grounded = true;
      contacts.push({ owner: null, kind: 'ground' });
    }
    return contacts;
  }
}

/** The collider's top at (x, z) (`margin` extra around its footprint), or null when (x, z) is off it. */
export function topAt(c: Collider, x: number, z: number, margin = 0): number | null {
  const [lx, lz] = toLocal(c, x, z);
  if (Math.abs(lx) > c.w / 2 + margin || Math.abs(lz) > c.d / 2 + margin) return null;
  if (!c.ramp) return c.y + c.h;
  const t = Math.max(0, Math.min(1, (lz + c.d / 2) / c.d));
  return c.y + c.h * t;
}

function toLocal(c: Collider, x: number, z: number): [number, number] {
  const a = -c.heading * DEG;
  const dx = x - c.x;
  const dz = z - c.z;
  // Turning about y by `a`: x' = x cos a + z sin a, z' = -x sin a + z cos a.
  return [dx * Math.cos(a) + dz * Math.sin(a), -dx * Math.sin(a) + dz * Math.cos(a)];
}

function toWorld(c: Collider, lx: number, lz: number): [number, number] {
  const a = c.heading * DEG;
  return [c.x + lx * Math.cos(a) + lz * Math.sin(a), c.z - lx * Math.sin(a) + lz * Math.cos(a)];
}

/** Pushes the capsule out of one collider; says how they met (or null when they didn't). */
function resolve(b: Body, c: Collider, stepUp: number, wasGrounded: boolean): Contact['kind'] | null {
  const head = b.y + b.height;
  if (head <= c.y || b.y >= c.y + c.h + 0.16) return null;
  const [lx, lz] = toLocal(c, b.x, b.z);
  const hw = c.w / 2;
  const hd = c.d / 2;
  // The nearest point of the footprint to the capsule's axis.
  const qx = Math.max(-hw, Math.min(hw, lx));
  const qz = Math.max(-hd, Math.min(hd, lz));
  const ox = lx - qx;
  const oz = lz - qz;
  const dist = Math.hypot(ox, oz);
  if (dist >= b.radius) return null;
  const top = c.ramp ? c.y + c.h * Math.max(0, Math.min(1, (qz + hd) / c.d)) : c.y + c.h;
  // How far its feet are below the top (negative: above it).
  const below = top - b.y;
  // Walking down a ramp (or onto a slightly lower box) keeps it on the surface instead of hopping.
  const snapDown = wasGrounded && b.vy <= 0 ? 0.15 : 1e-6;
  if (below < -snapDown) return null;
  // With its feet near the top, it stands on it (stepping up small ledges, landing on edges).
  const climb = wasGrounded || b.vy <= 0 ? stepUp : 0.05;
  if (b.vy <= 0.01 && below <= climb) {
    b.y = top;
    b.vy = 0;
    b.grounded = true;
    return 'top';
  }
  // Jumping up into its underside.
  if (!c.ramp && b.vy > 0 && b.y < c.y && head > c.y && dist === 0 && head - c.y < 0.4) {
    b.y = c.y - b.height;
    b.vy = 0;
    return 'below';
  }
  // Sideways: out through the nearest side.
  let nx: number;
  let nz: number;
  if (dist > 1e-9) {
    nx = qx + (ox / dist) * b.radius;
    nz = qz + (oz / dist) * b.radius;
  } else {
    const pushX = hw - Math.abs(lx);
    const pushZ = hd - Math.abs(lz);
    if (pushX < pushZ) {
      nx = Math.sign(lx || 1) * (hw + b.radius);
      nz = lz;
    } else {
      nx = lx;
      nz = Math.sign(lz || 1) * (hd + b.radius);
    }
  }
  const [wx, wz] = toWorld(c, nx, nz);
  // Stop the part of its velocity that goes into the box.
  const px = wx - b.x;
  const pz = wz - b.z;
  const len = Math.hypot(px, pz);
  if (len > 1e-9) {
    const ux = px / len;
    const uz = pz / len;
    const into = b.vx * ux + b.vz * uz;
    if (into < 0) {
      b.vx -= into * ux;
      b.vz -= into * uz;
    }
  }
  b.x = wx;
  b.z = wz;
  return 'side';
}
