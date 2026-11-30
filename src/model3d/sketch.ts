/**
 * A flat drawing of a 3D model, for everything in the editor that shows pictures (the map, the
 * character sheet, the engine machine, versions): the model seen from the front, a little from its
 * side and from above, each part projected (balls and domes as ellipses, boxes, cylinders and cones
 * as their outlines, a lathe by its silhouette, a tube as a tapered stroke, a fin by its cut-out),
 * painted back to front, each in its own colour with a lighter top, a darker bottom and a soft
 * outline, like a toy. The model is fitted to the box with its feet at the bottom.
 */
import { expandModel, recipeLines, type SolidPart } from './parse';
import type { ModelColor, ModelRecipe, Vec3 } from './types';

export interface SketchOptions {
  width: number;
  height: number;
  /** Space around the model, in px (about 4% of the box by default). */
  pad?: number;
  /** Degrees the view is turned toward the model's side (default 30) and looks down (default 18). */
  yaw?: number;
  pitch?: number;
  /** A soft shadow on the ground under the model (default true). */
  shadow?: boolean;
}

type P2 = [number, number];
type M3 = [number, number, number, number, number, number, number, number, number];

const DEG = Math.PI / 180;

/** Three.js's Euler order "XYZ": the matrix Rx · Ry · Rz. */
function rotation(r: Vec3 | undefined): M3 {
  if (!r) return [1, 0, 0, 0, 1, 0, 0, 0, 1];
  const [a, b, c] = r.map((v) => v * DEG);
  const [ca, sa, cb, sb, cc, sc] = [Math.cos(a), Math.sin(a), Math.cos(b), Math.sin(b), Math.cos(c), Math.sin(c)];
  return [cb * cc, -cb * sc, sb, ca * sc + sa * sb * cc, ca * cc - sa * sb * sc, -sa * cb, sa * sc - ca * sb * cc, sa * cc + ca * sb * sc, ca * cb];
}
const apply = (m: M3, v: Vec3): Vec3 => [m[0] * v[0] + m[1] * v[1] + m[2] * v[2], m[3] * v[0] + m[4] * v[1] + m[5] * v[2], m[6] * v[0] + m[7] * v[1] + m[8] * v[2]];
const add = (a: Vec3, b: Vec3): Vec3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

/** The view: right and down on the page, and toward the eye. */
interface View {
  right: Vec3;
  down: Vec3;
  toward: Vec3;
}
function viewOf(yaw: number, pitch: number): View {
  const [y, p] = [yaw * DEG, pitch * DEG];
  const toward: Vec3 = [Math.sin(y) * Math.cos(p), Math.sin(p), Math.cos(y) * Math.cos(p)];
  const right: Vec3 = [Math.cos(y), 0, -Math.sin(y)];
  // up = toward × right; the page's y runs down.
  const up: Vec3 = [toward[1] * right[2] - toward[2] * right[1], toward[2] * right[0] - toward[0] * right[2], toward[0] * right[1] - toward[1] * right[0]];
  return { right, down: [-up[0], -up[1], -up[2]], toward };
}
const project = (v: View, p: Vec3): P2 => [dot(p, v.right), dot(p, v.down)];

/** Convex hull (monotone chain). */
function hull(points: P2[]): P2[] {
  const pts = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  if (pts.length < 3) return pts;
  const cross = (o: P2, a: P2, b: P2) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lower: P2[] = [];
  for (const p of pts) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], p) <= 1e-12) lower.pop();
    lower.push(p);
  }
  const upper: P2[] = [];
  for (let i = pts.length - 1; i >= 0; i--) {
    const p = pts[i];
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], p) <= 1e-12) upper.pop();
    upper.push(p);
  }
  return lower.slice(0, -1).concat(upper.slice(0, -1));
}
const area = (poly: P2[]) => poly.reduce((s, p, i) => s + p[0] * poly[(i + 1) % poly.length][1] - poly[(i + 1) % poly.length][0] * p[1], 0) / 2;
/** Every outline wound the same way, so overlapping ones fill as one shape. */
const wound = (poly: P2[]) => (area(poly) < 0 ? [...poly].reverse() : poly);

