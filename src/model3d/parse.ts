/**
 * Reading and writing the model recipe (design/3d-spec.md): `parseModel` turns the text the artist
 * writes into a `ModelRecipe`, forgivingly (a bad line is skipped, numbers are clamped, a recipe cut
 * off part way keeps its finished lines), and `recipeLines` writes a recipe back as text.
 * `expandModel` resolves the mirrors into plain joints, parts and motions, for drawing.
 */
import {
  MODEL_LIMITS,
  type Channel,
  type Finish,
  type ModelClip,
  type ModelColor,
  type ModelJoint,
  type ModelMotion,
  type ModelPart,
  type ModelRecipe,
  type Shape,
  type Vec3,
} from './types';

const SHAPES: readonly Shape[] = ['ball', 'box', 'cyl', 'cone', 'cap', 'lathe', 'tube', 'fin'];
const CHANNELS: readonly Channel[] = ['rx', 'ry', 'rz', 'x', 'y', 'z', 's'];
const FINISHES: Record<string, Finish> = { matte: 'matte', shiny: 'shiny', glow: 'glow', gloss: 'shiny', glossy: 'shiny', metal: 'shiny', neon: 'glow', emissive: 'glow' };

/** The colour a recipe without any gets. */
export const FALLBACK_COLOR: ModelColor = { id: 'c', hex: '#b8b4c8', finish: 'matte' };

const LIM = MODEL_LIMITS;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const coord = (v: number) => clamp(v, -LIM.coordinate, LIM.coordinate);
const extent = (v: number) => clamp(Math.abs(v), 0.01, LIM.coordinate);
/** An angle in degrees, brought into (-180, 180]. */
const angle = (v: number) => {
  const a = ((((v + 180) % 360) + 360) % 360) - 180;
  return a === -180 ? 180 : a;
};

const NUMBER = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i;
const num = (t: string | undefined): number | null => (t !== undefined && NUMBER.test(t) ? Number(t) : null);
const nums = (t: string): number[] | null => {
  const out = t.split(',').filter((s) => s !== '').map(num);
  return out.length && out.every((n) => n !== null) ? (out as number[]) : null;
};
const HEX = /^#?([0-9a-f]{6}|[0-9a-f]{3})$/i;
const hexOf = (t: string): string | null => {
  const m = HEX.exec(t);
  if (!m || (!t.startsWith('#') && m[1].length === 3)) return null;
  const h = m[1].toLowerCase();
  return `#${h.length === 3 ? [...h].map((c) => c + c).join('') : h}`;
};
const NAME = /^[A-Za-z_][\w-]*$/;

/** A line's words, with the spacing the artist may add inside a pair or a setting taken out ("0.1, 0.2" is "0.1,0.2"). */
function words(line: string): string[] {
  return line
    .replace(/\s*,\s*/g, ',')
    .replace(/\s*=\s*/g, '=')
    .replace(/\s*>\s*/g, '>')
    .replace(/@\s+/g, '@')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
}

/** The settings and flags at the end of a part line: @joint, mirror, rx=, ry=, rz=, round=, r=. */
interface Tail {
  color?: string;
  joint?: string;
  mirror: boolean;
  rot?: Vec3;
  round?: number;
  radius?: [number, number];
}

function readTail(ws: string[]): Tail {
  const tail: Tail = { mirror: false };
  const rot: Vec3 = [0, 0, 0];
  let rotated = false;
  for (const w of ws) {
    const lower = w.toLowerCase();
    if (w.startsWith('@')) {
      if (w.length > 1 && tail.joint === undefined) tail.joint = w.slice(1);
    } else if (lower === 'mirror' || lower === 'mirrored') {
      tail.mirror = true;
    } else if (w.includes('=')) {
      const [k, v] = [lower.slice(0, lower.indexOf('=')), w.slice(w.indexOf('=') + 1)];
      const n = num(v);
      const axis = ['rx', 'ry', 'rz'].indexOf(k);
      if (axis >= 0 && n !== null) {
        rot[axis] = angle(n);
        rotated = true;
      } else if (k === 'rot' && nums(v)?.length === 3) {
        nums(v)!.forEach((a, i) => (rot[i] = angle(a)));
        rotated = true;
      } else if (k === 'round' && n !== null) {
        tail.round = clamp(n, 0, 0.5);
      } else if (k === 'r') {
        const r = v.split(/[>,:]/).map(num);
        if (r[0] !== null && r[0] !== undefined) {
          const a = clamp(Math.abs(r[0]), 0.005, 1);
          const b = r[1] !== null && r[1] !== undefined ? clamp(Math.abs(r[1]), 0.005, 1) : a;
          tail.radius = [a, b];
        }
      }
    } else if (tail.color === undefined && num(w) === null && !w.includes(',')) {
      tail.color = w;
    }
  }
  if (rotated && rot.some((a) => a !== 0)) tail.rot = rot;
  return tail;
}

