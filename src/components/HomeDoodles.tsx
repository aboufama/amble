/**
 * Home's background: a sketchbook page of game things (a rocket, a ghost, a crown, a star…), drawn
 * in one pen with a marker tint printed a little off the line, the way a child's drawing or a
 * two-colour print sits. They move the way hand-drawn animation does: each is drawn three times,
 * a hair apart, and the three take turns (the line "boils"); each drifts a little in its place;
 * and now and then a paper plane crosses the page, leaving its dotted path behind.
 *
 * Everything is made here from a few points per drawing: no pictures to load. It sits behind the
 * page, takes no clicks, means nothing to a screen reader, and holds still for anyone who asked
 * for less motion (the CSS is in homeArt.css: .home-doodles).
 */
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import './homeArt.css';

type P = [number, number];

/** A small seeded random source (mulberry32): the same drawings every time. */
function random(seed: number): () => number {
  let t = seed >>> 0;
  return () => {
    t = (t + 0x6d2b79f5) >>> 0;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r = (r + Math.imul(r ^ (r >>> 7), 61 | r)) ^ r;
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

const f = (n: number) => n.toFixed(1);

/** The hand isn't a ruler: each point lands a little off. */
const shaky = (pts: P[], r: () => number, by: number): P[] => pts.map(([x, y]) => [x + (r() - 0.5) * 2 * by, y + (r() - 0.5) * 2 * by]);

/** A line through the points in one sweep of the hand (a Catmull-Rom curve as Béziers). */
function sweep(pts: P[], closed: boolean): string {
  const n = pts.length;
  const at = (i: number): P => (closed ? pts[(i + n) % n] : pts[Math.max(0, Math.min(n - 1, i))]);
  let d = `M${f(pts[0][0])} ${f(pts[0][1])}`;
  for (let i = 0; i < (closed ? n : n - 1); i++) {
    const [p0, p1, p2, p3] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
    d += `C${f(p1[0] + (p2[0] - p0[0]) / 6)} ${f(p1[1] + (p2[1] - p0[1]) / 6)} ${f(p2[0] - (p3[0] - p1[0]) / 6)} ${f(p2[1] - (p3[1] - p1[1]) / 6)} ${f(p2[0])} ${f(p2[1])}`;
  }
  return closed ? `${d}Z` : d;
}

/** Straight strokes from corner to corner, each with the slight bow of a line drawn freehand. */
function strokes(pts: P[], closed: boolean, r: () => number): string {
  const n = pts.length;
  let d = `M${f(pts[0][0])} ${f(pts[0][1])}`;
  for (let i = 1; i <= (closed ? n : n - 1); i++) {
    const [a, b] = [pts[i - 1], pts[i % n]];
    const bow = (r() - 0.5) * 0.09;
    d += `Q${f((a[0] + b[0]) / 2 - (b[1] - a[1]) * bow)} ${f((a[1] + b[1]) / 2 + (b[0] - a[0]) * bow)} ${f(b[0])} ${f(b[1])}`;
  }
  return closed ? `${d}Z` : d;
}

/** A circle as the hand draws one: round the middle and a little past where it began. */
function ring(cx: number, cy: number, rx: number, ry = rx, from = -1.9, turn = Math.PI * 2 + 0.35, tilt = 0): P[] {
  const steps = 10;
  return Array.from({ length: steps + 1 }, (_, i): P => {
    const a = from + (turn * i) / steps;
    const [x, y] = [Math.cos(a) * rx, Math.sin(a) * ry];
    return [cx + x * Math.cos(tilt) - y * Math.sin(tilt), cy + x * Math.sin(tilt) + y * Math.cos(tilt)];
  });
}

interface Stroke {
  pts: P[];
  /** curve: one sweep through the points. line: straight strokes between corners. */
  how: 'curve' | 'line';
  closed?: boolean;
  /** A solid dot of ink (an eye). */
  dot?: boolean;
}

/** The drawings, each on a 100 × 100 sheet. The first stroke is the outline the marker tint fills. */
const SHAPES = {
  star: [{ how: 'line', closed: true, pts: Array.from({ length: 10 }, (_, i): P => [50 + Math.sin((i * Math.PI) / 5) * (i % 2 ? 19 : 44), 53 - Math.cos((i * Math.PI) / 5) * (i % 2 ? 19 : 44)]) }],
  heart: [{ how: 'curve', closed: true, pts: [[50, 86], [22, 60], [13, 38], [25, 22], [40, 23], [50, 37], [60, 23], [75, 22], [87, 38], [78, 60]] }],
  bolt: [{ how: 'line', closed: true, pts: [[60, 6], [24, 54], [46, 54], [38, 94], [78, 42], [55, 42]] }],
  crown: [{ how: 'line', closed: true, pts: [[17, 78], [12, 34], [34, 54], [50, 24], [66, 54], [88, 34], [83, 78]] }],
  plus: [{ how: 'line', closed: true, pts: [[38, 14], [62, 14], [62, 38], [86, 38], [86, 62], [62, 62], [62, 86], [38, 86], [38, 62], [14, 62], [14, 38], [38, 38]] }],
  spark: [{ how: 'line', closed: true, pts: [[50, 8], [58, 42], [92, 50], [58, 58], [50, 92], [42, 58], [8, 50], [42, 42]] }],
  cloud: [{ how: 'curve', closed: true, pts: [[20, 70], [11, 56], [21, 44], [33, 44], [40, 30], [56, 26], [68, 36], [80, 38], [89, 52], [82, 68], [60, 72], [40, 72]] }],
  ghost: [
    { how: 'curve', closed: true, pts: [[22, 88], [21, 46], [30, 24], [50, 14], [70, 24], [79, 46], [78, 88], [68, 79], [59, 88], [50, 79], [41, 88], [32, 79]] },
    { how: 'curve', dot: true, pts: ring(40, 45, 4.2) },
    { how: 'curve', dot: true, pts: ring(60, 45, 4.2) },
  ],
  planet: [
    { how: 'curve', pts: ring(50, 50, 25) },
    { how: 'curve', pts: ring(50, 50, 46, 13, -0.35, Math.PI + 0.7, -0.32) },
  ],
  coin: [
    { how: 'curve', pts: ring(50, 50, 34) },
    { how: 'curve', pts: ring(50, 50, 22, 22, 0.6, Math.PI * 1.25) },
  ],
  rocket: [
    { how: 'curve', closed: true, pts: [[50, 5], [66, 26], [68, 54], [62, 72], [38, 72], [32, 54], [34, 26]] },
    { how: 'curve', pts: ring(50, 37, 8) },
    { how: 'line', pts: [[33, 52], [19, 75], [37, 70]] },
    { how: 'line', pts: [[67, 52], [81, 75], [63, 70]] },
    { how: 'curve', pts: [[42, 75], [46, 91], [50, 82], [54, 93], [58, 75]] },
  ],
  key: [
    { how: 'line', closed: true, pts: [[23, 15], [77, 15], [86, 24], [86, 77], [77, 86], [23, 86], [14, 77], [14, 24]] },
    { how: 'line', pts: [[33, 51], [67, 51]] },
    { how: 'line', pts: [[54, 38], [67, 51], [54, 64]] },
  ],
  swirl: [{ how: 'curve', pts: Array.from({ length: 22 }, (_, i): P => [50 + Math.cos(i * 0.72) * (4 + i * 1.75), 50 + Math.sin(i * 0.72) * (4 + i * 1.75)]) }],
  wave: [{ how: 'curve', pts: [[6, 52], [20, 34], [35, 62], [50, 36], [65, 62], [80, 38], [94, 54]] }],
} satisfies Record<string, Stroke[]>;

export type Shape = keyof typeof SHAPES;
type Tint = 'a' | 'b' | 'c' | 'd';

/** How many times each drawing is drawn: the frames that take turns. */
const FRAMES = 3;

/** A drawing in its frames (each one the same lines, a hair apart) and its marker tint. Also drawn elsewhere: the dial's burst. */
export function drawing(shape: Shape, seed: number): { frames: Array<Array<{ d: string; dot: boolean }>>; fill: string | null } {
  const parts: Stroke[] = SHAPES[shape];
  const frames = Array.from({ length: FRAMES }, (_, k) => {
    const r = random(seed * 31 + k * 977 + 5);
    return parts.map((s) => {
      const pts = shaky(s.pts, r, s.dot ? 0.4 : 1.1);
      return { d: s.how === 'curve' ? sweep(pts, Boolean(s.closed)) : strokes(pts, Boolean(s.closed), r), dot: Boolean(s.dot) };
    });
  });
  // The tint: the outline once more, looser, as a marker goes over a shape without minding its edge.
  const first = parts[0];
  const r = random(seed * 53 + 11);
  const loose = shaky(first.pts, r, 2.4);
  const fill = first.how === 'curve' ? `${sweep(loose, true)}` : strokes(loose, true, r);
  return { frames, fill };
}

interface Doodle {
  shape: Shape;
  /** Where its middle is: pixels right of the page's middle, and down from the top of the band. */
  x: number;
  y: number;
  size: number;
  turn: number;
  tint: Tint | null;
  /** Which page widths show it: all, or only those with room beside the idea box. */
  room: 'any' | 'mid' | 'wide';
}

/**
 * Where each one sits. The idea box (820 wide at most) and the title above it keep the middle:
 * the drawings keep to the band beside the title and to the margins, a few half off the page's edge.
 */
const PAGE: Doodle[] = [
  // Beside the title, left.
  { shape: 'star', x: -318, y: 77, size: 46, turn: -12, tint: 'a', room: 'any' },
  { shape: 'rocket', x: -490, y: 106, size: 88, turn: 34, tint: 'd', room: 'mid' },
  { shape: 'spark', x: -404, y: 78, size: 22, turn: 8, tint: null, room: 'mid' },
  { shape: 'swirl', x: -228, y: 82, size: 32, turn: 0, tint: null, room: 'mid' },
  // Beside the title, right.
  { shape: 'ghost', x: 290, y: 78, size: 52, turn: 9, tint: 'b', room: 'any' },
  { shape: 'crown', x: 520, y: 39, size: 52, turn: -9, tint: 'a', room: 'mid' },
  { shape: 'spark', x: 222, y: 81, size: 18, turn: -14, tint: null, room: 'mid' },
  { shape: 'heart', x: 595, y: 153, size: 38, turn: 14, tint: 'd', room: 'wide' },
  { shape: 'cloud', x: 658, y: 35, size: 78, turn: -4, tint: null, room: 'wide' },
  // The left margin, down the side of the idea box (below it, only outside the page's own column).
  { shape: 'wave', x: -612, y: 158, size: 60, turn: -8, tint: null, room: 'wide' },
  { shape: 'planet', x: -566, y: 250, size: 92, turn: 0, tint: 'b', room: 'wide' },
  { shape: 'coin', x: -670, y: 51, size: 42, turn: 0, tint: 'a', room: 'wide' },
  { shape: 'key', x: -676, y: 289, size: 52, turn: -10, tint: 'c', room: 'wide' },
  // The right margin.
  { shape: 'bolt', x: 512, y: 253, size: 66, turn: 12, tint: 'a', room: 'wide' },
  { shape: 'plus', x: 666, y: 275, size: 48, turn: 16, tint: 'c', room: 'wide' },
  { shape: 'spark', x: 622, y: 208, size: 20, turn: 0, tint: null, room: 'wide' },
];

/** The path and drawings share the same origin. Leave room for the nose and the full
 * drift of each drawing. The loop belongs beside the composer, below the crown. */
const FLIGHT = 'M-1060 190C-860 145 -765 136 -660 111S-547 34 -452 31C-330 16 -215 48 -100 35S178 21 302 26C381 29 423 69 504 130C580 188 433 223 465 158C492 103 634 104 701 105S890 125 1060 25';
/** The plane itself, nose to the right, on a 44 × 30 sheet. */
const PLANE: Stroke[] = [
  { how: 'line', closed: true, pts: [[2, 3], [42, 15], [2, 27], [11, 15]] },
  { how: 'line', pts: [[11, 15], [42, 15]] },
];

/** A flight of the paper plane: this long from the first frame to the trail's last, and this often. */
const FLIGHT_MS = 11_000;
const FLIGHT_EVERY_MS = 28_000;

/** A computer with little memory (a school laptop): the drawings still drift, but the line doesn't boil and no plane flies. */
const lite = (): boolean => typeof navigator !== 'undefined' && ((navigator as { deviceMemory?: number }).deviceMemory ?? 8) <= 4;

export function HomeDoodles() {
  const maskId = useId();
  const band = useRef<HTMLDivElement>(null);
  const [flying, setFlying] = useState(false);
  const [paused, setPaused] = useState(false);
  const quiet = useMemo(lite, []);

  // Nothing moves while the band is scrolled out of sight (the games below it are being looked at).
  useEffect(() => {
    if (!band.current || typeof IntersectionObserver === 'undefined') return;
    const seen = new IntersectionObserver(([entry]) => setPaused(!entry.isIntersecting));
    seen.observe(band.current);
    return () => seen.disconnect();
  }, []);

  // The plane flies now and then, and between flights nothing of it is animated at all.
  useEffect(() => {
    if (quiet || paused) return;
    let land: number | undefined;
    const fly = () => {
      setFlying(true);
      land = window.setTimeout(() => setFlying(false), FLIGHT_MS);
    };
    const first = window.setTimeout(fly, 1600);
    const again = window.setInterval(fly, FLIGHT_EVERY_MS);
    return () => {
      window.clearTimeout(first);
      window.clearInterval(again);
      window.clearTimeout(land);
      setFlying(false);
    };
  }, [quiet, paused]);

  const drawn = useMemo(() => PAGE.map((d, i) => ({ ...d, ...drawing(d.shape, i + 1) })), []);
  const plane = useMemo(() => {
    const r = random(77);
    return PLANE.map((s) => strokes(shaky(s.pts, r, 0.5), Boolean(s.closed), r));
  }, []);
  return (
    <div ref={band} className={`home-doodles ${flying ? 'flying' : ''} ${quiet ? 'lite' : ''}`} data-paused={paused || undefined} aria-hidden="true">
      {drawn.map((d, i) => (
        <div
          key={i}
          data-shape={d.shape}
          className={`doodle doodle--${d.room}`}
          style={{
            left: `calc(50% + ${d.x - d.size / 2}px)`,
            top: d.y - d.size / 2,
            width: d.size,
            height: d.size,
            ['--turn' as string]: `${d.turn}deg`,
            // Each on its own beat: none drifts or boils in step with its neighbour.
            ['--drift' as string]: `${11 + ((i * 7) % 9)}s`,
            ['--late' as string]: `${-(i * 1.37).toFixed(2)}s`,
            ['--boil-late' as string]: `${-((i * 0.19) % 0.72).toFixed(2)}s`,
            ['--dx' as string]: `${((i * 5) % 9) - 4}px`,
            ['--dy' as string]: `${6 + ((i * 3) % 7)}px`,
            ['--sway' as string]: `${(i % 2 ? 1 : -1) * (2 + (i % 4))}deg`,
            ['--draw-late' as string]: `${120 + i * 70}ms`,
          }}
        >
          <svg viewBox="-8 -8 116 116" width={d.size} height={d.size}>
            {d.tint && d.fill && <path className={`doodle-tint doodle-tint--${d.tint}`} d={d.fill} transform="translate(4.5 3.5)" />}
            {d.frames.map((frame, k) => (
              <g key={k} className={`doodle-frame doodle-frame--${k}`}>
                {frame.map((s, j) => (
                  <path key={j} className={s.dot ? 'doodle-dot' : 'doodle-line'} d={s.d} pathLength={1} />
                ))}
              </g>
            ))}
          </svg>
        </div>
      ))}
      {/* The paper plane: it flies FLIGHT, and its dotted path shows behind it, then fades. */}
      <svg className="doodle-flight" width="1" height="1">
        <defs>
          <mask id={maskId} maskUnits="userSpaceOnUse" x="-1080" y="-40" width="2160" height="300">
            <path className="doodle-flown" d={FLIGHT} pathLength={1} />
          </mask>
        </defs>
        <path className="doodle-trail" d={FLIGHT} mask={`url(#${maskId})`} />
      </svg>
      <div className="doodle-plane" style={{ offsetPath: `path('${FLIGHT}')` }}>
        <svg viewBox="-2 -2 48 34" width="34" height="24">
          {plane.map((d, j) => (
            <path key={j} className="doodle-line" d={d} />
          ))}
        </svg>
      </div>
    </div>
  );
}
