import { useEffect, useRef, useState } from 'react';
import type { Solid } from './engineSolid';

/**
 * The game engine at work, kept to what says "a machine is making this": a body on two feet, two
 * gears that mesh, and a chimney with a lid. One clock drives all of it. The gears turn together (tooth into gap, at the
 * speeds their tooth counts give), faster as the build gets further and for a moment when something
 * is made. A finished drawing leaves once: the body dips, the hatch opens, and the sprite comes out
 * of the top, one at a time. From there the map takes it (GameMap flies its card in from
 * `.engine-mouth`). For a 3D game the same machine is a cel-shaded solid (engineSolid.ts).
 */

/** A drawing the engine has finished: it comes out of the machine. */
export interface EnginePop {
  key: string;
  url: string;
  /** The drawing's SVG, to take its colours. */
  svg?: string;
}

/** The colours a drawing uses most (from its SVG's fills), most used first. */
export function svgColors(svg: string, max = 3): string[] {
  const counts = new Map<string, number>();
  for (const m of svg.matchAll(/(?:fill|stop-color)\s*[:=]\s*["']?\s*(#[0-9a-fA-F]{6}|#[0-9a-fA-F]{3})\b/g)) {
    let c = m[1].toLowerCase();
    if (c.length === 4) c = `#${c[1]}${c[1]}${c[2]}${c[2]}${c[3]}${c[3]}`;
    // Near-white and near-black outlines aren't the drawing's colours.
    const n = parseInt(c.slice(1), 16);
    const r = n >> 16;
    const g = (n >> 8) & 255;
    const b = n & 255;
    const light = (Math.max(r, g, b) + Math.min(r, g, b)) / 2;
    if (light > 238 || light < 22) continue;
    counts.set(c, (counts.get(c) ?? 0) + 1);
  }
  return [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, max).map(([c]) => c);
}

const reduceMotion = () => typeof window !== 'undefined' && (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches || document.documentElement.dataset.motion === 'reduce');

// ---------- The drawing: 200 x 170, every measure on a whole or half unit ----------

export const ENGINE_W = 200;
export const ENGINE_H = 170;
const TAU = Math.PI * 2;
/** The gears: the same tooth size on both (their `module`), or they couldn't mesh. */
export const BIG = { n: 12, r: 22 };
export const MODULE = (2 * BIG.r) / BIG.n;
export const SMALL = { n: 8, r: (MODULE * 8) / 2 };
/** The direction from the big gear's centre to the small one's (up and to the right). */
export const MESH = (-22 * Math.PI) / 180;
const G1 = { x: 86, y: 105 };
const G2 = { x: G1.x + (BIG.r + SMALL.r) * Math.cos(MESH), y: G1.y + (BIG.r + SMALL.r) * Math.sin(MESH) };
/** Where sprites leave: the middle of the chimney's rim. */
const MOUTH = { x: 132, y: 42 };

const f = (n: number) => n.toFixed(2);

/**
 * A gear's outline about (0, 0), a tooth centred on angle 0: flat-topped teeth with straight flanks
 * on a round root, and a round hub hole (wound the other way, so it is cut out).
 */
export function gearPath(r: number, n: number, hub = r * 0.34): string {
  const pitch = TAU / n;
  const tip = r + MODULE * 0.8;
  const root = r - MODULE;
  const at = (a: number, rr: number) => `${f(Math.cos(a) * rr)} ${f(Math.sin(a) * rr)}`;
  let d = '';
  for (let i = 0; i < n; i++) {
    const a = i * pitch;
    d += `${i ? 'L' : 'M'}${at(a - pitch * 0.27, root)}L${at(a - pitch * 0.13, tip)}A${f(tip)} ${f(tip)} 0 0 1 ${at(a + pitch * 0.13, tip)}L${at(a + pitch * 0.27, root)}A${f(root)} ${f(root)} 0 0 1 ${at(a + pitch * 0.73, root)}`;
  }
  return `${d}Z M${f(hub)} 0A${f(hub)} ${f(hub)} 0 1 0 ${f(-hub)} 0A${f(hub)} ${f(hub)} 0 1 0 ${f(hub)} 0Z`;
}

/** The small gear's angle for the big one's: the other way, faster, a tooth always in a gap. */
export const meshed = (a: number) => MESH + Math.PI - Math.PI / SMALL.n - (BIG.n / SMALL.n) * (a - MESH);

// ---------- The clock ----------

const clamp01 = (t: number) => Math.max(0, Math.min(1, t));
const outCubic = (t: number) => 1 - (1 - clamp01(t)) ** 3;
const inOutCubic = (t: number) => ((t = clamp01(t)) < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);

/** How far the body is pressed down, `ms` after a sprite starts to leave: a dip, a spring back past rest, and still. */
export function dip(ms: number): number {
  if (ms < 0 || ms > 520) return 0;
  if (ms < 120) return outCubic(ms / 120);
  if (ms < 320) return 1 - 1.35 * inOutCubic((ms - 120) / 200);
  return -0.35 * (1 - inOutCubic((ms - 320) / 200));
}

/** How far the hatch is open (0 to 1): it opens as the body springs back, waits for the sprite, and shuts. */
export function hatch(ms: number): number {
  if (ms < 70 || ms > 900) return 0;
  if (ms < 250) return outCubic((ms - 70) / 180);
  if (ms < 640) return 1;
  return 1 - inOutCubic((ms - 640) / 260);
}

/** A sprite starts up the hatch this long after the body starts to dip. */
const SPRITE_DELAY_MS = 110;
const SPRITE_MS = 1000;
/** The gap between two sprites. */
const BETWEEN_MS = 700;
/** When, after a finished drawing arrives, its sprite is at the top of its jump: the map takes it from there. */
export const LAUNCH_HANG_MS = SPRITE_DELAY_MS + 360;

interface Flying {
  id: number;
  url: string;
}

export function EngineAnimation({ label, pops = [], progress = 0, depth = false }: { label?: string; pops?: EnginePop[]; progress?: number; depth?: boolean }) {
  const moving = useRef<SVGGElement>(null);
  const gearBig = useRef<SVGPathElement>(null);
  const gearSmall = useRef<SVGPathElement>(null);
  const lid = useRef<SVGRectElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const solid = useRef<Solid | null>(null);
  const [mouth, setMouth] = useState(MOUTH);

  /** The build so far (0 to 1); a push each time something is made; when the last sprite started to leave. */
  const target = useRef(progress);
  target.current = clamp01(progress);
  const kick = useRef(0);
  const popAt = useRef(-1e9);
  const [flying, setFlying] = useState<Flying[]>([]);

  // The solid (a 3D game): Three.js comes only when it is needed.
  useEffect(() => {
    if (!depth || !canvas.current) return;
    let gone = false;
    const el = canvas.current;
    void import('./engineSolid').then(({ mountSolid }) => {
      if (gone) return;
      const css = getComputedStyle(el);
      solid.current = mountSolid(el, { body: css.getPropertyValue('--surface-raised').trim() || '#fdfcf9', ink: css.getPropertyValue('--ink-1').trim() || '#2a241e' });
      setMouth(solid.current.mouth);
    });
    return () => {
      gone = true;
      solid.current?.dispose();
      solid.current = null;
    };
  }, [depth]);

  // The clock: the shaft's angle, and what a sprite leaving does to the body and the hatch.
  useEffect(() => {
    const still = reduceMotion();
    let frame = 0;
    let last = performance.now();
    let angle = 0;
    let speed = 0.2;
    const draw = (now: number) => {
      const since = now - popAt.current;
      const press = still ? 0 : dip(since);
      const open = still ? 0 : hatch(since);
      if (solid.current) return solid.current.draw(angle, press, open);
      gearBig.current?.setAttribute('transform', `translate(${G1.x} ${G1.y}) rotate(${f((angle * 360) / TAU)})`);
      gearSmall.current?.setAttribute('transform', `translate(${f(G2.x)} ${f(G2.y)}) rotate(${f((meshed(angle) * 360) / TAU)})`);
      // The body is pressed from its base (y = 154), and keeps its volume.
      moving.current?.setAttribute('transform', `translate(100 154) scale(${f(1 + 0.035 * press)} ${f(1 - 0.06 * press)}) translate(-100 -154)`);
      lid.current?.setAttribute('transform', `rotate(${f(-68 * open)} 116.5 38.5)`);
    };
    const tick = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      // The further the build, the faster it turns; something made pushes it for a moment.
      kick.current *= Math.exp(-dt / 0.6);
      const want = 0.16 + 0.2 * target.current + kick.current;
      speed += (want - speed) * (1 - Math.exp(-dt / 0.35));
      angle += TAU * speed * dt;
      draw(now);
      frame = requestAnimationFrame(tick);
    };
    if (still) {
      draw(performance.now());
      const timer = window.setTimeout(() => draw(performance.now()), 600);
      return () => window.clearTimeout(timer);
    }
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, []);

  // Finished drawings leave one at a time. What was drawn before the machine came on isn't its work.
  const seen = useRef<Set<string> | null>(null);
  const queue = useRef<EnginePop[]>([]);
  const busy = useRef(false);
  const ids = useRef(0);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  const launch = () => {
    const next = queue.current.shift();
    if (!next || !alive.current) {
      busy.current = false;
      return;
    }
    busy.current = true;
    kick.current = 0.45;
    popAt.current = performance.now();
    const id = ++ids.current;
    setFlying((all) => [...all, { id, url: next.url }]);
    window.setTimeout(() => alive.current && setFlying((all) => all.filter((x) => x.id !== id)), SPRITE_DELAY_MS + SPRITE_MS + 60);
    window.setTimeout(launch, BETWEEN_MS);
  };
  useEffect(() => {
    if (!seen.current) {
      seen.current = new Set(pops.map((p) => p.key));
      return;
    }
    const fresh = pops.filter((p) => !seen.current!.has(p.key));
    if (!fresh.length) return;
    for (const p of fresh) seen.current.add(p.key);
    queue.current.push(...fresh);
    if (!busy.current) launch();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pops]);

  return (
    <div className={`engine ${depth ? 'engine--solid' : ''}`} role="img" aria-label={label ?? 'The game engine is building your change'}>
      {depth ? (
        <canvas ref={canvas} className="engine-art" width={ENGINE_W * 2} height={ENGINE_H * 2} aria-hidden="true" />
      ) : (
        <svg className="engine-art" viewBox={`0 0 ${ENGINE_W} ${ENGINE_H}`} width={ENGINE_W} height={ENGINE_H} aria-hidden="true">
          <g ref={moving}>
            {/* Two feet, and the chimney sprites leave by, with its lid (hinged at the left) */}
            <rect className="engine-line engine-fill" x="48" y="140" width="22" height="14" rx="3" />
            <rect className="engine-line engine-fill" x="130" y="140" width="22" height="14" rx="3" />
            <path className="engine-line engine-fill" d="M118 60 V42 H146 V60" />
            <rect ref={lid} className="engine-line engine-fill" x="113" y="35" width="38" height="7" rx="3.5" />
            {/* The body */}
            <rect className="engine-line engine-fill" x="30" y="58" width="140" height="88" rx="16" />
            {/* The works: two gears, meshed */}
            <path ref={gearBig} className="engine-gear" d={gearPath(BIG.r, BIG.n)} transform={`translate(${G1.x} ${G1.y})`} />
            <path ref={gearSmall} className="engine-gear" d={gearPath(SMALL.r, SMALL.n)} transform={`translate(${f(G2.x)} ${f(G2.y)}) rotate(${f((meshed(0) * 360) / TAU)})`} />
          </g>
        </svg>
      )}
      {/* A finished sprite, out of the hatch (clipped at its rim, so it comes from inside) */}
      <div className="engine-chute" style={{ left: mouth.x - 34, top: mouth.y - 110 }} aria-hidden="true">
        {flying.map((s) => (
          <img key={s.id} className="engine-sprite" src={s.url} alt="" draggable={false} style={{ animationDelay: `${SPRITE_DELAY_MS}ms` }} />
        ))}
      </div>
      {/* The top of a sprite's jump: the map takes it from here. */}
      <span className="engine-mouth" style={{ left: mouth.x, top: mouth.y - 70 }} aria-hidden="true" />
    </div>
  );
}
