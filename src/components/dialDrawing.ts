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
}

/** The drawings, each on a 100 × 100 sheet. The first stroke is the outline the marker tint fills. */
const SHAPES = {
  star: [{ how: 'line', closed: true, pts: Array.from({ length: 10 }, (_, i): P => [50 + Math.sin((i * Math.PI) / 5) * (i % 2 ? 19 : 44), 53 - Math.cos((i * Math.PI) / 5) * (i % 2 ? 19 : 44)]) }],
  heart: [{ how: 'curve', closed: true, pts: [[50, 86], [22, 60], [13, 38], [25, 22], [40, 23], [50, 37], [60, 23], [75, 22], [87, 38], [78, 60]] }],
  bolt: [{ how: 'line', closed: true, pts: [[60, 6], [24, 54], [46, 54], [38, 94], [78, 42], [55, 42]] }],
  plus: [{ how: 'line', closed: true, pts: [[38, 14], [62, 14], [62, 38], [86, 38], [86, 62], [62, 62], [62, 86], [38, 86], [38, 62], [14, 62], [14, 38], [38, 38]] }],
  spark: [{ how: 'line', closed: true, pts: [[50, 8], [58, 42], [92, 50], [58, 58], [50, 92], [42, 58], [8, 50], [42, 42]] }],
  coin: [
    { how: 'curve', pts: ring(50, 50, 34) },
    { how: 'curve', pts: ring(50, 50, 22, 22, 0.6, Math.PI * 1.25) },
  ],
  swirl: [{ how: 'curve', pts: Array.from({ length: 22 }, (_, i): P => [50 + Math.cos(i * 0.72) * (4 + i * 1.75), 50 + Math.sin(i * 0.72) * (4 + i * 1.75)]) }],
  wave: [{ how: 'curve', pts: [[6, 52], [20, 34], [35, 62], [50, 36], [65, 62], [80, 38], [94, 54]] }],
} satisfies Record<string, Stroke[]>;

export type Shape = keyof typeof SHAPES;

export function drawing(shape: Shape, seed: number) {
  const parts: Stroke[] = SHAPES[shape];
  const r = random(seed * 31 + 5);
  const line = parts.map((s) => {
    const pts = shaky(s.pts, r, 1.1);
    return { d: s.how === 'curve' ? sweep(pts, Boolean(s.closed)) : strokes(pts, Boolean(s.closed), r) };
  });
  const first = parts[0];
  const tint = random(seed * 53 + 11);
  const loose = shaky(first.pts, tint, 2.4);
  return { line, fill: first.how === 'curve' ? sweep(loose, true) : strokes(loose, true, tint) };
}
