import type { Sprite } from './sprite';
import { TrailPath } from './trail';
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
  /** Cone in stage degrees. Omit direction for a radial burst. */
  direction?: number;
  spread?: number;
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

type TrailOptions = Pick<BurstOptions, 'color' | 'size' | 'speed' | 'lifetime' | 'gravity' | 'spread'> & {
  spacing?: number;
  offset?: number;
};
type Emitter = Phaser.GameObjects.Particles.ParticleEmitter;
const limit = (n: number | undefined, fallback: number, min: number, max: number) =>
  Number.isFinite(n) ? Math.max(min, Math.min(max, n!)) : fallback;

export class Effects {
  private readonly emitters = new Set<Emitter>();
  private readonly trails = new Map<Sprite, { step: () => void; stop: () => void }>();

  private room() {
    let left = 300;
    for (const e of this.emitters) left -= e.getAliveParticleCount();
    return Math.max(0, left);
  }

  private retire(emitter: Emitter, life: number) {
    this.scene.time.delayedCall(life * 1000 + 100, () => {
      if (this.emitters.delete(emitter)) emitter.destroy();
    });
  }

  /** One reusable world-space emitter per moving sprite. Old drops stay
   * behind on turns. Repeated calls from update cannot leak emitters. */
  trail(sprite: Sprite, opts: TrailOptions = {}) {
    const active = this.trails.get(sprite);
    if (active) return active;
    if (sprite.destroyed || this.trails.size >= 32 || this.emitters.size >= 64) return { stop() {} };
    const pixel = this.style === 'pixel';
    const color = parseColor(opts.color ?? sprite.palette[0], 0xffffff);
    const size = limit(opts.size, this.defaults.size * 0.65, 1, 64);
    const life = limit(opts.lifetime, this.defaults.life, 0.04, 3);
    const speed = limit(opts.speed, this.defaults.speed * 0.22, 0, 600);
    const spread = limit(opts.spread, 32, 0, 360) * Math.PI / 180;
    const spacing = limit(opts.spacing, Math.max(3, size * 0.7), 2, 120);
    const offset = limit(opts.offset, 0, 0, 200);
    const emitter = this.scene.add.particles(0, 0, this.texture(color), {
      lifespan: life * 1000, speed: 0, emitting: false, maxParticles: 64,
      scale: pixel ? Math.round(size) / 64 : { start: size / 64, end: size / 256 },
      alpha: { start: 0.85, end: 0 }, tint: color, gravityY: opts.gravity ? 400 : 0,
      blendMode: this.style === 'neon' ? 'ADD' : 'NORMAL',
    });
    this.emitters.add(emitter);
    const visible = () => sprite.visible && sprite.opacity > 0;
    const path = new TrailPath(sprite.x, sprite.y, visible(), spacing);
    const emit = (x: number, y: number, nx: number, ny: number) => {
      if (this.room() < 1) return;
      const p = toWorld(x - nx * offset, y - ny * offset);
      const drop = emitter.emitParticleAt(p.x, p.y, 1);
      if (!drop) return;
      const a = Math.atan2(ny, -nx) + (Math.random() - 0.5) * spread;
      drop.velocityX = Math.cos(a) * speed;
      drop.velocityY = Math.sin(a) * speed;
    };
    const handle = {
      stop: () => {
        if (this.trails.get(sprite) !== handle) return;
        this.trails.delete(sprite);
        this.retire(emitter, life);
      },
      step: () => {
        if (sprite.destroyed) return handle.stop();
        emitter.setDepth(sprite.layer - 0.01);
        path.step(sprite.x, sprite.y, visible(), emit);
      },
    };
    this.trails.set(sprite, handle);
    return handle;
  }

  /** @internal Runs after contacts have resolved. */
  tick() {
    for (const trail of this.trails.values()) trail.step();
  }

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
    this.trails.clear();
    for (const emitter of this.emitters) emitter.destroy();
    this.emitters.clear();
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
    const room = this.room();
    if (!room || this.emitters.size >= 64) return;
    this.expire(now);
    this.recent.push({ x, y, at: now });
    const defaults = this.defaults;
    const count = Math.round(limit(opts.count, Math.min(room, defaults.count), 1, room));
    const direction = limit(opts.direction, 0, -36000, 36000);
    const half = limit(opts.spread, 60, 0, 360) / 2;
    const speed = opts.speed ?? defaults.speed;
    const size = opts.size ?? defaults.size;
    const life = limit(opts.lifetime, defaults.life, 0.05, 10);
    const requested = parseColor(opts.color, -1);
    const color = requested < 0 ? this.sample(x, y) : requested;
    const at = toWorld(x, y);
    const pixel = this.style === 'pixel';
    const emitter = this.scene.add.particles(at.x, at.y, this.texture(color), {
      speed: { min: speed * 0.4, max: speed },
      angle: Number.isFinite(opts.direction)
        ? (half ? { min: -direction - half, max: -direction + half } : -direction)
        : { min: 0, max: 360 },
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
    this.emitters.add(emitter);
    this.retire(emitter, life);
  }
}
