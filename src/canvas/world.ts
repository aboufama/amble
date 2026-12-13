import { Body, DT, move, platformer, touches } from './motion';
import { burstDefaults, drawParticle } from '../engine/particleArt';
import { alphaMask } from '../engine/visuals';
import { partsOf, poseSvg } from '../compiler/rig2d';
import { svgDataUrl, svgFromDataUrl } from '../project/images';
import type { RunPackage } from '../player/protocol';
import type { ArtStyle } from '../project/styles';
import type { Input } from '../engine/input';
import type { Ui } from '../engine/ui';

export interface Art {
  frames: HTMLImageElement[];
  /** Empty space below each pose, in fractions of the image height. */
  bottom: number[];
  w: number;
  h: number;
  color: string;
}

/** Derive a full, registered cycle from the original drawing, without storing twelve copies in a project. */
export function cycle(svg: string) {
  const parts = partsOf(svg);
  if (!parts.length) return [svg];
  return Array.from({ length: 12 }, (_, frame) => poseSvg(svg, parts.map(({ id }) => {
    const reverse = /back|left|far/i.test(id) !== /arm/i.test(id);
    const amplitude = /leg|arm|wing|fin/i.test(id) ? 24 : /tail|ear/i.test(id) ? 14 : 4;
    return { part: id, degrees: (reverse ? -1 : 1) * amplitude * Math.sin(frame * Math.PI / 6) };
  })));
}

export async function loadArt(pkg: RunPackage) {
  const art = new Map<string, Art>();
  await Promise.all(pkg.targets.map(async target => {
    const c = target.costumes[0];
    if (target.kind !== 'sprite' || c?.kind !== 'image') return;
    const svg = c.isVector && svgFromDataUrl(c.url);
    const urls = svg ? cycle(svg).map(svgDataUrl) : [c.url];
    const frames = await Promise.all(urls.map(async url => {
      const img = new Image();
      img.src = url;
      await img.decode();
      return img;
    }));
    const masks = frames.map(frame => alphaMask(frame, c.width, c.height));
    const mask = masks[0];
    const color = '#' + (mask?.palette[0] ?? 0xffffff).toString(16).padStart(6, '0');
    art.set(target.name, { frames, bottom: masks.map(m => m?.bottom ?? 0), w: c.width, h: c.height, color });
  }));
  return art;
}

interface Particle {
  x: number; y: number; vx: number; vy: number; age: number; life: number; stamp: HTMLCanvasElement;
}

export interface Resources {
  style: ArtStyle;
  art: Map<string, Art>;
  input: Input;
  ui: Ui;
  tone: (hz: number, seconds?: number) => void;
}

export class Stage {
  private bodies: Body[] = [];
  private walls: Body[] = [];
  private wallColors = new WeakMap<Body, string>();
  private particles: Particle[] = [];
  private stamps = new Map<string, HTMLCanvasElement>();
  private effects;
  time = 0;
  ended = false;
  constructor(private resources: Resources) {
    this.effects = burstDefaults(resources.style);
    const accent = resources.art.values().next().value?.color;
    if (accent) resources.ui.root.style.setProperty('--accent', accent);
  }

  start() {}
  update(_dt: number) {}
  draw(_ctx: CanvasRenderingContext2D) {}

