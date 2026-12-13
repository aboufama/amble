export function damp(value: number, target: number, rate: number, dt: number) {
  return target + (value - target) * Math.exp(-rate * dt);
}

/** Exact critically damped response for a fixed target. Use one per independent
 * axis. Snap on cuts / respawns instead of carrying the old velocity forward. */
export function spring(initial: number, rate = 12) {
  let value = initial, velocity = 0;
  return {
    snap(next = initial) { value = next; velocity = 0; return value; },
    step(target: number, dt: number) {
      const delta = value - target, c = velocity + rate * delta, decay = Math.exp(-rate * dt);
      value = target + (delta + c * dt) * decay;
      velocity = (velocity - rate * c * dt) * decay;
      return value;
    },
  };
}

type Point = { x: number; y: number; z: number };
/** Segment against an axis-aligned box. Expand its half extents by the mover's
 * half extents first. Returns the first contact along the travel, even if the
 * mover would have crossed the entire box between frames. No solver needed. */
export function sweep(from: Point, to: Point, center: Point, half: Point) {
  let enter = -Infinity, exit = Infinity, nx = 0, ny = 0, nz = 0;
  for (const axis of ['x', 'y', 'z'] as const) {
    const offset = center[axis] - from[axis], extent = half[axis], speed = to[axis] - from[axis];
    if (Math.abs(speed) < 1e-10) {
      if (Math.abs(offset) > extent) return null;
      continue;
    }
    const sign = speed > 0 ? -1 : 1;
    const near = (offset + sign * extent) / speed;
    exit = Math.min(exit, (offset - sign * extent) / speed);
    if (near > enter) {
      enter = near;
      nx = axis === 'x' ? sign : 0;
      ny = axis === 'y' ? sign : 0;
      nz = axis === 'z' ? sign : 0;
    }
    if (enter > exit || enter > 1 || exit < 0) return null;
  }
  if (exit === 0 && enter < 0) return null;
  return enter < 0 ? { t: 0, nx: 0, ny: 0, nz: 0 } : { t: enter, nx, ny, nz };
}