const ring = (rx: number, y: number, rz: number, n = 20): Vec3[] => Array.from({ length: n }, (_, i) => [rx * Math.cos((i / n) * 2 * Math.PI), y, rz * Math.sin((i / n) * 2 * Math.PI)] as Vec3);
/** Directions to round a box's corners with. */
const ROUND_DIRS: Vec3[] = [];
for (const x of [-1, 0, 1]) for (const y of [-1, 0, 1]) for (const z of [-1, 0, 1]) if (x || y || z) ROUND_DIRS.push([x, y, z].map((v) => v / Math.hypot(x, y, z)) as Vec3);

/** A part as drawn: an ellipse, or outlines that fill as one shape. */
type Piece =
  | { kind: 'ellipse'; c: P2; rx: number; ry: number; angle: number }
  | { kind: 'shape'; polys: P2[][] };

interface Drawn {
  part: SolidPart;
  piece: Piece;
  depth: number;
}

/** A solid ellipsoid with radii (a, b, c) in its own axes, turned by `m`, seen in the view: an ellipse. */
function ellipseOf(v: View, centre: Vec3, m: M3, radii: Vec3): Piece {
  const col = (i: number): Vec3 => [m[i] * radii[i], m[3 + i] * radii[i], m[6 + i] * radii[i]];
  const cols = [col(0), col(1), col(2)];
  const r = cols.map((c) => dot(c, v.right));
  const d = cols.map((c) => dot(c, v.down));
  const a = r[0] ** 2 + r[1] ** 2 + r[2] ** 2;
  const b = r[0] * d[0] + r[1] * d[1] + r[2] * d[2];
  const c = d[0] ** 2 + d[1] ** 2 + d[2] ** 2;
  const mid = (a + c) / 2;
  const spread = Math.sqrt(((a - c) / 2) ** 2 + b ** 2);
  return { kind: 'ellipse', c: project(v, centre), rx: Math.sqrt(mid + spread), ry: Math.sqrt(Math.max(0, mid - spread)), angle: (0.5 * Math.atan2(2 * b, a - c)) / DEG };
}

/** Catmull-Rom through the points, `per` samples a span. */
function smooth(points: Vec3[], per = 5): Vec3[] {
  if (points.length < 3) {
    const [a, b] = points;
    return b ? Array.from({ length: per + 1 }, (_, i) => a.map((v, k) => v + ((b[k] - v) * i) / per) as Vec3) : [a];
  }
  const out: Vec3[] = [];
  for (let i = 0; i < points.length - 1; i++) {
    const p0 = points[Math.max(0, i - 1)];
    const [p1, p2] = [points[i], points[i + 1]];
    const p3 = points[Math.min(points.length - 1, i + 2)];
    for (let s = 0; s < per; s++) {
      const t = s / per;
      const [t2, t3] = [t * t, t * t * t];
      out.push([0, 1, 2].map((k) => 0.5 * (2 * p1[k] + (-p0[k] + p2[k]) * t + (2 * p0[k] - 5 * p1[k] + 4 * p2[k] - p3[k]) * t2 + (-p0[k] + 3 * p1[k] - 3 * p2[k] + p3[k]) * t3)) as Vec3);
    }
  }
  out.push(points[points.length - 1]);
  return out;
}

/** The points along a tube's centre line (model space) and its radius at each. */
export function tubeSamples(part: Pick<SolidPart, 'at' | 'path' | 'radius' | 'rot'>): Array<{ p: Vec3; r: number }> {
  const m = rotation(part.rot);
  const pts: Vec3[] = [[0, 0, 0]];
  for (const step of part.path ?? []) pts.push(add(pts[pts.length - 1], step));
  const line = smooth(pts).map((p) => add(part.at, apply(m, p)));
  const lengths = [0];
  for (let i = 1; i < line.length; i++) lengths.push(lengths[i - 1] + Math.hypot(...line[i].map((v, k) => v - line[i - 1][k])));
  const total = lengths[lengths.length - 1] || 1;
  const [a, b] = part.radius ?? [0.05, 0.05];
  return line.map((p, i) => ({ p, r: a + (b - a) * (lengths[i] / total) }));
}

