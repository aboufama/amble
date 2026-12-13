import type { Sprite } from './sprite';
import type { Point } from './physics';

/** Observes the actual script / physics boundary in the hidden trial only.
 * A correction, warp or single animation transition is not a recurring fault. */
export class MotionAudit {
  private readonly history = new WeakMap<Sprite, Point & { doubleX: number; doubleY: number; offset: number }>();
  private readonly sent = new Set<string>();
  constructor(private report: (message: string) => void) {}

  private issue(actor: Sprite, message: string) {
    const problem = actor.name + ' (motion): ' + message;
    if (this.sent.size >= 12 || this.sent.has(problem)) return;
    this.sent.add(problem);
    this.report(problem);
  }

  before(actors: readonly Sprite[]) {
    for (const actor of actors) {
      if (actor.destroyed) continue;
      const prior = this.history.get(actor);
      if (!prior) this.history.set(actor, { x: actor.x, y: actor.y, doubleX: 0, doubleY: 0, offset: 0 });
      else { prior.x = actor.x; prior.y = actor.y; }
    }
  }

  scripted(actor: Sprite, dt: number) {
    const prior = this.history.get(actor);
    if (!prior) return;
    const { x, y } = actor.velocity;
    if (!Number.isFinite(actor.x + actor.y + actor.size + actor.angle + x + y)) {
      this.issue(actor, 'Non-finite position, angle, size or velocity. Guard zero-length directions and initialize motion before update.');
      return;
    }
    const repeated = (v: number, distance: number) => Math.abs(v) > 1 && Math.abs(distance - v * dt) < 1e-5;
    prior.doubleX = repeated(x, actor.x - prior.x) ? prior.doubleX + 1 : 0;
    prior.doubleY = repeated(y, actor.y - prior.y) ? prior.doubleY + 1 : 0;
    if (prior.doubleX === 6 || prior.doubleY === 6) {
      const axis = prior.doubleX === 6 ? 'x' : 'y';
      this.issue(actor, 'Velocity applied twice on ' + axis + '. The engine already integrates velocity. Remove the duplicate position step.');
    }
  }

  resolved(actor: Sprite) {
    const prior = this.history.get(actor);
    if (!prior) return;
    const body = actor.body;
    const assumed = actor._def.run.trialSupportOffset;
    if (assumed !== undefined && actor.visible && !body && !actor.angle && !actor.isClone) {
      const look = actor._look();
      if (look?.mask && Math.abs(assumed - look.height * actor.size / 200) < 0.01 &&
          Math.abs(assumed - actor.supportHeight()) > 2) {
        this.issue(actor, 'Scripted ground offset uses half the image height including transparent margins. Measure the resting pose with supportHeight(slope) or use placeOn(surfaceY, slope) at spawn. Match support geometry to the visible art and preserve free flight.');
      }
    }
    // Avoid treating round, rolling, airborne or intentionally centered hitboxes
    // as feet. On a horizontal support an upright box has a known contact plane.
    let mismatch = false;
    if (actor.visible && body && !body.isStatic && !body.isSensor && body.inertia === Infinity &&
        body.vertices?.length === 4 && Math.abs(body.angle) < 1e-6 && Math.abs(body.velocity.y) < 0.02 &&
        actor._checkFooting()) {
      const bounds = actor.bounds();
      const low = Math.max(...body.vertices.map(v => v.y));
      mismatch = bounds.top > bounds.bottom && Math.abs(bounds.bottom - (actor.game.height / 2 - low)) > 1 &&
        (actor.groundNormal()?.y ?? 0) > 0.999;
    }
    prior.offset = mismatch ? prior.offset + 1 : 0;
    if (prior.offset === 6) this.issue(actor, 'A resting sprite and its contact surface disagree. Align the visible bottom to the supporting collider after scaling or changing costume.');
  }
}
