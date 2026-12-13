/** Canvas coordinates, pixels and seconds. No DOM, rendering or wall clock in the simulation. */
export const DT = 1 / 120;
export class Clock {
  private pending = 0;
  advance(seconds: number, tick: () => void): number {
    // Leave excess time behind after a tab switch. Never feed a long frame into collision detection.
    this.pending += Math.max(0, Math.min(0.1, seconds));
    while (this.pending + 1e-10 >= DT) {
      tick();
      this.pending -= DT;
    }
    return Math.max(0, this.pending / DT);
  }
}

export class Body {
  vx = 0;
  vy = 0;
  gravity = 0;
  bounce = 0;
  grounded = false;
  active = true;
  angle = 0;
  flip = false;
  fps = 0;
  phase = 0;
  coyote = 0;
  buffered = 0;
  land = 0;
  px: number;
  py: number;
  constructor(public name: string, public x: number, public y: number, public w: number, public h: number) {
    this.px = x;
    this.py = y;
  }
  warp(x: number, y: number) {
    this.px = this.x = x;
    this.py = this.y = y;
  }
}

/** Relative slab intersection, including fast objects that pass completely through between ticks. */
function sweep(a: Body, b: Body, dx: number, dy: number, x0 = a.px, y0 = a.py) {
  const w = (a.w + b.w) / 2, h = (a.h + b.h) / 2;
  const x = b.px - x0, y = b.py - y0;
  if ((!dx && Math.abs(x) >= w) || (!dy && Math.abs(y) >= h)) return;
  const tx = dx ? (x - Math.sign(dx) * w) / dx : -Infinity;
  const ty = dy ? (y - Math.sign(dy) * h) / dy : -Infinity;
  const enter = Math.max(tx, ty);
  const exit = Math.min(dx ? tx + 2 * w / Math.abs(dx) : Infinity, dy ? ty + 2 * h / Math.abs(dy) : Infinity);
  if (enter < -1e-9 || enter > 1 || enter >= exit) return;
  return { t: Math.max(0, enter), vertical: ty >= tx };
}

export function touches(a: Body, b: Body): boolean {
  if (!a.active || !b.active || a === b) return false;
  if (Math.abs(a.x - b.x) * 2 < a.w + b.w && Math.abs(a.y - b.y) * 2 < a.h + b.h) return true;
  return !!sweep(a, b, a.x - a.px - (b.x - b.px), a.y - a.py - (b.y - b.py));
}

/** Sweep to the earliest contact, then spend remaining time sliding along the surface. */
export function move(a: Body, walls: Body[]) {
  // A sweep starts outside its target. Resolve a spawn or resize inside
  // a solid before sweeping so a small overlap cannot fall through it.
  for (let pass = 0; pass < 4; pass++) {
    let best = Infinity, ox = 0, oy = 0;
    for (const b of walls) {
      if (!b.active || b === a) continue;
      const dx = a.x - b.x, dy = a.y - b.y;
      const px = (a.w + b.w) / 2 - Math.abs(dx), py = (a.h + b.h) / 2 - Math.abs(dy);
      if (px <= 1e-8 || py <= 1e-8 || Math.min(px, py) >= best) continue;
      best = Math.min(px, py);
      ox = px < py ? (dx < 0 ? -px : px) : 0;
      oy = py <= px ? (dy <= 0 ? -py : py) : 0;
    }
    if (!ox && !oy) break;
    a.x += ox;
    a.y += oy;
  }
  a.px = a.x;
  a.py = a.y;
  a.grounded = false;
  a.land = Math.max(0, a.land - DT);
  a.phase += DT * a.fps;
  a.vy += a.gravity * DT;
  let left = DT;
  for (let pass = 0; pass < 4 && left > 1e-9; pass++) {
    const dx = left * a.vx, dy = left * a.vy;
    if (!dx && !dy) break;
    let first: ReturnType<typeof sweep>;
    // For subsequent contacts use the last impact as the segment's origin.
    for (const b of walls) {
      if (!b.active || b === a) continue;
      const hit = sweep(a, b, dx, dy, a.x, a.y);
      if (hit && (!first || hit.t < first.t)) first = hit;
    }
    a.x += dx * (first?.t ?? 1);
    a.y += dy * (first?.t ?? 1);
    if (!first) break;
    left *= 1 - first.t;
    const restitution = Math.max(0, Math.min(1, a.bounce));
    if (first.vertical) {
      if (a.vy > 0) {
        if (a.vy > 135) a.land = 0.11;
        a.grounded = a.vy * restitution < 15;
      }
      a.vy = a.grounded ? 0 : -a.vy * restitution;
    } else a.vx *= -restitution;
  }
  // Sliding may leave an edge during the unused part of the tick.
  if (a.vy === 0) {
    a.grounded = walls.some(b => b.active && b !== a &&
      Math.abs(a.x - b.x) * 2 < a.w + b.w &&
      Math.abs(a.y + a.h / 2 - (b.y - b.h / 2)) < 1e-7);
  }
}

/** Buffered jumps and a short grace period after leaving a ledge. */
export function platformer(a: Body, axis: number, jump: boolean, speed: number, strength: number) {
  a.vx += (axis * speed - a.vx) * (1 - Math.exp(-DT * (a.grounded ? 36 : 19)));
  if (axis) a.flip = axis < 0;
  a.fps = a.grounded && Math.abs(a.vx) > 6 ? Math.abs(a.vx) * 2 / a.w : 0;
  if (!a.fps) a.phase = 0;
  a.gravity ||= 940;
  a.coyote = a.grounded ? 0.085 : a.coyote - DT;
  a.buffered = jump ? 0.1 : a.buffered - DT;
  if (a.coyote > 0 && a.buffered > 0) {
    a.vy = -strength;
    a.coyote = a.buffered = 0;
    a.grounded = false;
  }
}