/** One part line, or null if it isn't one. */
function readPart(ws: string[]): ModelPart | null {
  const [name, shapeWord] = ws;
  const shape = SHAPES.find((s) => s === shapeWord?.toLowerCase());
  if (!name || !shape) return null;
  const xyz = ws.slice(2, 5).map(num);
  if (xyz.length < 3 || xyz.some((n) => n === null)) return null;
  const at = (xyz as number[]).map(coord) as Vec3;
  const rest = ws.slice(5);
  // The numbers and pairs that follow the position, up to the colour and the settings.
  let n = 0;
  const flat: number[] = [];
  for (; n < rest.length; n++) {
    const got = rest[n].includes(',') ? nums(rest[n]) : num(rest[n]) !== null ? [num(rest[n])!] : null;
    if (!got) break;
    flat.push(...got);
  }
  const tail = readTail(rest.slice(n));
  const part: ModelPart = { name, shape, at, color: tail.color ?? '', mirror: tail.mirror };
  if (tail.joint !== undefined) part.joint = tail.joint;
  if (tail.rot) part.rot = tail.rot;
  const chunks = (size: number, max: number) => {
    const out: number[][] = [];
    for (let i = 0; i + size <= flat.length && out.length < max; i += size) out.push(flat.slice(i, i + size));
    return out;
  };
  if (shape === 'lathe') {
    const profile = chunks(2, LIM.profilePoints).map(([r, y]) => [clamp(Math.abs(r), 0, LIM.coordinate), coord(y)] as [number, number]);
    if (profile.length < 2 || !profile.some(([r]) => r > 0)) return null;
    part.profile = profile;
  } else if (shape === 'tube') {
    const path = chunks(3, LIM.pathSteps).map((p) => p.map(coord) as Vec3);
    if (!path.length || path.every((p) => p.every((v) => v === 0))) return null;
    part.path = path;
    part.radius = tail.radius ?? [0.05, 0.05];
  } else if (shape === 'fin') {
    const thick = flat.shift();
    const outline = chunks(2, LIM.outlinePoints).map((p) => p.map(coord) as [number, number]);
    if (thick === undefined || outline.length < 3) return null;
    part.thick = clamp(Math.abs(thick), 0.005, LIM.coordinate);
    part.outline = outline;
  } else {
    if (!flat.length) return null;
    const [w, h = w, d = flat.length === 2 ? w : h] = flat;
    part.size = [extent(w), extent(h), extent(d)];
    if (shape === 'box' && tail.round !== undefined && tail.round > 0) part.round = tail.round;
  }
  return part;
}

/** Parsing options. */
export interface ParseOptions {
  /** The text may stop part way (it is still streaming in): its last line counts only once a newline follows it. */
  partial?: boolean;
}

/** The recipe text inside a whole JSON reply ({"model": "..."}), or the text itself when it isn't one. */
function recipeText(text: string): string {
  const t = text.trim();
  if (!t.startsWith('{')) return text;
  try {
    const value = JSON.parse(t) as { model?: unknown };
    return typeof value?.model === 'string' ? value.model : text;
  } catch {
    return text;
  }
}