/** A tube's outline on the page (its sides, offset by its radius, and round ends), or null if the sides would cross. */
function tubeOutline(cs: P2[], rs: number[]): P2[] | null {
  const n = cs.length;
  if (n < 2) return null;
  const left: P2[] = [];
  const right: P2[] = [];
  const normals: P2[] = [];
  for (let i = 0; i < n; i++) {
    const [a, b] = [cs[Math.max(0, i - 1)], cs[Math.min(n - 1, i + 1)]];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (len < rs[i] * 0.3) return null;
    const nrm: P2 = [-(b[1] - a[1]) / len, (b[0] - a[0]) / len];
    normals.push(nrm);
    left.push([cs[i][0] + rs[i] * nrm[0], cs[i][1] + rs[i] * nrm[1]]);
    right.push([cs[i][0] - rs[i] * nrm[0], cs[i][1] - rs[i] * nrm[1]]);
  }
  const cap = (c: P2, r: number, nrm: P2, sign: number): P2[] => {
    const t: P2 = [nrm[1] * sign, -nrm[0] * sign];
    const k = sign > 0 ? 1 : -1;
    return [1, 2, 3, 4, 5].map((j) => {
      const phi = (j / 6) * Math.PI;
      return [c[0] + r * (Math.cos(phi) * nrm[0] * k + Math.sin(phi) * t[0]), c[1] + r * (Math.cos(phi) * nrm[1] * k + Math.sin(phi) * t[1])] as P2;
    });
  };
  const poly = [...left, ...cap(cs[n - 1], rs[n - 1], normals[n - 1], 1), ...right.reverse(), ...cap(cs[0], rs[0], normals[0], -1)];
  // Sides that cross each other can't be filled as one outline.
  const cross = (o: P2, a: P2, b: P2) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const m = poly.length;
  for (let i = 0; i < m; i++) {
    const [p1, p2] = [poly[i], poly[(i + 1) % m]];
    for (let j = i + 2; j < m; j++) {
      if (i === 0 && j === m - 1) continue;
      const [q1, q2] = [poly[j], poly[(j + 1) % m]];
      if (cross(p1, p2, q1) * cross(p1, p2, q2) < 0 && cross(q1, q2, p1) * cross(q1, q2, p2) < 0) return null;
    }
  }
  return poly;
}

function pieceOf(v: View, part: SolidPart): { piece: Piece; depth: number } {
  const m = rotation(part.rot);
  const at = part.at;
  const world = (local: Vec3) => add(at, apply(m, local));
  const shape = (polys: P2[][]): Piece => ({ kind: 'shape', polys: polys.filter((p) => p.length >= 3).map(wound) });
  const [w, h, d] = part.size ?? [0.1, 0.1, 0.1];
  const depthOf = (p: Vec3) => dot(p, v.toward);
  switch (part.shape) {
    case 'ball':
      return { piece: ellipseOf(v, at, m, [w / 2, h / 2, d / 2]), depth: depthOf(at) };
    case 'box': {
      const r = Math.min(part.round ?? 0, 0.5) * Math.min(w, h, d);
      const pts: P2[] = [];
      for (const x of [-1, 1]) for (const y of [-1, 1]) for (const z of [-1, 1]) {
        const corner: Vec3 = [x * (w / 2 - r), y * (h / 2 - r), z * (d / 2 - r)];
        if (r <= 0) pts.push(project(v, world(corner)));
        else for (const dir of ROUND_DIRS) pts.push(project(v, world(add(corner, [dir[0] * r, dir[1] * r, dir[2] * r]))));
      }
      return { piece: shape([hull(pts)]), depth: depthOf(at) };
    }
    case 'cyl':
    case 'cone':
    case 'cap': {
      let pts: Vec3[];
      if (part.shape === 'cyl') pts = [...ring(w / 2, -h / 2, d / 2), ...ring(w / 2, h / 2, d / 2)];
      else if (part.shape === 'cone') pts = [...ring(w / 2, -h / 2, d / 2), [0, h / 2, 0]];
      else pts = [0, 20, 40, 60, 80].flatMap((lat) => ring((w / 2) * Math.cos(lat * DEG), -h / 2 + h * Math.sin(lat * DEG), (d / 2) * Math.cos(lat * DEG))).concat([[0, h / 2, 0]]);
      return { piece: shape([hull(pts.map((p) => project(v, world(p))))]), depth: depthOf(at) };
    }
    case 'lathe': {
      const prof = part.profile ?? [];
      const polys: P2[][] = [];
      for (let i = 0; i + 1 < prof.length; i++) {
        const pts = [...ring(prof[i][0], prof[i][1], prof[i][0]), ...ring(prof[i + 1][0], prof[i + 1][1], prof[i + 1][0])];
        polys.push(hull(pts.map((p) => project(v, world(p)))));
      }
      const ys = prof.map(([, y]) => y);
      return { piece: shape(polys), depth: depthOf(world([0, (Math.min(...ys) + Math.max(...ys)) / 2, 0])) };
    }
    case 'tube': {
      const samples = tubeSamples(part);
      const centres = samples.map((x) => project(v, x.p));
      const outline = tubeOutline(centres, samples.map((x) => x.r));
      const circle = (c: P2, r: number): P2[] => Array.from({ length: 14 }, (_, i) => [c[0] + r * Math.cos((i / 14) * 2 * Math.PI), c[1] + r * Math.sin((i / 14) * 2 * Math.PI)] as P2);
      // One outline when the tube's sides don't cross; otherwise (a tight curl, a tube pointing at the eye) the discs along it, joined.
      const polys: P2[][] = outline ? [outline] : [];
      for (let i = 0; !outline && i + 1 < samples.length; i++) {
        polys.push(hull([...circle(centres[i], samples[i].r), ...circle(centres[i + 1], samples[i + 1].r)]));
      }
      if (samples.length === 1) polys.push(circle(centres[0], samples[0].r));
      const mid = samples.reduce<Vec3>((s, x) => add(s, x.p), [0, 0, 0]).map((x) => x / samples.length) as Vec3;
      return { piece: shape(polys), depth: depthOf(mid) };
    }
    case 'fin': {
      const outline = part.outline ?? [];
      const t = (part.thick ?? 0.05) / 2;
      const front = outline.map(([u, w2]) => project(v, world([u, w2, t])));
      const back = outline.map(([u, w2]) => project(v, world([u, w2, -t])));
      const sides = outline.map((_, i) => {
        const j = (i + 1) % outline.length;
        return [front[i], front[j], back[j], back[i]];
      });
      const n = outline.length || 1;
      const centre: Vec3 = [outline.reduce((s, p) => s + p[0], 0) / n, outline.reduce((s, p) => s + p[1], 0) / n, 0];
      return { piece: shape([back, ...sides.filter((q) => Math.abs(area(q)) > 1e-9), front]), depth: depthOf(world(centre)) };
    }
  }
}

