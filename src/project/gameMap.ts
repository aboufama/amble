/**
 * The game's map: every character, with its drawing, its part, what it does, and what happens when
 * it meets the others. Builds write the words (CompiledGame.map, a note per character); a game built
 * before that has its meetings read from its code instead (a class that names another character
 * meets it).
 */
import type { CompiledGame, MapNote, Project } from './types';

export interface MapCharacter {
  /** The sprite's id (one of the project's own, or one the build added). */
  id: string;
  name: string;
  /** One sentence from whoever made it: what it is and looks like. */
  description: string;
  role: string;
  does: string[];
  meets: Array<{ who: string; then: string }>;
  /** Its first drawing, as a data URL ('' when it has none yet). */
  picture: string;
  /** Where it starts on the stage (480 × 360, the middle is 0, 0; y up). */
  x: number;
  y: number;
  /** One of the project's own sprites (not one a build added). */
  own: boolean;
  /** The world itself (the stage): its scenes, its music, its rules. */
  world?: boolean;
}

/** The world's note is named "World" (or "World: Cake Castle", with the world's own name). */
export const WORLD = /^world\s*(?::\s*(.*))?$/i;

/** Plain words, at most `max` characters: a longer phrase stops at a word, with an ellipsis. */
const words = (v: unknown, max: number) => {
  const t = String(v ?? '')
    .replace(/\s+/g, ' ')
    .trim();
  if (t.length <= max) return t;
  const cut = t.slice(0, max - 1);
  const at = cut.lastIndexOf(' ');
  return `${(at > max / 2 ? cut.slice(0, at) : cut).replace(/[\s,;:.-]+$/, '')}…`;
};

/** A reply's notes, tidied: short words, at most 3 things each does, at most 4 meetings, one note per name. */
export function cleanNotes(notes: unknown): MapNote[] {
  if (!Array.isArray(notes)) return [];
  const seen = new Set<string>();
  const out: MapNote[] = [];
  for (const raw of notes as Array<Record<string, unknown>>) {
    const name = words(raw?.name, 60);
    const key = WORLD.test(name) ? 'World' : name;
    if (!name || seen.has(key)) continue;
    seen.add(key);
    const does = (Array.isArray(raw.does) ? raw.does : []).map((d) => words(d, 32)).filter(Boolean).slice(0, 3);
    const meets = (Array.isArray(raw.meets) ? raw.meets : [])
      .map((m: Record<string, unknown>) => {
        // "Whale: eaten, +1" written all in "who" is a name and what happens.
        const said = words(m?.who, 200);
        const split = !words(m?.then, 40) && /^([^:]{1,60}):\s*(.+)$/.exec(said);
        return split ? { who: split[1].trim(), then: words(split[2], 40) } : { who: words(said, 60), then: words(m?.then, 40) };
      })
      .filter((m) => m.who && m.who !== name)
      .slice(0, 4);
    out.push({ name, role: words(raw.role, 28), does, meets });
  }
  return out;
}

/** Ideas for the next change, tidied (at most 3; none if there were none). */
export function cleanNext(next: unknown): string[] {
  if (!Array.isArray(next)) return [];
  return [...new Set(next.map((n) => words(n, 40).replace(/[.!]+$/, '')).filter(Boolean))].slice(0, 3);
}

/**
 * The map after a build: a new game's notes replace the old ones; a quick change's notes replace
 * those of the characters it names, and the rest stay. Characters no longer in the game go.
 */
export function mergeMap(previous: MapNote[] | undefined, notes: MapNote[], names: readonly string[], fresh: boolean): MapNote[] {
  const inGame = new Set(names);
  const byName = new Map<string, MapNote>();
  const key = (n: MapNote) => (WORLD.test(n.name) ? 'World' : n.name);
  if (!fresh) for (const n of previous ?? []) byName.set(key(n), n);
  for (const n of notes) byName.set(key(n), n);
  return [...byName.values()].filter((n) => inGame.has(n.name) || WORLD.test(n.name)).map((n) => ({ ...n, meets: n.meets.filter((m) => inGame.has(m.who)) }));
}

