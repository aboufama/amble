import type * as Phaser from 'phaser';
import type { RunCostume, RunImageCostume } from '../player/protocol';

/** A costume (or backdrop) as a texture, with its size and rotation center in stage pixels. */
export interface Costume {
  name: string;
  /** Key in Phaser's texture manager. */
  key: string;
  /** Size in stage pixels. */
  width: number;
  height: number;
  /** The rotation center as a fraction of the size, from the top left (Phaser's origin). */
  originX: number;
  originY: number;
  /** Texture pixels per stage pixel (vector costumes are drawn at extra resolution so they stay sharp). */
  density: number;
  /**
   * Where the drawing actually is: a small map of its visible pixels, and the box around them (as
   * fractions of the costume, from its top left). Touching and physics use these, so things meet where
   * they're drawn, not at the edge of the picture's empty margin. Missing when it couldn't be read.
   */
  mask?: AlphaMask;
}

/** A costume's visible pixels at low resolution (1 = drawn), and their box as fractions of the costume. */
export interface AlphaMask {
  w: number;
  h: number;
  bits: Uint8Array;
  left: number;
  top: number;
  right: number;
  bottom: number;
  /** The average colour of what's drawn (0xrrggbb). */
  color: number;
  /** Its main colours (most used first, up to 3), for effects in the drawing's own colours. */
  palette: number[];
}

// Each column needs only its extreme opaque cells. Keep this lazy and
// shared by every copy of a costume, including rotating projectiles.
const extremes = new WeakMap<AlphaMask, number[]>();
export function supportContour(mask: AlphaMask): number[] {
  let result = extremes.get(mask);
  if (result) return result;
  result = [];
  const { bits, w, h } = mask;
  for (let x = 0; x < w; x++) {
    let top = 0, end = h;
    while (top < h && !bits[top * w + x]) top++;
    if (top === h) continue;
    while (!bits[(end - 1) * w + x]) end--;
    result.push(x / w, (x + 1) / w, top / h, end / h);
  }
  extremes.set(mask, result);
  return result;
}

/** The longest side of a mask, in cells: fine enough to tell a round shape from its corners. */
const MASK_CELLS = 64;

/** Reads where a picture is drawn (alpha above a faint threshold), at up to MASK_CELLS cells across. */
export function alphaMask(source: CanvasImageSource, width: number, height: number): AlphaMask | undefined {
  try {
    const k = Math.min(1, MASK_CELLS / Math.max(width, height));
    const w = Math.max(1, Math.round(width * k));
    const h = Math.max(1, Math.round(height * k));
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return undefined;
    ctx.drawImage(source, 0, 0, w, h);
    const data = ctx.getImageData(0, 0, w, h).data;
    return maskFromAlpha(data, w, h);
  } catch {
    return undefined;
  }
}

/** The mask of RGBA pixels (alpha above 40 of 255 counts as drawn). */
export function maskFromAlpha(rgba: ArrayLike<number>, w: number, h: number): AlphaMask {
  const bits = new Uint8Array(w * h);
  let minX = w;
  let minY = h;
  let maxX = -1;
  let maxY = -1;
  let r = 0;
  let g = 0;
  let b = 0;
  let n = 0;
  // Colours by how much of the drawing they cover (in buckets, so shading counts as one colour).
  const buckets = new Map<number, { n: number; r: number; g: number; b: number }>();
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const at = (y * w + x) * 4;
      if (rgba[at + 3] <= 40) continue;
      bits[y * w + x] = 1;
      r += rgba[at];
      g += rgba[at + 1];
      b += rgba[at + 2];
      n++;
      const key = ((rgba[at] >> 5) << 6) | ((rgba[at + 1] >> 5) << 3) | (rgba[at + 2] >> 5);
      const bucket = buckets.get(key) ?? { n: 0, r: 0, g: 0, b: 0 };
      bucket.n++;
      bucket.r += rgba[at];
      bucket.g += rgba[at + 1];
      bucket.b += rgba[at + 2];
      buckets.set(key, bucket);
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
  // Nothing drawn: the whole picture counts (so it can still be touched).
  if (maxX < 0) return { w, h, bits: bits.fill(1), left: 0, top: 0, right: 0, bottom: 0, color: 0xffffff, palette: [0xffffff] };
  const rgb = (x: number, y2: number, z: number) => (Math.round(x) << 16) | (Math.round(y2) << 8) | Math.round(z);
  const color = rgb(r / n, g / n, b / n);
  const palette = [...buckets.values()]
    .sort((p, q) => q.n - p.n)
    .slice(0, 3)
    .map((p) => rgb(p.r / p.n, p.g / p.n, p.b / p.n));
  return { w, h, bits, left: minX / w, top: minY / h, right: (w - 1 - maxX) / w, bottom: (h - 1 - maxY) / h, color, palette };
}

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Could not load image'));
    img.src = url;
  });
}

