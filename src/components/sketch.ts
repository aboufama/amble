/** Hand-drawn marks for the map: arrows that wobble like a pen line, and a ring around the picked drawing. */

/** A number from a name, for the wobble of its hand-drawn lines (the same every time). */
export function hashSeed(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return h >>> 0;
}

/** Small pseudo-random numbers from a seed (-1..1). */
function wobble(seed: number): () => number {
  let x = seed || 1;
  return () => {
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    return ((x >>> 0) % 2001) / 1000 - 1;
  };
}

/**
 * A hand-drawn arrow from a to b: a gentle curve that wobbles a little, an open arrowhead of two
 * strokes, and a second, slightly different stroke over it (as a pen would). Also where its words go.
 */
export function sketchArrow(a: { x: number; y: number }, b: { x: number; y: number }, seed: number, bend: number): { d: string; d2: string; label: { x: number; y: number }; spots: Array<{ x: number; y: number }> } {
  const rnd = wobble(seed);
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = Math.hypot(dx, dy) || 1;
  const nx = -dy / len;
  const ny = dx / len;
  const side = rnd() > 0 ? 1 : -1;
  const c = { x: (a.x + b.x) / 2 + nx * len * bend * side, y: (a.y + b.y) / 2 + ny * len * bend * side };
  const at = (t: number) => ({ x: (1 - t) * (1 - t) * a.x + 2 * (1 - t) * t * c.x + t * t * b.x, y: (1 - t) * (1 - t) * a.y + 2 * (1 - t) * t * c.y + t * t * b.y });
  const stroke = (jitter: number) => {
    const steps = Math.max(6, Math.round(len / 18));
    const pts: string[] = [];
    for (let i = 0; i <= steps; i++) {
      const p = at(i / steps);
      const j = i === 0 || i === steps ? 0 : rnd() * jitter;
      pts.push(`${(p.x + nx * j).toFixed(1)},${(p.y + ny * j).toFixed(1)}`);
    }
    // The arrowhead: two short strokes back from the tip, not quite even.
    const end = at(1);
    const before = at(0.94);
    const ang = Math.atan2(end.y - before.y, end.x - before.x);
    const head = (turn: number, l: number) => `${(end.x - Math.cos(ang + turn) * l).toFixed(1)},${(end.y - Math.sin(ang + turn) * l).toFixed(1)}`;
    return `M${pts.join(' L')} M${head(0.5 + rnd() * 0.08, 12 + rnd() * 2)} L${end.x.toFixed(1)},${end.y.toFixed(1)} L${head(-0.5 + rnd() * 0.08, 11 + rnd() * 2)}`;
  };
  // Where its words can go: beside the middle first, then further along, then on the other side.
  const spots: Array<{ x: number; y: number }> = [];
  for (const off of [16, 30])
    for (const t of [0.5, 0.38, 0.62, 0.28, 0.72])
      for (const sd of [side, -side]) {
        const p = at(t);
        spots.push({ x: p.x + nx * off * sd, y: p.y + ny * off * sd });
      }
  return { d: stroke(1.1), d2: stroke(1.5), label: spots[0], spots };
}

/** A hand-drawn ring around the picked drawing: an ellipse drawn once round and a little past where it began. */
export function sketchRing(c: { x: number; y: number }, rx: number, ry: number, seed: number): string {
  const rnd = wobble(seed);
  const start = rnd() * Math.PI;
  const pts: string[] = [];
  const n = 28;
  for (let i = 0; i <= n + 3; i++) {
    const t = start + (i / n) * Math.PI * 2;
    const k = 1 + rnd() * 0.021 + (i / n) * 0.034;
    pts.push(`${(c.x + Math.cos(t) * rx * k).toFixed(1)},${(c.y + Math.sin(t) * ry * k).toFixed(1)}`);
  }
  return `M${pts.join(' L')}`;
}
