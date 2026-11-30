import type * as Phaser from 'phaser';
import { parseColor } from './visuals';
import { toWorld } from './physics';

export interface BurstOptions {
  x?: number;
  y?: number;
  /** Color name or "#rrggbb" (default "#ffcc33"). */
  color?: string;
  count?: number;
  /** Speed of the particles (pixels per second). */
  speed?: number;
  /** Particle size (pixels). */
  size?: number;
  /** Seconds each particle lives. */
  lifetime?: number;
  /** Pull particles down (true) or float (false). Default true. */
  gravity?: boolean;
}

/** A soft round dot, shared by every burst of the session. */
export const DOT_TEXTURE = 'amble-dot';

export function ensureDot(textures: Phaser.Textures.TextureManager): void {
  if (textures.exists(DOT_TEXTURE)) return;
  const canvas = textures.createCanvas(DOT_TEXTURE, 64, 64);
  const ctx = canvas?.getContext();
  if (!canvas || !ctx) return;
  const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.45, 'rgba(255,255,255,0.9)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  canvas.refresh();
}

/** Lightens a 0xrrggbb color a little. */
function lighter(color: number): number {
  const r = Math.min(255, ((color >> 16) & 255) + 64);
  const g = Math.min(255, ((color >> 8) & 255) + 64);
  const b = Math.min(255, (color & 255) + 64);
  return (r << 16) | (g << 8) | b;
}

/** Juice: particle bursts, drawn above the sprites. */
export class Effects {
  constructor(private readonly scene: Phaser.Scene) {}

  /** Bursts made lately (stage position and when), so a default pop doesn't double one the game made. */
  private recent: Array<{ x: number; y: number; at: number }> = [];

  /** @internal Did the game make a burst near here just now? */
  _burstNear(x: number, y: number, radius: number): boolean {
    const now = this.scene.time.now;
    this.recent = this.recent.filter((r) => now - r.at < 250);
    return this.recent.some((r) => Math.hypot(r.x - x, r.y - y) < radius);
  }

  /**
   * The default for something that goes as it touches something (a coin collected, an enemy hit by a
   * shot): its own picture breaks into pieces that fly apart, with sparks only in its own colours.
   * Nothing in it comes from outside the drawing.
   */
  pop(image: Phaser.GameObjects.Image, x: number, y: number, palette: number[], size: number): void {
    this.shatter(image, size < 60 ? 3 : 4);
    for (const [i, color] of palette.slice(0, 3).entries()) {
      this.burst({ x, y, color: `#${color.toString(16).padStart(6, '0')}`, count: Math.round(Math.min(12, 4 + size / 10) / (i + 1)), speed: Math.min(240, 80 + size * 1.4), size: Math.max(4, Math.min(10, size / 8)), lifetime: 0.42, gravity: false });
    }
  }

  /** Breaks a picture into a grid of pieces that fly apart, spin and fade (its own pixels, nothing else). */
  shatter(image: Phaser.GameObjects.Image, grid = 3): void {
    const frame = image.frame;
    const fw = frame.width / grid;
    const fh = frame.height / grid;
    const cos = Math.cos(image.rotation);
    const sin = Math.sin(image.rotation);
    for (let gx = 0; gx < grid; gx++)
      for (let gy = 0; gy < grid; gy++) {
        const piece = this.scene.add.image(image.x, image.y, image.texture.key);
        piece.setOrigin(image.originX, image.originY).setScale(image.scaleX, image.scaleY).setRotation(image.rotation).setDepth(image.depth + 0.5).setAlpha(image.alpha);
        piece.setCrop(gx * fw, gy * fh, fw, fh);
        // Each piece flies away from the middle, a little at random.
        const cx = (gx + 0.5) * fw - image.originX * frame.width;
        const cy = (gy + 0.5) * fh - image.originY * frame.height;
        const lx = cx * image.scaleX;
        const ly = cy * image.scaleY;
        const dx = lx * cos - ly * sin;
        const dy = lx * sin + ly * cos;
        const len = Math.hypot(dx, dy) || 1;
        const push = 26 + Math.random() * 30;
        this.scene.tweens.add({
          targets: piece,
          x: image.x + (dx / len) * push,
          y: image.y + (dy / len) * push + 18,
          angle: piece.angle + (Math.random() - 0.5) * 90,
          alpha: 0,
          duration: 380 + Math.random() * 160,
          ease: 'Cubic.easeOut',
          onComplete: () => piece.destroy(),
        });
      }
  }

  /** A one-shot explosion of particles at (x, y), in stage coordinates. */
  burst(opts: BurstOptions = {}): void {
    this.recent.push({ x: opts.x ?? 0, y: opts.y ?? 0, at: this.scene.time.now });
    ensureDot(this.scene.textures);
    const count = Math.max(1, Math.min(500, Math.round(opts.count ?? 24)));
    const speed = opts.speed ?? 180;
    const size = opts.size ?? 10;
    const life = Math.max(0.05, opts.lifetime ?? 0.6);
    const color = parseColor(opts.color, 0xffcc33);
    const at = toWorld(opts.x ?? 0, opts.y ?? 0);
    const emitter = this.scene.add.particles(at.x, at.y, DOT_TEXTURE, {
      speed: { min: speed * 0.4, max: speed },
      angle: { min: 0, max: 360 },
      lifespan: { min: life * 600, max: life * 1000 },
      scale: { start: size / 64, end: (size / 64) * 0.5 },
      alpha: { start: 1, end: 0 },
      tint: [color, lighter(color)],
      gravityY: opts.gravity === false ? 0 : 400,
      emitting: false,
    });
    emitter.setDepth(1e9);
    emitter.explode(count);
    this.scene.time.delayedCall(life * 1000 + 200, () => emitter.destroy());
  }
}