  spawn(name: string, x: number, y: number) {
    const art = this.resources.art.get(name);
    if (!art) throw new Error('No drawing named "' + name + '". Available: ' + [...this.resources.art.keys()].join(', '));
    if (this.bodies.length >= 512) throw new Error('Too many active actors. Remove offscreen actors.');
    const body = new Body(name, x, y, art.w, art.h);
    this.bodies.push(body);
    return body;
  }
  wall(x: number, y: number, w: number, h: number, color: string) {
    const b = new Body('', x, y, w, h);
    if (this.walls.length >= 512) throw new Error('Too many walls. Create static scenery once in start().');
    this.walls.push(b);
    this.wallColors.set(b, color);
    return b;
  }
  hit = touches;
  held(key: string) { return this.resources.input.isDown(key); }
  pressed(key: string) { return this.resources.input.wasPressed(key); }
  get pointer() {
    const m = this.resources.input.mouse;
    return { x: 240 + m.screenX, y: 180 - m.screenY, down: m.down, clicked: m.clicked };
  }
  control(a: Body, speed = 165, jump = 0) {
    const input = this.resources.input;
    const x = input.axis('x'), y = -input.axis('y');
    if (jump > 0) return platformer(a, x, this.pressed('space') || this.pressed('up') || this.pressed('w'), speed, jump);
    const step = speed / Math.max(1, Math.hypot(x, y));
    a.vx = x * step; a.vy = y * step;
    if (x) a.flip = x < 0;
    a.fps = x || y ? 1.5 : 0;
  }
  hud(text: string) {
    this.resources.ui.text('score', text, { x: -230, y: 159, size: 14, align: 'left', background: 'var(--control)' });
  }
  hint(text: string) { this.resources.ui.showHint(text); }
  end(text: string) {
    this.ended = true;
    this.resources.ui.showBanner(text);
  }
  tone(hz: number, seconds?: number) { this.resources.tone(hz, seconds); }
  burst(body: Body) {
    const ink = this.resources.art.get(body.name)?.color ?? this.wallColors.get(body) ?? '#fff';
    let stamp = this.stamps.get(ink);
    if (!stamp) {
      stamp = document.createElement('canvas');
      stamp.width = stamp.height = 64;
      drawParticle(stamp.getContext('2d')!, this.resources.style, ink);
      if (this.stamps.size < 48) this.stamps.set(ink, stamp);
    }
    const { count, life, speed } = this.effects;
    for (let i = 0; i < count && this.particles.length < 256; i++) {
      const theta = i * 2.4 + this.time;
      const v = speed * (0.55 + 0.45 * (i % 4) / 3);
      this.particles.push({ x: body.x, y: body.y, vx: v * Math.cos(theta), vy: v * Math.sin(theta), age: 0, life, stamp });
    }
  }
  tick() {
    if (this.ended) return;
    this.resources.input.beginTick();
    this.time += DT;
    this.update(DT);
    if (this.ended) return;
    for (const a of this.bodies) {
      if (!a.active) continue;
      move(a, this.walls);
      if (!Number.isFinite(a.x + a.y + a.w + a.h + a.angle + a.phase)) throw new Error('Non-finite motion on ' + a.name);
    }
    for (const p of this.particles) {
      p.age += DT;
      p.vy += this.effects.gravity * DT;
      p.x += p.vx * DT;
      p.y += p.vy * DT;
    }
    if (this.particles.length) this.particles = this.particles.filter(p => p.age < p.life);
    if (this.bodies.some(a => !a.active)) this.bodies = this.bodies.filter(a => a.active);
    if (this.walls.some(a => !a.active)) this.walls = this.walls.filter(a => a.active);
  }
  render(ctx: CanvasRenderingContext2D, alpha: number) {
    const { art, style } = this.resources;
    const pixel = style === 'pixel';
    ctx.imageSmoothingEnabled = !pixel;
    ctx.clearRect(0, 0, 480, 360);
    ctx.save();
    ctx.beginPath();
    this.draw(ctx);
    ctx.restore();
    for (const b of this.walls) {
      ctx.fillStyle = this.wallColors.get(b)!;
      ctx.fillRect(b.x - b.w / 2, b.y - b.h / 2, b.w, b.h);
    }
    for (const b of this.bodies) {
      if (!b.active) continue;
      const { frames, bottom } = art.get(b.name)!;
      const frame = Math.floor(Math.abs(b.phase) * frames.length) % frames.length;
      // Keep the art planted through pose changes and landing squash. A
      // top-down actor or a rotating object retains its authored center.
      const feet = b.gravity > 0 && !b.angle ? b.h * bottom[frame] : 0;
      const x = b.px + (b.x - b.px) * alpha, y = b.py + (b.y - b.py) * alpha;
      const squash = pixel ? 0 : 0.12 * Math.sin(Math.PI * b.land / 0.11);
      ctx.save();
      ctx.translate(pixel ? Math.round(x) : x, pixel ? Math.round(y) : y + b.h * squash / 2);
      ctx.rotate(b.angle);
      ctx.scale((b.flip ? -1 : 1) / (1 - squash), 1 - squash);
      ctx.drawImage(frames[frame], -b.w / 2, feet - b.h / 2, b.w, b.h);
      ctx.restore();
    }
    ctx.save();
    if (style === 'neon') ctx.globalCompositeOperation = 'lighter';
    for (const p of this.particles) {
      ctx.globalAlpha = 1 - p.age / p.life;
      const size = this.effects.size * (pixel ? 1 : 0.5 + ctx.globalAlpha / 2);
      ctx.drawImage(p.stamp, p.x - size / 2, p.y - size / 2, size, size);
    }
    ctx.restore();
  }
}
