/**
 * Opening and switching games, and saving the open one as it changes. Nothing is ever replaced:
 * before another game opens, the one in the editor is saved (and its stage pictured for its card
 * in My games). A game joins My games when it is made (an idea, a file) or first changed: a demo
 * or a shared game opened only to play doesn't.
 */
import { create } from 'zustand';
import { type GameInfo } from './project/myGames';
import { setFirstPublication } from './hub/visibility';
import { remixTitle, useStore } from './store';
import { fade } from './fade';
import { cancelCompile, flushBlocks, getPlayer, hasGameLine, onBuilt, startGame, type Built } from './actions';
import { hasBuild, is3d } from './project/world';
import { inputHash } from './compiler/plan';
import { uid } from './project/ids';
import { blankProject, isBlankProject } from './project/examples';
import { deleteGame, hasGame, listGames, loadGame, saveGame, saveThumb, setOpenGameId, thumbsOf } from './project/myGames';
import { BLANK, liveliness } from './project/liveliness';
import { deleteTraces, gameTraces, linkTraceVersion, tracePlay } from './project/traces';
import { downloadBlob, safeFilename } from './project/persistence';
import { addVersion, history, listVersions, loadVersion, setVersionAt, setVersionThumb } from './project/versions';
import type { Project } from './project/types';

import { track } from './telemetry';
import { Autosave, type SaveIssue } from './project/autosave';

export const useSaveFailure = create<{ kind: SaveIssue | null }>(() => ({kind: null}));
const saves = new Autosave(
  () => useStore.getState().project,
  kind => useSaveFailure.setState({ kind }),
  () => useSaveFailure.setState({ kind: null }),
);

export function saveCurrentAsNew() {
  saves.changed(true);
  return saves.save();
}

export function hasUnsavedChanges() { return saves.unsaved(); }

export function saveNow(): Promise<boolean> {
  flushBlocks();
  return saves.save();
}

/** Shows the game's versions (marking `at` as the one it is at, else the one it was left at). */
async function showVersions(gameId: string, at?: string | null): Promise<void> {
  const data = await history(gameId).catch(() => null);
  if (!data) return;
  const list = data.versions;
  const where = at === undefined ? data.at : at;
  if (useStore.getState().project.id !== gameId) return;
  useStore.getState().setVersions(list, list.some((v) => v.id === where) ? where : (list[0]?.id ?? null));
}

