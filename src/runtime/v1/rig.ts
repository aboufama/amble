import { Object3D, Quaternion, Vector3 } from 'three';

// Solve a direct, unscaled pair in the upper joint's parent space. The whole
// character can be scaled and turned. Meshes should be children of the joints.
const eps = 1e-7;
const clamp01 = (x: number) => Math.max(0, Math.min(1, x));
export function twoBone(upper: Object3D, lower: Object3D, tip: Object3D) {
  if (lower.parent !== upper || tip.parent !== lower) throw new Error('Use three consecutive joints');
  const a = lower.position.length(), b = tip.position.length();
  if (!(a > eps && b > eps)) throw new Error('Both bones need a length');
  const axis = new Vector3(), bend = new Vector3(), elbow = new Vector3(), end = new Vector3();
  const from = new Vector3(), to = new Vector3();
  const turn = new Quaternion(), local = new Quaternion(), inverse = new Quaternion();
  const parentSpace = (v: Vector3) => upper.parent ? upper.parent.worldToLocal(v) : v;
  function point(q: Quaternion, offset: Vector3, direction: Vector3, weight: number) {
    from.copy(offset).normalize().applyQuaternion(q);
    turn.setFromUnitVectors(from, to.copy(direction).normalize());
    local.multiplyQuaternions(turn, q);
    q.slerp(local, weight);
  }
  return {
    reach: a + b,
    /** Target and bend hint are points in world space, never directions.
     * Reapply the authored pose before solving with a partial blend weight. */
    solve(target: Vector3, pole: Vector3, weight = 1): boolean {
      if (!(weight > 0)) return false;
      parentSpace(axis.copy(target)).sub(upper.position);
      const distance = axis.length();
      if (distance < eps) axis.copy(lower.position).applyQuaternion(upper.quaternion).normalize();
      else axis.divideScalar(distance);
      parentSpace(bend.copy(pole)).sub(upper.position);
      bend.addScaledVector(axis, -axis.dot(bend));
      if (bend.lengthSq() < eps * eps) {
        // Collinear hint: retain the current bend plane wherever possible.
        bend.copy(lower.position).applyQuaternion(upper.quaternion);
        bend.addScaledVector(axis, -axis.dot(bend));
        if (bend.lengthSq() < eps * eps) {
          bend.set(Math.abs(axis.x) < .8 ? 1 : 0, Math.abs(axis.x) < .8 ? 0 : 1, 0);
          bend.addScaledVector(axis, -axis.dot(bend));
        }
      }
      const d = Math.max(Math.abs(a - b) + eps, Math.min(a + b, distance));
      const along = (a * a - b * b + d * d) / (2 * d);
      elbow.copy(axis).multiplyScalar(along).addScaledVector(bend.normalize(), Math.sqrt(Math.max(0, a * a - along * along)));
      end.copy(axis).multiplyScalar(d).sub(elbow);
      const blend = clamp01(weight);
      point(upper.quaternion, lower.position, elbow, blend);
      point(lower.quaternion, tip.position, end.applyQuaternion(inverse.copy(upper.quaternion).invert()), blend);
      return distance <= a + b + eps && distance + eps >= Math.abs(a - b);
    },
  };
}

/** Preserve the world-space contact between touchdown and toe-off. Keep one
 * instance per foot. The caller supplies a reachable, terrain-sampled ankle
 * trajectory. A large jump or teleport breaks the lock instead of dragging it. */
export function footPlant(maxDrift = .55) {
  const pin = new Vector3(), output = new Vector3();
  let planted = false;
  return {
    reset() { planted = false; },
    get planted() { return planted; },
    sample(goal: Vector3, contact: boolean, weight = 1) {
      if (!contact) planted = false;
      else if (!planted || pin.distanceToSquared(goal) > maxDrift * maxDrift) {
        planted = true;
        pin.copy(goal);
      }
      output.copy(goal);
      if (planted) output.lerp(pin, clamp01(weight));
      return output;
    },
  };
}