/** What the map and the next ideas become after a build (see mergeMap). */
export function mapAfterBuild(previous: CompiledGame | null | undefined, reply: { map?: unknown; next?: unknown } | null | undefined, names: readonly string[], fresh: boolean): Pick<CompiledGame, 'map' | 'next'> {
  const notes = cleanNotes(reply?.map);
  const next = cleanNext(reply?.next);
  const map = notes.length || previous?.map ? mergeMap(previous?.map, notes, names, fresh) : undefined;
  const keptNext = next.length ? next : fresh ? [] : (previous?.next ?? []);
  return { ...(map ? { map } : {}), ...(keptNext.length ? { next: keptNext } : {}) };
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Meetings read from the code: a character's class that names another character (as a word) meets it. */
export function meetingsInCode(code: string, self: string, others: readonly string[]): string[] {
  return others.filter((o) => o !== self && new RegExp(`(^|[^A-Za-z0-9_$])${escape(o)}([^A-Za-z0-9_$]|$)`).test(code));
}

/** A game made in Amble's 3D engine (its world is a place, not a backdrop picture). */
export const is3d = (project: Project): boolean => project.mode === '3d' && project.engine3d === 1;

/**
 * Every character in the game, as the map shows it. `snapshot` is a picture of the game being
 * played: a 3D world has no backdrop (its stage's pictures are scenery sketches), so it shows that.
 */
export function gameMap(project: Project, snapshot?: string): MapCharacter[] {
  const compiled = project.compiled;
  const notes = new Map((compiled?.map ?? []).map((n) => [n.name, n]));
  const code = new Map((compiled?.code ?? []).map((c) => [c.targetName, c.source]));
  const out: MapCharacter[] = [];
  for (const s of project.sprites) {
    const look = s.costumes[s.currentCostume] ?? s.costumes[0];
    out.push({ id: s.id, name: s.name, description: s.description, role: '', does: [], meets: [], picture: look?.dataUrl ?? '', x: s.x, y: s.y, own: true });
  }
  for (const s of compiled?.sprites ?? []) {
    if (out.some((c) => c.name === s.name)) continue;
    const look = compiled!.assets.find((a) => a.targetId === s.id && a.kind === 'image');
    out.push({ id: s.id, name: s.name, description: s.description, role: '', does: [], meets: [], picture: look?.dataUrl ?? '', x: s.x, y: s.y, own: false });
  }
  // The world comes first, when the build said what it does (or the game has backdrops of its own making).
  const worldNote = (compiled?.map ?? []).find((n) => WORLD.test(n.name));
  const backdrop = compiled?.assets.find((a) => a.targetId === project.stage.id && a.kind === 'image');
  if (worldNote || backdrop) {
    const name = (worldNote && WORLD.exec(worldNote.name)?.[1]?.trim()) || 'World';
    out.unshift({ id: project.stage.id, name, description: '', role: worldNote?.role || 'the world', does: worldNote?.does ?? [], meets: [], picture: (is3d(project) && snapshot) || (backdrop?.dataUrl ?? project.stage.costumes[0]?.dataUrl ?? ''), x: 0, y: 0, own: true, world: true });
  }
  const names = out.map((c) => c.name);
  for (const c of out) {
    if (c.world) {
      c.meets = (worldNote?.meets ?? []).filter((m) => names.includes(m.who));
      continue;
    }
    const note = notes.get(c.name);
    if (note) Object.assign(c, { role: note.role, does: note.does, meets: note.meets.filter((m) => names.includes(m.who)) });
    else c.meets = meetingsInCode(code.get(c.name) ?? '', c.name, names).map((who) => ({ who, then: '' }));
  }
  return out;
}