/** A part standing upright about a vertical axis (not tipped over): where its axis is, how wide it is, and its height range. */
interface Upright {
  x: number;
  z: number;
  rx: number;
  rz: number;
  y: number;
  y0: number;
  y1: number;
  /** Its width at a height, as a fraction of its widest (a lathe narrows and widens). */
  at?(y: number): number;
}
function uprightOf(part: SolidPart): Upright | null {
  if (part.rot && (part.rot[0] || part.rot[2])) return null;
  const [x, y, z] = part.at;
  if (part.shape === 'lathe') {
    const prof = part.profile ?? [];
    const r = Math.max(...prof.map(([pr]) => pr)) || 1e-6;
    const ys = prof.map(([, py]) => py);
    const [y0, y1] = [y + Math.min(...ys), y + Math.max(...ys)];
    const at = (h: number) => {
      for (let i = 0; i + 1 < prof.length; i++) {
        const [[ra, ya], [rb, yb]] = [prof[i], prof[i + 1]];
        if ((h - y - ya) * (h - y - yb) <= 0 && ya !== yb) return (ra + ((rb - ra) * (h - y - ya)) / (yb - ya)) / r;
      }
      return 1;
    };
    return { x, z, rx: r, rz: r, y: (y0 + y1) / 2, y0, y1, at };
  }
  if (!part.size || part.shape === 'tube' || part.shape === 'fin') return null;
  const [w, h, d] = part.size;
  const turned = Math.abs(Math.sin(((part.rot?.[1] ?? 0) * Math.PI) / 180)) > 0.7;
  return { x, z, rx: (turned ? d : w) / 2, rz: (turned ? w : d) / 2, y, y0: y - h / 2, y1: y + h / 2 };
}

/** The outline of a band's top (or its middle, for a ball), in the view: the part of it hidden inside what it wraps. */
function topFace(v: View, part: SolidPart): P2[] {
  const m = rotation(part.rot);
  const world = (local: Vec3) => add(part.at, apply(m, local));
  const [w, h, d] = part.size ?? [0.1, 0.1, 0.1];
  let pts: Vec3[];
  if (part.shape === 'lathe') {
    const prof = part.profile ?? [];
    const [r, y] = [...prof].reverse().find(([pr]) => pr > 0) ?? [0, 0];
    pts = ring(r, y, r, 24);
  } else if (part.shape === 'box') pts = [[w / 2, h / 2, d / 2], [w / 2, h / 2, -d / 2], [-w / 2, h / 2, -d / 2], [-w / 2, h / 2, d / 2]];
  else if (part.shape === 'ball') pts = ring(w / 2, 0, d / 2, 24);
  else if (part.shape === 'cyl') pts = ring(w / 2, h / 2, d / 2, 24);
  else pts = ring(w / 2, -h / 2, d / 2, 24);
  return pts.map((p) => project(v, world(p)));
}