/** A picture of the stage, small enough for a list of versions. */
async function smallPicture(url: string, width = 192): Promise<string> {
  const img = new Image();
  img.src = url;
  await img.decode();
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = Math.round((img.naturalHeight / img.naturalWidth) * width) || Math.round(width * 0.75);
  canvas.getContext('2d')!.drawImage(img, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/jpeg', 0.72);
}

/**
 * Keeps a build as a new version, with a picture of its stage once it has played a moment. A game's
 * first change also keeps the game as it was before it ("Where it started"), so it can go back there.
 */
async function keepVersion(b: Built): Promise<void> {
  const game = useStore.getState().project;
  if (!(await saveNow())) return;
  if (!(await listVersions(game.id)).length && b.before.compiled?.code.length && b.before.id === game.id) {
    const picture = await b.beforePicture?.catch(() => null);
    await addVersion(b.before, 'Where it started', { now: Date.now() - 1, ...(picture ? { thumb: await smallPicture(picture).catch(() => undefined) } : {}) });
  }
  const v = await addVersion(game, b.words, { aim: b.aim, ...(b.trace ? { trace: b.trace } : {}) });
  if (b.trace) await linkTraceVersion(b.trace, v.id);
  await showVersions(game.id, v.id);
  // The new version's pictures start over: a picture of it soon, then better ones as it plays.
  best = { gameId: game.id, score: -1, versionId: v.id };
  bestReady = Promise.resolve();
  window.setTimeout(() => void pictureNow(game.id, true), 1600);
}

// -----------------------------------------------------------------------------
// Pictures: the game as it plays
// -----------------------------------------------------------------------------

/**
 * Seconds into a play when the stage is pictured. A game's picture (its card in My games, its newest
 * version's) is the moment with the most in it: before it starts the stage is often blank (many games
 * draw their world as they start), and its first seconds can be a start screen.
 */
const MOMENTS = [2.5, 6, 12, 25];

/** The open game's best picture so far: how much it shows, and the version it pictures (the newest one, made here). */
let best: { gameId: string; score: number; versionId: string | null } = { gameId: '', score: -1, versionId: null };
/** Ready once the open game's saved picture has been scored (a new picture has to beat it). */
let bestReady: Promise<void> = Promise.resolve();
let playTimers: number[] = [];

const stopPlayPictures = () => {
  playTimers.forEach((t) => window.clearTimeout(t));
  playTimers = [];
};

/** How much a picture shows (see liveliness.ts), from a small copy of it. */
async function pictureScore(url: string): Promise<number> {
  const img = new Image();
  img.src = url;
  await img.decode();
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 48;
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(img, 0, 0, 64, 48);
  return liveliness(ctx.getImageData(0, 0, 64, 48).data, 64, 48);
}

/** A game was opened: its saved picture is the one to beat. */
function pictureGame(gameId: string): void {
  stopPlayPictures();
  best = { gameId, score: -1, versionId: null };
  bestReady = (async () => {
    const saved = (await thumbsOf([gameId]))[gameId];
    const score = saved ? await pictureScore(saved).catch(() => -1) : -1;
    if (best.gameId === gameId && best.versionId === null) best.score = Math.max(best.score, score);
  })();
}

/** Keeps a picture of the open game's stage if it shows more than its best so far: for its card, and its newest version. */
async function offerPicture(gameId: string, url: string): Promise<void> {
  await bestReady;
  if (best.gameId !== gameId || useStore.getState().project.id !== gameId) return;
  const score = await pictureScore(url).catch(() => 0);
  if (score <= best.score) return;
  const { versionId } = best;
  let kept = false;
  if (versionId) {
    await setVersionThumb(gameId, versionId, await smallPicture(url));
    await showVersions(gameId);
    kept = true;
  }
  // A blank stage never pictures a card: its name shows instead.
  if (score >= BLANK && (await hasGame(gameId))) {
    await saveThumb(gameId, url.length < 80_000 ? url : await smallPicture(url, 320));
    kept = true;
  }
  // (Only a picture that was kept is one to beat: a game that isn't in Your projects yet has none, and its
  // first picture after it joins must not lose to one that was never stored.)
  if (kept) best.score = score;
}

/** Pictures the stage now (while the game plays, unless `any`) and offers it. */
async function pictureNow(gameId: string, any = false): Promise<void> {
  const state = useStore.getState().run.state;
  if (!any && state !== 'running' && state !== 'paused') return;
  if (useStore.getState().project.id !== gameId) return;
  const url = await getPlayer()?.snapshot();
  if (url) await offerPicture(gameId, url).catch(() => undefined);
}

/** The game goes back to one of its versions, and plays. The other versions stay; the next change is a new one on top. */
export async function goToVersion(versionId: string): Promise<void> {
  const s = useStore.getState();
  if (s.versionAt === versionId) return;
  cancelCompile();
  const game = await loadVersion(s.project.id, versionId).catch(() => null);
  if (!game || game.id !== s.project.id) {
    s.notify("That version couldn't be opened.", 'error');
    return;
  }
  if (!(await saves.beforeSwitch(flushBlocks)) || useStore.getState().project.id !== game.id) return;
  const id = game.id;
  useStore.getState().setProject({ ...game, id });
  saves.changed(true);
  if (!(await saveNow())) return;
  await setVersionAt(id, versionId);
  await showVersions(id, versionId);
  window.setTimeout(startGame, 50);
}

/** Saves the open game a moment after each change, and when the page goes away. Keeps each build as a version. */
export function startAutosave(): () => void {
  const reconnect = () => { if (useSaveFailure.getState().kind === 'storage') void saveNow(); };
  window.addEventListener('online', reconnect);
  saves.opened(useStore.getState().project);
  void showVersions(useStore.getState().project.id);
  pictureGame(useStore.getState().project.id);
  const stopVersions = onBuilt((b) => void keepVersion(b).catch((err) => { track('version-failed'); console.warn('Keeping the version failed', err); }));
  const unsubscribe = useStore.subscribe((state, prev) => {
    // Never attribute an older version's play errors to a subsequent build.
    const historical = state.versionAt && state.versionAt !== state.versions[0]?.id;
    const traceId = historical ? (state.versions.find(v => v.id === state.versionAt)?.trace ?? null) : undefined;
    if (state.run.errors !== prev.run.errors && state.run.errors.length > prev.run.errors.length) {
      for (const e of state.run.errors.slice(prev.run.errors.length)) void tracePlay(state.project.id, 'error', e, traceId);
    }
    if (state.run.state !== prev.run.state && state.projectLoads === prev.projectLoads) void tracePlay(state.project.id, state.run.state, undefined, traceId);
    // The game started: it is pictured a few times as it plays (not again on coming back from a pause).
    if (state.run.state !== prev.run.state) {
      if (state.run.state === 'running' && prev.run.state !== 'paused') {
        stopPlayPictures();
        const id = state.project.id;
        playTimers = MOMENTS.map((s) => window.setTimeout(() => void pictureNow(id), s * 1000));
      } else if (state.run.state !== 'running' && state.run.state !== 'paused') stopPlayPictures();
    }
    // A game was opened: nothing changed in it yet.
    if (state.projectLoads !== prev.projectLoads) {
      saves.opened(state.project);
      draft = null;
      if (state.project.id !== prev.project.id) void showVersions(state.project.id);
      pictureGame(state.project.id);
      return;
    }
    if (state.project === prev.project) return;
    saves.changed();
  });
  const away = (event?: BeforeUnloadEvent) => {
    void saveNow();
    if (event && saves.unsaved()) {
      event.preventDefault();
      event.returnValue = true;
    }
  };
  const hidden = () => document.visibilityState === 'hidden' && away();
  window.addEventListener('beforeunload', away);
  document.addEventListener('visibilitychange', hidden);
  return () => {
    unsubscribe();
    window.removeEventListener('online', reconnect);
    stopVersions();
    stopPlayPictures();
    window.removeEventListener('beforeunload', away);
    document.removeEventListener('visibilitychange', hidden);
  };
}

/**
 * Pictures the stage for the open game's card in My games, if it is one of them, and if it shows more
 * than its picture so far. A stopped stage (often blank) pictures it only when it has no picture yet.
 * Resolves when stored.
 */
export async function pictureOpenGame(): Promise<void> {
  const id = useStore.getState().project.id;
  const state = useStore.getState().run.state;
  await bestReady;
  if (state !== 'running' && state !== 'paused' && best.gameId === id && best.score >= 0) return;
  await pictureNow(id, true);
}

export interface OpenOptions {
  /** Put it in My games now (a game made from an idea, a file). Otherwise it joins when first changed. */
  keep?: boolean;
  /** Press the flag once it is open. */
  play?: boolean;
  /** With `play`: a new game from an idea is first asked what it should look like (LookQuestion.tsx), and built from there. */
  look?: boolean;
  /** Give it an id of its own (default): a demo, a shared game or a file opened twice is two games, never one over the other. */
  fresh?: boolean;
  /** Show Share only once the requested game owns the stage. */
  share?: boolean;
  publish?: boolean;
}

/** Opens a game in the editor. The game there now is saved first: nothing is replaced. */
export async function openGame(project: Project, opts: OpenOptions = {}): Promise<Project> {
  const s = useStore.getState();
  if (opts.share && !hasBuild(project)) throw new Error('Finish making this game before sharing it.');
  let playPage = false;
  if (s.project.id !== project.id || opts.fresh !== false) {
    if (!(await saves.beforeSwitch(flushBlocks))) return useStore.getState().project;
    // The stage still shows the game being left: its picture is asked for before the next one loads.
    void pictureOpenGame().catch(() => undefined);
    const game = opts.fresh === false ? project : { ...project, id: uid('p') };
    if (opts.publish) setFirstPublication(game.id, true);
    if (opts.keep) {
      const before = useStore.getState().project;
      await saveGame(game);
      if (before !== useStore.getState().project) throw new Error('Copy saved. Your current project changed and is still open.');
    }
    // Shared pages already contain the entire playable build. Mount it once
    // in play mode instead of starting a preview and replacing it on a timer.
    playPage = Boolean(opts.play && !opts.look && is3d(game) && game.compiled?.mode === '3d' && game.compiled.page);
    s.setProject(game, { playPage, remixOnEdit: opts.fresh !== false && Boolean(opts.play && game.remixOf) });
    setOpenGameId(game.id);
    if (opts.look && opts.fresh !== false && !opts.keep) draft = { id: game.id };
  }
  // (The editor fades in over Home, with the first question if there is one. A game that has its idea but was
  // never built, left during its questions, is asked them again: opened without them it was a dead, empty game.)
  const now = useStore.getState().project;
  const unbuilt = !now.compiled?.code.length && !now.compiled?.page && hasGameLine(now);
  fade(() => {
    if (useStore.getState().project.id !== now.id) return;
    useStore.getState().closeHome();
    if (opts.share) useStore.getState().setDialog('share');
    if ((opts.play && opts.look) || (!opts.play && unbuilt)) useStore.getState().setLook(true);
  });
  if (opts.play && !opts.look && !playPage) {
    const load = useStore.getState().projectLoads;
    window.setTimeout(() => { if (useStore.getState().projectLoads === load) startGame(); }, 50);
  }
  return useStore.getState().project;
}

/**
 * Makes a game from an idea typed in the editor. In an empty project nobody has put anything in, the
 * project becomes the game: it keeps its place in Your projects, and the name it was given (opening
 * the game as a new one left the empty project behind, as a second "Untitled game"). Anywhere else
 * the game opens next to the one in the editor, which stays as it is.
 */
export async function makeGameHere(idea: Project, makes = true, publish = false): Promise<Project> {
  if (!isBlankProject(useStore.getState().project)) return openGame(idea, { publish, keep: !makes, play: makes, look: makes });
  if (!(await saves.beforeSwitch(flushBlocks))) return useStore.getState().project;
  const open = useStore.getState().project;
  // (If the questions are cancelled, the empty project comes back as it was, name and all.)
  const previous = { project: open, saved: await hasGame(open.id) };
  setFirstPublication(open.id, publish);
  const game = { ...idea, id: open.id, title: open.title.trim() || idea.title };
  // The view transition callback runs later. Only save the new project once it is installed.
  fade(() => {
    const state = useStore.getState();
    if (state.project !== open) return;
    state.setProject(game);
    state.closeHome();
    if (makes) {
      draft = { id: game.id, previous };
      state.setLook(true);
    }
    saves.changed(true);
  });
  setOpenGameId(open.id);
  return game;
}

// Only a draft created in this session may be discarded. A reload or import has no such permission.
let draft: { id: string; previous?: { project: Project; saved: boolean } } | null = null;

export async function cancelNewGame(): Promise<void> {
  const { project, projectLoads } = useStore.getState();
  cancelCompile();
  useStore.getState().setLook(false);
  if (project.compiled?.code.length || project.compiled?.page) return;
  const created = draft;
  draft = null;
  if (!created || created.id !== project.id) {
    // A resumed project stays in the library, including its versions and traces.
    useStore.getState().openHome(true);
    return;
  }
  setFirstPublication(project.id, false);
  if (created.previous) {
    saves.discard();
    await saves.pending();
    if (useStore.getState().projectLoads !== projectLoads) return;
    const { project: original, saved } = created.previous;
    useStore.getState().setProject(original);
    if (saved) {
      saves.changed(true);
      await saveNow();
    } else await deleteGame(original.id).catch(() => undefined);
    return;
  }
  await removeGame(project.id).catch(() => undefined);
  useStore.getState().openHome(true);
}

/** Opens one of My games. */
export async function switchToGame(id: string, share = false): Promise<void> {
  const current = useStore.getState();
  const game = current.project.id === id ? current.project : await loadGame(id);
  if (!game) throw new Error("That game couldn't be opened.");
  await openGame(game, { fresh: false, share });
}

/** A remix is saved before it opens. Its unique project id keeps versions and publication
 * credentials separate. Renaming a finished game must not invalidate its build, and
 * copying an unfinished edit must not mark it as built. */
export async function remixGame(source: Project | string): Promise<void> {
  const current = useStore.getState().project;
  const game = typeof source !== 'string' ? source : source === current.id ? current : await loadGame(source);
  if (!game) throw new Error("That game couldn't be opened.");
  const copy: Project = { ...structuredClone(game), id: uid('p'), title: remixTitle(game.title) };
  if (copy.compiled && copy.compiled.inputHash === inputHash(game)) copy.compiled.inputHash = inputHash(copy);
  const opened = await openGame(copy, { keep: true, fresh: false });
  if (opened.id !== copy.id) return;
  if (typeof source === 'string') {
    const thumb = (await thumbsOf([source]))[source];
    if (thumb) await saveThumb(copy.id, thumb);
  }
  useStore.getState().notify('Remix saved to Your projects.', 'info');
}

/** A copy of one of My games, in My games. Opens it when `open` is set. */
export async function copyGame(id: string, open = false): Promise<Project> {
  const s = useStore.getState();
  let game: Project | null;
  if (s.project.id === id) {
    if (!(await saveNow())) throw new Error('Cannot copy until the current project is saved. Keep this tab open and retry.');
    game = useStore.getState().project;
  } else game = await loadGame(id);
  if (!game) throw new Error("That game couldn't be copied.");
  const copy: Project = { ...structuredClone(game), id: uid('p'), title: `${game.title.trim() || 'Untitled game'} copy` };
  // (Its picture comes with it.)
  const picture = (await thumbsOf([id]).catch(() => ({}) as Record<string, string | null>))[id];
  if (open) {
    const made = await openGame(copy, { keep: true, fresh: false });
    if (made.id !== copy.id) throw new Error('Copy cancelled. Your original is still open.');
    if (picture) await saveThumb(copy.id, picture).catch(() => undefined);
    return made;
  }
  await saveGame(copy);
  if (picture) await saveThumb(copy.id, picture).catch(() => undefined);
  return copy;
}

/** Deletes one of My games. If it is the one in the editor, the newest other game opens there (or an empty one). */
export async function keepConflictCopy() {
  if (useSaveFailure.getState().kind !== 'conflict') return;
  flushBlocks();
  await saves.pending();
  const current = useStore.getState().project;
  const copy = { ...current, id: uid('p'), title: (current.title || 'Untitled game').slice(0, 48) + ' (recovered)' };
  if (copy.compiled && copy.compiled.inputHash === inputHash(current)) copy.compiled = { ...copy.compiled, inputHash: inputHash(copy) };
  await saveGame(copy);
  if (current !== useStore.getState().project) throw new Error('The copy was saved. Your open project has newer edits.');
  useStore.getState().setProject(copy);
  setOpenGameId(copy.id);
  useStore.getState().closeHome();
  useStore.getState().notify('Your edits are in a new private copy.', 'info');
}

export async function removeGame(id: string, card?: GameInfo): Promise<void> {
  const open = useStore.getState().project.id === id;
  const wasDirty = open && saves.unsaved();
  if (open) saves.discard();
  await saves.pending();
  try {
    await deleteGame(id, card);
  } catch (error) {
    if (wasDirty && useStore.getState().project.id === id) saves.changed();
    throw error;
  }
  setFirstPublication(id, false);
  void deleteTraces(id).catch(() => undefined);
  if (!open) return;
  const next = (await listGames().catch(() => []))[0];
  const game = next ? await loadGame(next.id) : null;
  useStore.getState().setProject(game ?? blankProject());
  setOpenGameId(useStore.getState().project.id);
}

/**
 * Downloads the open game's build history, for debugging: every build traced (each request's prompts
 * and whole reply, timings, tokens, cost, errors, events, and the errors in play after it), oldest
 * first, with its versions. Nothing in it is a key.
 */
export async function downloadBuildHistory(): Promise<void> {
  const game = useStore.getState().project;
  const [versions, traces] = await Promise.all([listVersions(game.id), gameTraces(game.id)]);
  const history = {
    amble: 'build-history',
    exported: new Date().toISOString(),
    game: { id: game.id, title: game.title, mode: game.mode ?? '2d' },
    versions: versions.map(({ id, at, words, aim, trace }) => ({ id, at: new Date(at).toISOString(), words, ...(aim ? { aim } : {}), ...(trace ? { trace } : {}) })),
    traces,
  };
  downloadBlob(new Blob([JSON.stringify(history, null, 1)], { type: 'application/json' }), `${safeFilename(game.title)}-build-history.json`);
}

