/**
 * Starters: the first drawings of a new game, begun while its author is still answering questions.
 * The questions request (ask.ts) also names one to three things the idea itself settles (its main
 * character, what it collects, the place); each is drawn (or modelled, in 3D) right away. When the
 * game is then written, the writer is told what was drawn: a character or backdrop it keeps under
 * the same name and description wears that drawing, and anything the answers changed is drawn again.
 * So the build that follows the answers has less left to make.
 */
import { generateAsset, type AssetContext, type AssetJob, type Sketch } from './assets';
import type { CompiledAsset, WorldMode } from '../project/types';
import { uid } from '../project/ids';

export interface Starter {
  kind: 'character' | 'scenery';
  name: string;
  /** One sentence: what it looks like. */
  looks: string;
  /** 2D character: pixels tall. 3D: meters tall. A 2D backdrop: 0. */
  size: number;
  /** 3D character: its moves besides idle and walk. */
  moves: string[];
}

/** At most this many are drawn early. */
export const MAX_STARTERS = 3;

const MOVES = ['run', 'jump', 'attack', 'hurt', 'flap', 'spin', 'wave'];
const line = (v: unknown, max: number) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
const clamp = (v: unknown, lo: number, hi: number, fallback: number) => {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? Math.max(lo, Math.min(hi, n)) : fallback;
};

/** One starter from the reply, made safe (null when it can't be drawn). */
export function cleanStarter(raw: unknown, mode: WorldMode): Starter | null {
  const r = (raw ?? {}) as Partial<Starter>;
  const name = line(r.name, 28).replace(/[^\p{L}\p{N} '-]/gu, '').trim();
  const looks = line(r.looks, 240);
  if (!name || !looks || name.toLowerCase() === 'stage') return null;
  const kind = r.kind === 'scenery' ? 'scenery' : 'character';
  const size = mode === '3d' ? Math.round(clamp(r.size, 0.2, kind === 'scenery' ? 12 : 4, kind === 'scenery' ? 3 : 1.2) * 10) / 10 : kind === 'scenery' ? 0 : Math.round(clamp(r.size, 24, 160, 72));
  const moves = mode === '3d' && kind === 'character' && Array.isArray(r.moves) ? [...new Set(r.moves.map((m) => line(m, 12).toLowerCase()).filter((m) => MOVES.includes(m)))].slice(0, 4) : [];
  return { kind, name, looks, size, moves };
}

/**
 * The drawing a starter asks for, worded as the game's own request for it will be (lean.ts), so the
 * two can be told to be the same. Its owner doesn't exist yet: "starter:<name>".
 */
export function starterJob(s: Starter, mode: WorldMode): AssetJob {
  const owner = `starter:${s.name}`;
  if (mode === '3d') {
    if (s.kind === 'scenery') return { targetId: owner, targetName: 'Stage', kind: 'backdrop', name: s.name, description: `${s.looks} (scenery, about ${s.size} m tall)`, width: 128, height: 128 };
    return { targetId: owner, targetName: s.name, kind: 'costume', name: 'model', description: `${s.looks} (about ${s.size} m tall) Moves: ${['idle', 'walk', ...s.moves].join(', ')}.`, width: 128, height: 128 };
  }
  if (s.kind === 'scenery') return { targetId: owner, targetName: 'Stage', kind: 'backdrop', name: s.name, description: s.looks, width: 480, height: 360 };
  return { targetId: owner, targetName: s.name, kind: 'costume', name: 'idle', description: `${s.looks} Pose: standing still, facing right.`, width: s.size, height: s.size };
}

const norm = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

/** Is this job (from the game as written) for what the starter drew? The same owner, described the same way. */
export function sameAsStarter(job: AssetJob, s: Starter): boolean {
  if (job.kind === 'sound') return false;
  const scenery = job.kind === 'backdrop';
  if (scenery !== (s.kind === 'scenery')) return false;
  const named = scenery ? job.name : job.targetName;
  return norm(named) === norm(s.name) && norm(job.description).startsWith(norm(s.looks));
}

/** For the code writer: what is already drawn, and how to keep it. */
export function startersGuide(list: Starter[], mode: WorldMode): string {
  if (!list.length) return '';
  const lines = list.map((s) =>
    s.kind === 'scenery'
      ? mode === '3d'
        ? `- prop "${s.name}", ${s.size} m tall: ${s.looks}`
        : `- backdrop "${s.name}": ${s.looks}`
      : mode === '3d'
        ? `- character "${s.name}", ${s.size} m tall, moves ${['idle', 'walk', ...s.moves].join(', ')}: ${s.looks}`
        : `- character "${s.name}", drawn ${s.size} px tall, standing still: ${s.looks}`,
  );
  return `## Already drawn
While the author answered, these were drawn from their idea, to save them waiting:
${lines.join('\n')}
Keep each one you use: give it exactly that name and copy its description word for word (${mode === '3d' ? 'the same height, and no moves it doesn\'t have' : 'a character\'s first costume is that drawing, so make its first costume it standing still; its other costumes are drawn from it'}), and its drawing is used as it is. Where the author's answers change how one looks, or the game needs it different, describe it your own way instead (different words) and it is drawn again. Leave out any the game doesn't need.`;
}

export interface Starters {
  list: Starter[];
  /** Each one's drawing so far (the map shows them while the author answers). */
  sketches(): Sketch[];
  /** The drawing for a job of the game as written, if a starter drew it (null: draw it). Each is taken once. */
  take(job: AssetJob): Promise<CompiledAsset | null> | null;
  /** How many the game used, of how many were drawn. */
  used(): { used: number; drawn: number };
}

/**
 * Draws starters as they are named. `add` starts one (at most MAX_STARTERS); a drawing that fails is
 * simply not there (the game draws it itself).
 */
export function drawStarters(mode: WorldMode, ctx: AssetContext, onSketch: (all: Sketch[]) => void): Starters & { add(s: Starter): void } {
  const list: Starter[] = [];
  const made = new Map<Starter, Promise<CompiledAsset | null>>();
  const sketches = new Map<Starter, Sketch>();
  const taken = new Set<Starter>();
  const all = () => [...sketches.values()];
  return {
    list,
    sketches: all,
    add(s) {
      if (list.length >= MAX_STARTERS || list.some((x) => norm(x.name) === norm(s.name))) return;
      list.push(s);
      const job = starterJob(s, mode);
      const own: AssetContext = {
        ...ctx,
        onSketch: (sk) => {
          // On the map a character is its own node; scenery is the world's picture.
          sketches.set(s, { ...sk, target: s.kind === 'scenery' ? 'Stage' : s.name, kind: s.kind === 'scenery' ? 'backdrop' : 'costume' });
          onSketch(all());
        },
      };
      made.set(
        s,
        generateAsset(job, own).catch(() => null),
      );
    },
    take(job) {
      const s = list.find((x) => !taken.has(x) && sameAsStarter(job, x));
      if (!s) return null;
      taken.add(s);
      return made.get(s)!.then((asset) => (asset ? adopt(asset, job) : null));
    },
    used: () => ({ used: taken.size, drawn: list.length }),
  };
}

/** A starter's drawing, as the game's own: its owner, its name and what was asked for. */
function adopt(asset: CompiledAsset, job: AssetJob): CompiledAsset {
  return { ...asset, id: uid('a'), name: job.name, targetId: job.targetId, targetName: job.targetName, description: job.description, request: job.description };
}
