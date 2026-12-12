import { classNames } from './prompt';
import { planTarget, type PieceRequest, type TargetPlan } from './codegen';
import { serializeBlocks } from './serialize';
import { hashString } from '../project/ids';
import type { CompiledGame, Project } from '../project/types';

/** Everything the compiler reads from a project; changes here mean the game needs compiling again. */
export function inputHash(project: Project): string {
  const t = (x: Project['stage'] | Project['sprites'][number]) => ({
    n: x.name,
    d: x.description,
    // What the compiler sees, so moving scripts around or loose blocks don't call for a compile.
    b: serializeBlocks(x.blocks).text,
    v: x.kind === 'sprite' ? (x.variables ?? []) : [],
    c: x.costumes.map((c) => [c.name, c.kind, c.kind === 'image' ? [c.width, c.height] : 0]),
    s: x.sounds.map((s) => s.name),
    p: x.kind === 'sprite' ? [x.x, x.y, x.z, x.size, x.direction, x.visible, x.rotationStyle] : 0,
  });
  // e: the engine the game was built for (Phaser now): a game built for another one builds again.
  // d: the dial (how much of the game the compiler makes). Projects from before the dial have none, and hash as they did.
  return hashString(JSON.stringify({ e: 'phaser', m: project.mode, t: project.title, n: project.notes, v: project.variables ?? [], s: t(project.stage), sp: project.sprites.map(t), d: project.dial }));
}

export function planProject(project: Project): TargetPlan[] {
  const names = classNames(project);
  return [project.stage, ...project.sprites].map((t) => planTarget(project, t, names.get(t.id)!));
}

/** Every piece in use, once each. */
export function piecesInUse(plans: TargetPlan[]): PieceRequest[] {
  const seen = new Map<string, PieceRequest>();
  for (const p of plans) for (const r of p.pieces) if (!seen.has(r.key)) seen.set(r.key, r);
  return [...seen.values()];
}

/** The brief (game, made for, art style): everything the words are written to fit. */
export function briefOf(plans: TargetPlan[]): string {
  return plans.flatMap((p) => p.brief).join('\n');
}

/** The art style, which the compiler's own art is made in. */
export function styleOf(plans: TargetPlan[]): string {
  return plans
    .flatMap((p) => p.brief)
    .filter((line) => line.startsWith('art style:'))
    .join('\n');
}

/** The brief changed since the last compile (games compiled before briefs were kept don't know). */
export function briefChanged(previous: CompiledGame | null, plans: TargetPlan[]): boolean {
  return previous?.brief !== undefined && previous.brief !== briefOf(plans);
}

/** A page is a single program. Deleting a rule needs an edit, unlike dropping a cached block. */
export function removedPageRules(previous: CompiledGame | null, inUse: PieceRequest[]) {
  const current = new Set(inUse.map((r) => r.key));
  return previous?.page || previous?.runtime === 'canvas' ? (previous.pieces ?? []).filter((p) => p.kind !== 'game' && !current.has(p.key)) : [];
}

/**
 * Does compiling need a compile request? New or changed words do, and so does a new brief (the
 * words already written may need to change to fit it). Otherwise compiling is instant and works
 * offline (no key or sign-in needed).
 */
export function compileNeedsRequest(project: Project): boolean {
  // Compiled art or sounds were deleted: they're made again.
  if (project.compiled?.remake?.length) return true;
  const plans = planProject(project);
  const inUse = piecesInUse(plans);
  if (project.compiled && !project.compiled.pieces) return inUse.length > 0;
  const known = new Set((project.compiled?.pieces ?? []).map((p) => p.key));
  if (removedPageRules(project.compiled, inUse).length) return true;
  if (inUse.some((r) => !known.has(r.key))) return true;
  return inUse.length > 0 && briefChanged(project.compiled, plans);
}

/**
 * The words a compile request would write now, for showing them being built: new or changed words,
 * or every word when the brief changed, everything is written again (`all`), or older games kept no pieces.
 */
export function piecesToWrite(project: Project, all = false): Array<Pick<PieceRequest, 'targetId' | 'words'>> {
  const plans = planProject(project);
  const inUse = piecesInUse(plans);
  const known = new Set((project.compiled?.pieces ?? []).map((p) => p.key));
  const every = all || removedPageRules(project.compiled, inUse).length > 0 || (project.compiled && !project.compiled.pieces) || briefChanged(project.compiled, plans);
  return inUse.filter((r) => every || !known.has(r.key)).map((r) => ({ targetId: r.targetId, words: r.words }));
}
