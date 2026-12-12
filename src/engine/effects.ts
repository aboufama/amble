import type { ArtStyle } from '../project/styles';
import { burstDefaults, drawParticle } from './particleArt';
import type * as Phaser from 'phaser';
import { parseColor } from './visuals';
import { toWorld } from './physics';

export interface BurstOptions {
  x?: number;
  y?: number;
  /** Defaults to the closest visible costume or backdrop. */
  color?: string | number;
  count?: number;
  /** Speed of the particles (pixels per second). */
  speed?: number;
  /** Particle size (pixels). */
  size?: number;
  /** Seconds each particle lives. */
  lifetime?: number;
  /** Pull particles down (true) or float (false). Defaults to the material of the effect. */
  gravity?: boolean;
}

// Generated trails and weather use this key directly. Phaser shares textures across scenes.
export const DOT_TEXTURE = 'amble-dot';

export class Effects {
  private readonly inks = new Map<number, string>();
  private readonly defaults;

  constructor(
    private readonly scene: Phaser.Scene,
    private readonly style: ArtStyle,
    private readonly sample: (x: number, y: number) => number,
  ) {
    this.defaults = burstDefaults(style);
    this.paint(DOT_TEXTURE);
  }

  private paint(key: string, ink?: string): void {
    const textures = this.scene.textures;
    const canvas = textures.exists(key) ? textures.get(key) as Phaser.Textures.CanvasTexture : textures.createCanvas(key, 64, 64);
    if (!canvas) return;
    drawParticle(canvas.getContext(), this.style, ink);
    canvas.setFilter(this.style === 'pixel' ? 1 : 0); // Phaser NEAREST / LINEAR
    canvas.refresh();
  }

  // Phaser's Canvas renderer ignores particle tint. Bake and reuse a bounded set of coloured stamps.
  private texture(color: number): string {
    if ('gl' in this.scene.game.renderer || color === 0xffffff) return DOT_TEXTURE;
    const existing = this.inks.get(color);
    if (existing) return existing;
    if (this.inks.size >= 48) {
      const distance = (c: number) => ((c >> 16) - (color >> 16)) ** 2 +
        (((c >> 8) & 255) - ((color >> 8) & 255)) ** 2 + ((c & 255) - (color & 255)) ** 2;
      const nearest = [...this.inks.keys()].reduce((a, b) => distance(a) <= distance(b) ? a : b);
      return this.inks.get(nearest)!;
    }
    const key = this.scene.sys.settings.key + ':ink:' + color;
    this.paint(key, '#' + color.toString(16).padStart(6, '0'));
    this.inks.set(color, key);
    return key;
  }

  dispose(): void {
    for (const key of this.inks.values()) this.scene.textures.remove(key);
    this.inks.clear();
  }

  /** Bursts made lately (stage position and when), so a default pop doesn't double one the game made. */
  private recent: Array<{ x: number; y: number; at: number }> = [];

  private expire(now: number) {
    let n = 0;
    while (n < this.recent.length && now - this.recent[n].at >= 250) n++;
    if (n) this.recent.splice(0, n);
  }

  /** @internal Did the game make a burst near here just now? */
  _burstNear(x: number, y: number, radius: number): boolean {
    const now = this.scene.time.now;
    this.expire(now);
    return this.recent.some((r) => Math.hypot(r.x - x, r.y - y) < radius);
  }

  /** Use the disappearing costume's own colours. Reserve grid fragments for pixel art or explicit shatter(). */
  pop(image: Phaser.GameObjects.Image, x: number, y: number, palette: number[], size: number): void {
    if (this.style === 'pixel') this.shatter(image, size < 60 ? 3 : 4);
    const defaults = this.defaults;
    const colors = palette.length ? palette.slice(0, 3) : [this.sample(x, y)];
    const scale = Math.max(0.65, Math.min(1.3, size / 60));
    for (const color of colors) {
      this.burst({ x, y, color, count: Math.ceil(defaults.count / colors.length), size: Math.round(defaults.size * scale), speed: defaults.speed * scale });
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
          angle: this.style === 'pixel' ? piece.angle : piece.angle + (Math.random() - 0.5) * 90,
          alpha: 0,
          duration: 380 + Math.random() * 160,
          ease: 'Cubic.easeOut',
          onComplete: () => piece.destroy(),
        });
      }
  }

  /** A one-shot explosion of particles at (x, y), in stage coordinates. */
  burst(opts: BurstOptions = {}): void {
    const { x = 0, y = 0 } = opts;
    const now = this.scene.time.now;
    this.expire(now);
    this.recent.push({ x, y, at: now });
    const defaults = this.defaults;
    const count = Math.max(1, Math.min(500, Math.round(opts.count ?? defaults.count)));
    const speed = opts.speed ?? defaults.speed;
    const size = opts.size ?? defaults.size;
    const life = Math.max(0.05, opts.lifetime ?? defaults.life);
    const requested = parseColor(opts.color, -1);
    const color = requested < 0 ? this.sample(x, y) : requested;
    const at = toWorld(x, y);
    const pixel = this.style === 'pixel';
    const emitter = this.scene.add.particles(at.x, at.y, this.texture(color), {
      speed: { min: speed * 0.4, max: speed },
      angle: { min: 0, max: 360 },
      lifespan: { min: life * 600, max: life * 1000 },
      scale: pixel ? Math.max(1, Math.round(size)) / 64 : { start: size / 64, end: (size / 64) * 0.5 },
      alpha: { start: 1, end: 0 },
      tint: color,
      blendMode: this.style === 'neon' ? 'ADD' : 'NORMAL',
      rotate: pixel ? 0 : { min: -45, max: 45 },
      gravityY: opts.gravity === undefined ? defaults.gravity : opts.gravity ? 400 : 0,
      emitting: false,
    });
    emitter.setDepth(1e9);
    emitter.explode(count);
    this.scene.time.delayedCall(life * 1000 + 200, () => emitter.destroy());
  }
}