let nextKey = 0;

async function loadCostume(c: RunImageCostume, textures: Phaser.Textures.TextureManager, prefix: string): Promise<Costume> {
  const img = await loadImage(c.url);
  const res = c.resolution || 1;
  const width = Math.max(1, (c.width || img.naturalWidth || 100) / res);
  const height = Math.max(1, (c.height || img.naturalHeight || 100) / res);
  const cx = (c.centerX ?? (c.width || width * res) / 2) / res;
  const cy = (c.centerY ?? (c.height || height * res) / 2) / res;
  const key = `${prefix}${nextKey++}`;
  let density: number;
  let mask: AlphaMask | undefined;
  if (c.isVector) {
    // Drawn at up to 3x (at most 2048 pixels across), so it stays sharp when the stage is big or zoomed in.
    density = Math.max(1, Math.min(3, 2048 / Math.max(width, height)));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(width * density));
    canvas.height = Math.max(1, Math.round(height * density));
    canvas.getContext('2d')?.drawImage(img, 0, 0, canvas.width, canvas.height);
    textures.addCanvas(key, canvas);
    mask = alphaMask(canvas, canvas.width, canvas.height);
  } else {
    density = (img.naturalWidth || width) / width;
    textures.addImage(key, img);
    mask = alphaMask(img, img.naturalWidth || width, img.naturalHeight || height);
  }
  return { name: c.name, key, width, height, originX: width ? cx / width : 0.5, originY: height ? cy / height : 0.5, density, ...(mask ? { mask } : {}) };
}

/** Loads every costume of one sprite (or the stage's backdrops). Broken costumes are skipped with a warning. */
export async function loadCostumes(costumes: RunCostume[], textures: Phaser.Textures.TextureManager, prefix: string): Promise<Costume[]> {
  const loaded = await Promise.all(
    costumes.map(async (c) => {
      if (c.kind !== 'image') return null;
      try {
        return await loadCostume(c, textures, prefix);
      } catch (err) {
        console.warn(`Could not load costume "${c.name}": ${(err as Error).message}`);
        return null;
      }
    }),
  );
  return loaded.filter((c): c is Costume => c !== null);
}

/** A color name or "#rgb" / "#rrggbb" as a number (0xrrggbb). */
export function parseColor(color: string | number | undefined | null, fallback = 0xffffff): number {
  if (typeof color === 'number' && Number.isFinite(color)) return color;
  const s = String(color ?? '').trim();
  if (!s) return fallback;
  const hex = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(s);
  if (hex) {
    const h = hex[1].length === 3 ? [...hex[1]].map((c) => c + c).join('') : hex[1];
    return parseInt(h, 16);
  }
  try {
    const ctx = document.createElement('canvas').getContext('2d');
    if (ctx) {
      ctx.fillStyle = '#010203';
      ctx.fillStyle = s;
      const parsed = String(ctx.fillStyle);
      if (parsed !== '#010203' || /^(#010203|rgb\(1, 2, 3\))$/i.test(s)) return parseColor(parsed, fallback);
    }
  } catch {
    /* not a color */
  }
  return fallback;
}