function boundsOf(piece: Piece): [number, number, number, number] {
  if (piece.kind === 'ellipse') {
    const a = piece.angle * DEG;
    const hw = Math.sqrt((piece.rx * Math.cos(a)) ** 2 + (piece.ry * Math.sin(a)) ** 2);
    const hh = Math.sqrt((piece.rx * Math.sin(a)) ** 2 + (piece.ry * Math.cos(a)) ** 2);
    return [piece.c[0] - hw, piece.c[1] - hh, piece.c[0] + hw, piece.c[1] + hh];
  }
  const b: [number, number, number, number] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const poly of piece.polys) for (const [x, y] of poly) {
    b[0] = Math.min(b[0], x);
    b[1] = Math.min(b[1], y);
    b[2] = Math.max(b[2], x);
    b[3] = Math.max(b[3], y);
  }
  return b;
}

/** A model's parts as drawn in a w × h box: each part's piece in page coordinates, back to front, and the ground shadow. */
export function sketchLayout(
  recipe: ModelRecipe,
  opts: SketchOptions,
): { drawn: Drawn[]; shadow: Piece | null; scale: number; stroke: number; wraps: Array<{ over: number; under: Drawn; face: P2[] }> } {
  const view = viewOf(opts.yaw ?? 30, opts.pitch ?? 18);
  const solid = expandModel(recipe);
  const drawn: Drawn[] = solid.parts.map((part) => ({ part, ...pieceOf(view, part) }));
  // The shadow: a flat disc on the ground under the model's footprint.
  let shadow: Piece | null = null;
  if (opts.shadow !== false && drawn.length) {
    let [x0, x1, z0, z1] = [Infinity, -Infinity, Infinity, -Infinity];
    for (const part of solid.parts) {
      const reach = part.size ? Math.max(...part.size) / 2 : 0.05;
      const pts = part.shape === 'tube' ? tubeSamples(part).map((s) => s.p) : [part.at];
      for (const p of pts) {
        x0 = Math.min(x0, p[0] - reach);
        x1 = Math.max(x1, p[0] + reach);
        z0 = Math.min(z0, p[2] - reach);
        z1 = Math.max(z1, p[2] + reach);
      }
    }
    const rx = Math.min(1.2, Math.max(0.15, ((x1 - x0) / 2) * 0.8));
    const rz = Math.min(1.2, Math.max(0.12, ((z1 - z0) / 2) * 0.75));
    shadow = ellipseOf(view, [(x0 + x1) / 2, 0, (z0 + z1) / 2], rotation(undefined), [rx, 0.0001, rz]);
  }
  const { width: W, height: H } = opts;
  const stroke = 2 * Math.min(3, Math.max(0.6, Math.min(W, H) / 90));
  const pad = (opts.pad ?? Math.max(2, Math.min(W, H) * 0.04)) + stroke / 2;
  const all = [...drawn.map((d) => boundsOf(d.piece)), ...(shadow ? [boundsOf(shadow)] : [])];
  if (!all.length) return { drawn: [], shadow: null, scale: 1, stroke, wraps: [] };
  const [x0, y0, x1, y1] = all.reduce((b, c) => [Math.min(b[0], c[0]), Math.min(b[1], c[1]), Math.max(b[2], c[2]), Math.max(b[3], c[3])], [Infinity, Infinity, -Infinity, -Infinity]);
  const s = Math.min((W - 2 * pad) / Math.max(1e-6, x1 - x0), (H - 2 * pad) / Math.max(1e-6, y1 - y0));
  const tx = W / 2 - (s * (x0 + x1)) / 2;
  const ty = H - pad - s * y1;
  const place = (p: P2): P2 => [tx + s * p[0], ty + s * p[1]];
  const fit = (piece: Piece): Piece =>
    piece.kind === 'ellipse' ? { ...piece, c: place(piece.c), rx: piece.rx * s, ry: piece.ry * s } : { kind: 'shape', polys: piece.polys.map((poly) => poly.map(place)) };
  // Back to front; at the same depth, the smaller part goes on top (an eye on a face).
  const size = (d: Drawn) => {
    const b = boundsOf(d.piece);
    return (b[2] - b[0]) * (b[3] - b[1]);
  };
  const order = drawn.map((d) => ({ d, key: d.depth + 0.02 / (1 + 20 * size(d)) }));
  // A band around something upright (a hat band, a belt, a collar) is wider than what it wraps: it goes on top of it.
  // The band's top is inside what it wraps, so that is drawn again over the band, all but the band's side.
  const upright = order.map(({ d }) => uprightOf(d.part));
  const pairs: Array<[Drawn, Drawn]> = [];
  for (let pass = 0; pass < 2; pass++) {
    for (const [i, b] of upright.entries()) {
      for (const [j, a] of upright.entries()) {
        if (!a || !b || i === j) continue;
        const coaxial = Math.abs(b.x - a.x) < 0.25 * Math.min(a.rx, b.rx) && Math.abs(b.z - a.z) < 0.25 * Math.min(a.rz, b.rz);
        const margin = (a.y1 - a.y0) * 0.1;
        const within = b.y > a.y0 + margin && b.y < a.y1 - margin;
        const k = a.at ? a.at(b.y) : 1;
        if (coaxial && within && b.rx > a.rx * k * 1.02 && b.rz > a.rz * k * 1.02) {
          order[i].key = Math.max(order[i].key, order[j].key + 0.001);
          if (pass === 0) pairs.push([order[i].d, order[j].d]);
        }
      }
    }
  }
  order.sort((a, b) => a.key - b.key);
  const placed = new Map(order.map(({ d }) => [d, { ...d, piece: fit(d.piece) }]));
  const wraps = pairs.map(([over, under]) => ({
    over: order.findIndex((o) => o.d === over),
    under: placed.get(under)!,
    face: topFace(view, over.part).map(place),
  }));
  return { drawn: order.map(({ d }) => placed.get(d)!), shadow: shadow && fit(shadow), scale: s, stroke, wraps };
}