/** The recipe in `text`, forgivingly: see design/3d-spec.md for the format and the rules. */
export function parseModel(text: string, opts: ParseOptions = {}): ModelRecipe {
  let body = recipeText(String(text ?? ''));
  // Lines are split at newlines; a reply that escaped its newlines twice ("\\n") or put several on one line with ";" reads the same.
  if (opts.partial) {
    const end = Math.max(body.lastIndexOf('\n'), body.lastIndexOf('\\n'), body.lastIndexOf(';'));
    body = end >= 0 ? body.slice(0, end) : '';
  }
  const lines = body.split(/\r?\n|\\n|;/);
  const colors: ModelColor[] = [];
  const joints: ModelJoint[] = [];
  const parts: ModelPart[] = [];
  const motions: Array<ModelMotion & { clip: string }> = [];
  let kept = 0;
  for (const raw of lines) {
    if (kept >= LIM.lines) break;
    const line = raw.replace(/^\s*(?:[-*•]\s+|\d+[.)]\s+)/, '').replace(/\s*(?:\/\/|\s#\s).*$/, '');
    if (!line.trim() || /^\s*(?:\/\/|#)/.test(line)) continue;
    const ws = words(line);
    const head = ws[0].toLowerCase();
    let ok = false;
    if (head === 'c' && ws.length >= 3 && hexOf(ws[2]) && !SHAPES.includes(ws[1] as Shape)) {
      const id = ws[1];
      const color: ModelColor = { id, hex: hexOf(ws[2])!, finish: FINISHES[(ws[3] ?? '').toLowerCase()] ?? 'matte' };
      const same = colors.findIndex((c) => c.id === id);
      if (same >= 0) colors[same] = color;
      else if (colors.length < LIM.colors) colors.push(color);
      ok = same >= 0 || colors[colors.length - 1] === color;
    } else if (head === 'j' && ws.length >= 5 && NAME.test(ws[1]) && ws.slice(2, 5).every((w) => num(w) !== null)) {
      if (!joints.some((j) => j.name === ws[1])) {
        const joint: ModelJoint = { name: ws[1], at: ws.slice(2, 5).map((w) => coord(num(w)!)) as Vec3, mirror: false };
        for (const w of ws.slice(5)) {
          if (w.startsWith('@') && w.length > 1 && joint.parent === undefined) joint.parent = w.slice(1);
          else if (/^mirror(ed)?$/i.test(w)) joint.mirror = true;
        }
        joints.push(joint);
        ok = true;
      }
    } else if (head === 'a' && ws.length >= 5 && CHANNELS.includes(ws[3].toLowerCase() as Channel) && num(ws[4]) !== null) {
      const channel = ws[3].toLowerCase() as Channel;
      const amp = num(ws[4])!;
      const motion = {
        clip: ws[1].toLowerCase(),
        joint: ws[2].replace(/^@/, ''),
        channel,
        amp: channel === 's' ? clamp(amp, -0.9, 2) : channel.startsWith('r') ? clamp(amp, -180, 180) : coord(amp),
        alt: false,
        freq: 1,
      };
      for (const w of ws.slice(5)) {
        const f = /^(?:[x×*]|f=|freq=)(\d*\.?\d+)$/i.exec(w);
        if (/^alt$/i.test(w)) motion.alt = true;
        else if (f) motion.freq = clamp(Number(f[1]), 0.1, 8);
      }
      if (motion.amp !== 0) {
        motions.push(motion);
        ok = true;
      }
    }
    // Anything else may be a part (a part may even be called "c", "j" or "a": its second word is its shape).
    if (!ok && parts.length < LIM.parts) {
      const part = readPart(ws);
      if (part) {
        parts.push(part);
        ok = true;
      }
    }
    if (ok) kept++;
  }
  return finish(colors, joints, parts, motions);
}

/** Ties a recipe's names together: colours, joints and parents that don't exist fall back, as the spec says. */
function finish(colors: ModelColor[], joints: ModelJoint[], parts: ModelPart[], motions: Array<ModelMotion & { clip: string }>): ModelRecipe {
  // A part may give its colour as a hex: it becomes a colour of its own while there is room.
  for (const part of parts) {
    const hex = hexOf(part.color);
    if (hex && !colors.some((c) => c.id === part.color) && colors.length < LIM.colors) colors.push({ id: part.color, hex, finish: 'matte' });
  }
  if (!colors.length && parts.length) colors.push({ ...FALLBACK_COLOR });
  const names = new Set(joints.map((j) => j.name));
  const mirrored = new Set(joints.filter((j) => j.mirror).map((j) => j.name));
  const known = (name: string | undefined) => name !== undefined && (names.has(name) || (name.endsWith('~') && mirrored.has(name.slice(0, -1))));
  const byName = new Map(joints.map((j) => [j.name, j]));
  for (const joint of joints) {
    if (!known(joint.parent) || joint.parent === joint.name || joint.parent === `${joint.name}~`) delete joint.parent;
  }
  // A parent chain that loops is cut where it comes back.
  for (const joint of joints) {
    const seen = new Set([joint.name]);
    let p = joint.parent;
    while (p !== undefined) {
      const base = p.replace(/~$/, '');
      if (seen.has(base)) {
        delete joint.parent;
        break;
      }
      seen.add(base);
      p = byName.get(base)?.parent;
    }
  }
  // Something on the -x side of a mirrored joint (a sword in the other hand) goes with the joint's copy.
  const side = (x: number, joint: string | undefined) => {
    const j = joint !== undefined && mirrored.has(joint) ? byName.get(joint) : undefined;
    return j && Math.abs(x) > 0.02 && Math.abs(j.at[0]) > 0.02 && Math.sign(x) !== Math.sign(j.at[0]) ? `${joint}~` : joint;
  };
  for (const joint of joints) if (!joint.mirror && joint.parent) joint.parent = side(joint.at[0], joint.parent);
  for (const part of parts) {
    if (!colors.some((c) => c.id === part.color)) part.color = colors[0].id;
    if (!known(part.joint)) delete part.joint;
    else if (!part.mirror) part.joint = side(part.at[0], part.joint);
    // A mirror copy of something centred on x = 0 would sit in the same place.
    if (part.mirror && !['tube', 'fin'].includes(part.shape) && Math.abs(part.at[0]) < 0.001 && !part.rot?.[1] && !part.rot?.[2] && !(part.joint && mirrored.has(part.joint))) part.mirror = false;
  }
  const clips: ModelClip[] = [];
  for (const { clip, ...motion } of motions) {
    if (!known(motion.joint)) continue;
    let c = clips.find((x) => x.name === clip);
    if (!c) clips.push((c = { name: clip, motions: [] }));
    c.motions.push(motion);
  }
  return { colors, joints, parts, clips };
}

/** A number as the recipe writes it: at most 3 decimals, no leading zero (".35", "-1.2"). */
export function fmt(n: number): string {
  const s = String(Math.round(n * 1000) / 1000);
  return s === '-0' ? '0' : s.replace(/^(-?)0\./, '$1.');
}

/** The recipe as text, one line each (the format `parseModel` reads). */
export function recipeLines(recipe: ModelRecipe): string {
  const out: string[] = [];
  const v = (p: readonly number[]) => p.map(fmt).join(' ');
  const pair = (p: readonly number[]) => p.map(fmt).join(',');
  for (const c of recipe.colors) out.push(`c ${c.id} ${c.hex}${c.finish === 'matte' ? '' : ` ${c.finish}`}`);
  for (const j of recipe.joints) out.push(`j ${j.name} ${v(j.at)}${j.parent ? ` @${j.parent}` : ''}${j.mirror ? ' mirror' : ''}`);
  for (const p of recipe.parts) {
    let shape = '';
    if (p.shape === 'lathe') shape = (p.profile ?? []).map(pair).join(' ');
    else if (p.shape === 'tube') shape = (p.path ?? []).map(pair).join(' ') + ` r=${fmt(p.radius?.[0] ?? 0.05)}>${fmt(p.radius?.[1] ?? p.radius?.[0] ?? 0.05)}`;
    else if (p.shape === 'fin') shape = `${fmt(p.thick ?? 0.05)} ${(p.outline ?? []).map(pair).join(' ')}`;
    else shape = v(p.size ?? [0.1, 0.1, 0.1]);
    const rot = p.rot ? ['rx', 'ry', 'rz'].map((k, i) => (p.rot![i] ? ` ${k}=${fmt(p.rot![i])}` : '')).join('') : '';
    const round = p.shape === 'box' && p.round ? ` round=${fmt(p.round)}` : '';
    out.push(`${p.name} ${p.shape} ${v(p.at)} ${shape} ${p.color}${p.joint ? ` @${p.joint}` : ''}${p.mirror ? ' mirror' : ''}${rot}${round}`);
  }
  for (const clip of recipe.clips) {
    for (const m of clip.motions) out.push(`a ${clip.name} ${m.joint} ${m.channel} ${fmt(m.amp)}${m.alt ? ' alt' : ''}${m.freq !== 1 ? ` x${fmt(m.freq)}` : ''}`);
  }
  return out.join('\n');
}

/** A joint of the expanded model: mirror copies are joints of their own (named `<name>~`). */
export interface SolidJoint {
  name: string;
  at: Vec3;
  parent?: string;
  /** A mirror copy (its motions are mirrored). */
  mirrored: boolean;
}

/** A part of the expanded model: mirror copies are parts of their own, already reflected to -x. */
export type SolidPart = Omit<ModelPart, 'mirror'> & { mirrored: boolean };

/** A motion on one joint of the expanded model, with the mirror and `alt` already applied to its amplitude. */
export interface SolidMotion {
  joint: string;
  channel: Channel;
  amp: number;
  freq: number;
}

export interface SolidModel {
  joints: SolidJoint[];
  parts: SolidPart[];
  clips: Array<{ name: string; motions: SolidMotion[] }>;
}

/**
 * The model with its mirrors resolved, for drawing: a mirrored joint is also a joint at -x named
 * `<name>~` (its parent the parent's copy, if the parent is mirrored); a mirrored part is also a
 * copy reflected across x = 0 (its x, ry, rz, outline u and path dx negated), on the joint's copy
 * if its joint is mirrored. A motion of a mirrored joint moves its copy as its mirror image (ry, rz
 * and x reversed), and `alt` reverses it once more, so the pair swings in turn.
 */
export function expandModel(recipe: ModelRecipe): SolidModel {
  const mirroredJoint = new Set(recipe.joints.filter((j) => j.mirror).map((j) => j.name));
  const flip = (name: string | undefined) => (name && mirroredJoint.has(name) ? `${name}~` : name);
  const joints: SolidJoint[] = [];
  for (const j of recipe.joints) {
    joints.push({ name: j.name, at: [...j.at], ...(j.parent ? { parent: j.parent } : {}), mirrored: false });
    if (j.mirror) {
      const parent = flip(j.parent);
      joints.push({ name: `${j.name}~`, at: [-j.at[0], j.at[1], j.at[2]], ...(parent ? { parent } : {}), mirrored: true });
    }
  }
  const parts: SolidPart[] = [];
  for (const p of recipe.parts) {
    const { mirror, ...rest } = p;
    parts.push({ ...rest, mirrored: false });
    if (!mirror) continue;
    const copy: SolidPart = { ...rest, at: [-p.at[0], p.at[1], p.at[2]], mirrored: true };
    const joint = flip(p.joint);
    if (joint) copy.joint = joint;
    if (p.rot) copy.rot = [p.rot[0], -p.rot[1], -p.rot[2]];
    if (p.outline) copy.outline = p.outline.map(([u, v]) => [-u, v]);
    if (p.path) copy.path = p.path.map(([x, y, z]) => [-x, y, z]);
    parts.push(copy);
  }
  const clips = recipe.clips.map((clip) => ({
    name: clip.name,
    motions: clip.motions.flatMap((m): SolidMotion[] => {
      const own: SolidMotion = { joint: m.joint, channel: m.channel, amp: m.amp, freq: m.freq };
      if (!mirroredJoint.has(m.joint)) return [own];
      const reflected = m.channel === 'ry' || m.channel === 'rz' || m.channel === 'x' ? -1 : 1;
      return [own, { ...own, joint: `${m.joint}~`, amp: m.amp * reflected * (m.alt ? -1 : 1) }];
    }),
  }));
  return { joints, parts, clips };
}