const rgb = (hex: string): [number, number, number] => {
  const n = parseInt(hex.slice(1, 7), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};
const mix = (a: string, b: string, t: number) => {
  const [x, y] = [rgb(a), rgb(b)];
  return `#${x.map((v, i) => Math.round(v + (y[i] - v) * t).toString(16).padStart(2, '0')).join('')}`;
};
const r1 = (n: number) => String(Math.round(n * 10) / 10);
const pathOf = (poly: P2[]) => `M${poly.map(([x, y]) => `${r1(x)} ${r1(y)}`).join(' ')}Z`;
/** An ellipse as a path (for a clip). */
const ellipsePath = (e: { c: P2; rx: number; ry: number; angle: number }) =>
  pathOf(Array.from({ length: 32 }, (_, i) => {
    const [t, a] = [(i / 32) * 2 * Math.PI, e.angle * DEG];
    const [x, y] = [e.rx * Math.cos(t), e.ry * Math.sin(t)];
    return [e.c[0] + x * Math.cos(a) - y * Math.sin(a), e.c[1] + x * Math.sin(a) + y * Math.cos(a)] as P2;
  }));
const SHADE = '#2a1d45';

/** A small, stable hash, so a sketch's ids don't clash with another sketch's on the same page. */
function tag(text: string): string {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return `m${(h >>> 0).toString(36).slice(0, 5)}`;
}

/** The SVG drawing of a model, `width` × `height` px, transparent around it. */
export function sketchSvg(recipe: ModelRecipe, opts: { width: number; height: number } & Partial<SketchOptions>): string {
  const { width: W, height: H } = opts;
  const layout = sketchLayout(recipe, opts);
  const id = tag(recipeLines(recipe));
  const colors = new Map<string, ModelColor>(recipe.colors.map((c) => [c.id, c]));
  const used = [...new Set(layout.drawn.map((d) => d.part.color))];
  const index = new Map(used.map((c, i) => [c, i]));
  const defs: string[] = [];
  for (const [i, cid] of used.entries()) {
    const c = colors.get(cid) ?? { id: cid, hex: '#b8b4c8', finish: 'matte' as const };
    const glow = c.finish === 'glow';
    const top = mix(c.hex, '#ffffff', glow ? 0.5 : c.finish === 'shiny' ? 0.38 : 0.3);
    const bottom = glow ? c.hex : mix(c.hex, SHADE, 0.32);
    defs.push(`<linearGradient id="${id}-${i}" x1="0.3" y1="0" x2="0.6" y2="1"><stop offset="0" stop-color="${top}"/><stop offset="0.5" stop-color="${c.hex}"/><stop offset="1" stop-color="${bottom}"/></linearGradient>`);
  }
  const hasGlow = layout.drawn.some((d) => colors.get(d.part.color)?.finish === 'glow');
  if (hasGlow) defs.push(`<filter id="${id}-g" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="${r1(layout.stroke * 1.2)}" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter>`);
  const body: string[] = [];
  if (layout.shadow?.kind === 'ellipse') {
    const s = layout.shadow;
    body.push(`<ellipse cx="${r1(s.c[0])}" cy="${r1(s.c[1])}" rx="${r1(s.rx)}" ry="${r1(Math.max(0.5, s.ry))}" transform="rotate(${r1(s.angle)} ${r1(s.c[0])} ${r1(s.c[1])})" fill="${SHADE}" opacity="0.16"/>`);
  }
  const draw = (d: Drawn, clip = '') => {
    const c = colors.get(d.part.color) ?? { id: d.part.color, hex: '#b8b4c8', finish: 'matte' as const };
    const line = mix(c.hex, SHADE, c.finish === 'glow' ? 0.35 : 0.6);
    const paint = `fill="url(#${id}-${index.get(d.part.color)})" stroke="${line}" stroke-width="${r1(layout.stroke)}" stroke-linejoin="round" paint-order="stroke"${c.finish === 'glow' ? ` filter="url(#${id}-g)"` : ''}${clip ? ` clip-path="url(#${clip})"` : ''}`;
    const p = d.piece;
    if (p.kind === 'ellipse') {
      const [cx, cy] = p.c;
      body.push(`<ellipse cx="${r1(cx)}" cy="${r1(cy)}" rx="${r1(Math.max(0.3, p.rx))}" ry="${r1(Math.max(0.3, p.ry))}"${Math.abs(p.angle) > 0.5 ? ` transform="rotate(${r1(p.angle)} ${r1(cx)} ${r1(cy)})"` : ''} ${paint}/>`);
      // A highlight on the upper left: a sparkle on a shiny ball (an eye), a soft sheen on a big matte one.
      const small = Math.min(p.rx, p.ry);
      const sheen = c.finish === 'shiny' ? 0.85 : small > layout.stroke * 4 ? 0.22 : 0;
      if (sheen && small > 0.8) {
        const a = p.angle * DEG;
        const hw = Math.sqrt((p.rx * Math.cos(a)) ** 2 + (p.ry * Math.sin(a)) ** 2);
        const hh = Math.sqrt((p.rx * Math.sin(a)) ** 2 + (p.ry * Math.cos(a)) ** 2);
        const k = c.finish === 'shiny' ? 0.3 : 0.26;
        body.push(`<ellipse cx="${r1(cx - hw * 0.34)}" cy="${r1(cy - hh * 0.4)}" rx="${r1(Math.max(0.5, small * k))}" ry="${r1(Math.max(0.4, small * k * 0.8))}" fill="#ffffff" opacity="${sheen}"/>`);
      }
    } else {
      const path = p.polys.map(pathOf).join('');
      if (path) body.push(`<path d="${path}" ${paint}/>`);
    }
  };
  for (const [k, d] of layout.drawn.entries()) {
    draw(d);
    for (const [n, wrap] of layout.wraps.entries()) {
      if (wrap.over !== k) continue;
      // Everything but the band's side: the page, less the band's outline, plus its top.
      // (One outline for the band: its pieces overlapping would cut stripes out of an even-odd clip.)
      const band = d.piece.kind === 'ellipse' ? ellipsePath(d.piece) : pathOf(hull(d.piece.polys.flat()));
      defs.push(`<clipPath id="${id}-w${n}"><path clip-rule="evenodd" d="M0 0H${W}V${H}H0Z${band}${pathOf(wrap.face)}"/></clipPath>`);
      draw(wrap.under, `${id}-w${n}`);
    }
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">${defs.length ? `<defs>${defs.join('')}</defs>` : ''}${body.join('')}</svg>`;
}
