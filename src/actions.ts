import type { Expansion } from './compiler/expansion';
import { declinedExpansion } from './project/expansions';
import { activeWarnings } from './project/problems';
import { track } from './telemetry';
import { hasBuild } from './project/world';
import { publishFirst } from './hub/visibility';
import { compileNeedsRequest, compileProject, inputHash, NO_ACCOUNT, piecesToWrite, WORLD_AIM, type BuildPreview, type CompileOptions } from './compiler/compile';
import { startersGuide } from './compiler/starters';
import { pageBrief, writeAhead } from './compiler/pageBuild';
import { pageNotes, type Ahead } from './compiler/page';
import { drawModels } from './player/modelFrame';
import { modelKey } from './player/pageFrame';
import { projectFreedom } from './compiler/codegen';
import { changeLine, isDisabled, oneLine, topBlocks } from './compiler/serialize';
import { AiError, effectiveSettings, resolveTransport } from './compiler/openai';
import { harness } from './compiler/harness';
import { askFirst, askPlayer } from './asking';
import { beginTrace, endTrace, traceEvent } from './project/traces';
import { cancelCodexLogin, fetchCodexStatus, startCodexLogin } from './compiler/chatgpt';
import type { CodexStatus } from './compiler/codexTypes';
import { buildRunPackage, packageKey } from './player/package';
import type { PlayerHost } from './player/host';
import { findTarget, useStore } from './store';
import { hashString, uniqueName } from './project/ids';
import { block, workspace, type JsonBlock } from './project/defaults';
import { applyDial, projectDial, projectStyle, withBlockBelow, withoutFailedWish, withStyle } from './project/controls';
import { gameMap, is3d } from './project/gameMap';
import { pickFile } from './project/importers';
import { readProjectFile } from './project/persistence';
import { applyRename, deleteVariableDeclaration, renameScope, renameVariableDeclaration, type RenameChange } from './blocks/menus';
import type { Dial, MenuKind } from './blocks/spec';
import type { CompiledAsset, CompiledGame, CostumeAsset, Project, SoundAsset, SpriteTarget, WorldMode } from './project/types';

// -----------------------------------------------------------------------------
// The stage player
// -----------------------------------------------------------------------------

let player: PlayerHost | null = null;

export function registerPlayer(host: PlayerHost | null): void {
  player = host;
  lastPreviewKey = '';
  if (!host) return;
  const { project, playPageOnLoad } = useStore.getState();
  // This host belongs to the new project. An old build still winding down
  // cannot gate playback of the page we already have.
  if (playPageOnLoad) runGame();
  else previewProject(project);
}

export function getPlayer(): PlayerHost | null {
  return player;
}

/**
 * Green flag: runs the blocks as they are now. Changed blocks are built first: exact blocks
 * instantly, and new words with a compile request. While words are already being built (quietly,
 * after typing), the game starts as soon as they are done.
 */
export function startGame(): void {
  // (A new game's first questions, 2D or 3D and its look, are still open: their answer is what starts it.)
  if (useStore.getState().look) return;
  // Blocks changed in the last moment reach the project first (the editor saves them a little after each edit).
  flushBlocks();
  if (controller) {
    playWhenBuilt = true;
    useStore.getState().setCompile({ forPlay: true });
    return;
  }
  const s = useStore.getState();
  // Words still waiting for an account build as soon as there may be one.
  if (needsCompile(s.project) || (compileNeedsRequest(s.project) && !s.needsAccount)) {
    void compile(undefined, { fromFlag: true });
    return;
  }
  runGame();
}

// A fullscreen session is playback only. A stale compiler cache or runtime
// error must never start a model request from the player.
let inFullscreen = false;
export function setPlaybackOnly(value: boolean) {
  inFullscreen = value;
  if (value && selfFixTimer) {
    clearTimeout(selfFixTimer);
    selfFixTimer = null;
  }
}

export function replayBuiltGame() {
  const { project } = useStore.getState();
  if (!controller && hasBuild(project) && project.compiled?.mode === project.mode) runGame();
}

/** Runs the compiled game from a fresh start. */
function runGame(): void {
  const { project, clearRunOutput } = useStore.getState();
  clearRunOutput();
  lastPreviewKey = packageKey(project);
  player?.load(buildRunPackage(project), true);
  // The game takes the keys, unless someone is typing (an answer to a question, a block's words).
  if (!isTyping()) player?.focus();
}

function isTyping(): boolean {
  const el = document.activeElement as HTMLElement | null;
  return Boolean(el && (el.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName)));
}

/** A page written ahead whose request is still being set up (the way to the model is looked up first). */
function lateAhead(starting: Promise<Ahead | null>): Ahead {
  let real: Ahead | null = null;
  let stopped = false;
  let failed = false;
  void starting.then(
    (a) => {
      real = a;
      failed = !a;
      if (stopped) a?.stop();
    },
    () => (failed = true),
  );
  return {
    page: starting.then((a) => (a ? a.page : null)).catch(() => null),
    written: () => real?.written() ?? 0,
    finished: () => failed || Boolean(real?.finished()),
    stop: () => {
      stopped = true;
      real?.stop();
    },
  };
}

/** Stop: stops the game, and a build the flag asked for (a quiet build carries on, without starting the game). */
export function stopGame(): void {
  playWhenBuilt = false;
  if (controller && !quietBuild) controller.abort();
  else useStore.getState().setCompile({ forPlay: false });
  player?.stop();
}

let lastPreviewKey = '';

/** Shows the current project on the stage without running it (skipped when nothing visible changed). */
export function previewProject(project: Project, force = false): void {
  // A change of world can leave the previous build attached until the new one passes its trial.
  // Never send that build's costumes to the other runtime.
  if (project.compiled && project.compiled.mode !== project.mode) return;
  const key = packageKey(project);
  if (!force && key === lastPreviewKey) return;
  lastPreviewKey = key;
  player?.load(buildRunPackage(project), false);
}

/** A sprite was dragged on the stage: it starts there from now on (the stage already shows it there). */
export function moveSpriteFromStage(name: string, x: number, y: number): void {
  const store = useStore.getState();
  const own = store.project.sprites.find((s) => s.name === name);
  const compiled = own ? null : store.project.compiled?.sprites.find((s) => s.name === name);
  if (!own && !compiled) return;
  store.update((p) => {
    const s = own ? p.sprites.find((t) => t.id === own.id) : p.compiled?.sprites.find((t) => t.id === compiled!.id);
    if (!s) return;
    s.x = x;
    s.y = y;
  });
  lastPreviewKey = packageKey(useStore.getState().project);
  // Like Scratch, the sprite you drag becomes the one you edit.
  store.select((own ?? compiled)!.id);
}

// -----------------------------------------------------------------------------
// Compiling
// -----------------------------------------------------------------------------

let controller: AbortController | null = null;
/** The build running now started by itself after typing (it updates the stage but doesn't start the game). */
let quietBuild = false;
/** The flag was pressed during a quiet build: start the game when it is done. */
let playWhenBuilt = false;
let accountTimer: number | null = null;

useStore.subscribe((s, prev) => {
  // Opening another project stops a build of the one before.
  if (s.projectLoads !== prev.projectLoads) {
    lastWish = null;
    controller?.abort();
  }
  // A new key or sign-in: words that were waiting for one build quietly.
  if (prev.needsAccount && !s.needsAccount) {
    if (accountTimer !== null) window.clearTimeout(accountTimer);
    accountTimer = window.setTimeout(() => {
      accountTimer = null;
      buildQuietly();
    }, 1500);
  }
});

/** The idea a build is about to make a whole new game from (its game: line), or null. */
function newGameIdea(project: Project, building: Array<{ targetId: string; words: string }>, fresh: boolean): string | null {
  if (projectFreedom(project) === 'just what I say') return null;
  if (!fresh && project.compiled?.assets.length) return null;
  const line = topBlocks(project.stage.blocks).find((b) => b.type === 'br_game' && !isDisabled(b));
  const words = oneLine(line?.fields?.WHAT);
  return words && building.some((b) => b.targetId === project.stage.id && b.words === words) ? words : null;
}

/** Would the next build write the whole game again (its game: line), not just some words? */
function wholeGamePending(project: Project): boolean {
  const line = topBlocks(project.stage.blocks).find((b) => b.type === 'br_game' && !isDisabled(b));
  const words = oneLine(line?.fields?.WHAT);
  return Boolean(words) && compileNeedsRequest(project) && piecesToWrite(project, false).some((b) => b.targetId === project.stage.id && b.words === words);
}

/** A build that wrote something new: what the game was before, and what made the change. */
export interface Built {
  before: Project;
  words: string;
  aim?: string;
  /** A picture of the stage as it was before the change (taken as it was typed). */
  beforePicture?: Promise<string | null>;
  /** The build's trace (src/project/traces.ts), kept with the version it made. */
  trace?: string;
}
const builtListeners = new Set<(b: Built) => void>();
/** Hears every build that wrote something new (src/games.ts keeps each as a version). */
export function onBuilt(fn: (b: Built) => void): () => void {
  builtListeners.add(fn);
  return () => void builtListeners.delete(fn);
}

/** The last change typed: its rule's words, the author's words, the character it was aimed at, and the game before it. */
let lastWish: { rule: string; words: string; aim?: string; aimAt?: string; before: Project; picture?: Promise<string | null>; /** A change typed in the change bar: if it doesn't build, its rule is taken back out. */ undoBlockId?: string } | null = null;

/** What made this build, in a few words: the change typed, the idea, or the blocks' words. */
function buildWords(building: Array<{ targetId: string; words: string }>, idea: string | null): { words: string; aim?: string; aimAt?: string; before?: Project; picture?: Promise<string | null> } {
  const wish = lastWish && building.some((b) => b.words.includes(lastWish!.rule)) ? lastWish : null;
  if (wish) return { words: wish.words, aim: wish.aim, aimAt: wish.aimAt, before: wish.before, picture: wish.picture };
  if (idea) return { words: idea };
  const words = building.map((b) => b.words.trim()).filter(Boolean);
  return { words: words.length ? words.slice(0, 2).join('; ') + (words.length > 2 ? '…' : '') : 'A change' };
}

export function needsCompile(project: Project): boolean {
  return !project.compiled || project.compiled.inputHash !== inputHash(project);
}

/**
 * Compiles the blocks into the game and starts it. Exact blocks compile instantly; words that
 * are new (or, with `fixProblems`, the words of sprites that had problems) are sent in a compile
 * request, which may also rewrite other words to fit. `fresh` starts over: every word is written
 * again and the compiled art is made again, so it can come out different.
 */
export async function compile(fixProblems?: string[], opts: { fromFlag?: boolean; fresh?: boolean; quiet?: boolean; play?: boolean } = {}): Promise<void> {
  if (controller) return;
  flushBlocks();
  const store = useStore.getState();
  const project = store.project;
  controller = new AbortController();
  const loads = store.projectLoads;
  quietBuild = Boolean(opts.quiet);
  playWhenBuilt = !opts.quiet && opts.play !== false;
  // Instant compiles don't show progress: the game just starts.
  const instant = !fixProblems?.length && !opts.fresh && !compileNeedsRequest(project);
  const building = instant ? [] : piecesToWrite(project, Boolean(opts.fresh || fixProblems?.length));
  store.setCompile({
    status: instant ? 'idle' : 'running',
    progress: instant ? null : { stage: 'preparing', message: 'Reading your blocks' },
    error: null,
    building,
    forPlay: playWhenBuilt,
    failed: [],
  });
  // Every build that asks the model anything is traced in full and kept with the game's history (never the key).
  const { settings } = store;
  const traceId = instant
    ? null
    : beginTrace({
        gameId: project.id,
        title: project.title,
        words: building.map((b) => b.words),
        mode: project.mode ?? '2d',
        settings: { model: settings.model, reasoningEffort: settings.reasoningEffort, assetModel: settings.assetModel, artMode: settings.artMode, via: settings.useChatGpt ? 'chatgpt' : settings.apiKey ? 'own key' : 'server' },
        harness: harness(),
        options: { fresh: Boolean(opts.fresh), quiet: Boolean(opts.quiet), fromFlag: Boolean(opts.fromFlag), fix: fixProblems ?? [] },
      });
  // Correlate edits and retries of one game without sending titles or source.
  if (traceId) {
    const firstBuild = !project.compiled;
    const action = is3d(project) ? (firstBuild ? 'new-3d' : 'edit-3d') : (firstBuild ? 'new-2d' : 'edit-2d');
    track(action, parseInt(hashString('project:' + project.id), 16), true, undefined, traceId);
  }
  /** After this build: the flag was pressed for blocks that changed while it ran, so build those and play. */
  let playAgain = false;
  let editedDuringBuild = false;
  /** Something to note in the trace once the game is built. */
  let afterBuild: (() => void) | null = null;
  // A whole new game from an idea: the author is asked a few open questions first, and the game is
  // written with their answers (or, without askFirst, asked about its look while it is written).
  const idea = !instant && !opts.quiet && harness().ask ? newGameIdea(project, building, Boolean(opts.fresh)) : null;
  // Made again (a new kind of world, "Build everything again"): the answers given the first time still stand.
  const kept = idea && project.asked?.idea === idea ? project.asked.answers : undefined;
  const first = Boolean(idea && harness().askFirst && kept === undefined);
  let answers: string | undefined = kept || undefined;
  /** What was drawn while the author answered (starters.ts), for the build that follows. */
  let starters: CompileOptions['starters'];
  /** A 3D game's page, being written since the questions went up (pageBuild.ts). */
  let ahead: Ahead | undefined;
  const modelSignal = controller.signal;
  // Coalesce incoming registrations. At most one WebGL preview runs at once.
  let queuedModels = '';
  let drawing = false;
  const streamModels = async (page: string) => {
    queuedModels = page;
    if (drawing) return;
    drawing = true;
    try {
      while (queuedModels && !modelSignal.aborted) {
        const prefix = queuedModels;
        queuedModels = '';
        const pictures = await drawModels(prefix, modelSignal, 4500);
        const current = useStore.getState();
        if (modelSignal.aborted || controller?.signal !== modelSignal || current.projectLoads !== loads || current.compile.status !== 'running') return;
        if (!current.project.compiled?.page && Object.keys(pictures).length) {
          current.setModels(project.id, { ...current.models.pictures, ...pictures });
        }
      }
    } finally { drawing = false; }
  };
  if (first) {
    const mode = project.mode === '3d' ? '3d' : '2d';
    const waiting = { stage: 'preparing' as const, message: 'Waiting for your answers' };
    store.setCompile({ progress: waiting });
    // The first drawings show on the map as they are drawn, behind the questions.
    let seed: NonNullable<CompileOptions['starters']>['seed'];
    try {
      const asked = await askFirst(idea!, store.settings, controller.signal, {
        mode,
        style: projectStyle(project),
        // A 3D game starts being written the moment its questions are up: from the idea alone, with the answers added after.
        onQuestions: (questions) => {
          if (!harness().writeAhead || !is3d(project) || ahead) return;
          const preview: BuildPreview = { drawings: [], cast: [], notes: [] };
          const show = () => {
            seed = { cast: [...(preview.cast ?? [])], drawings: [...preview.drawings], notes: [...(preview.notes ?? [])] };
            if (useStore.getState().compile.status === 'running' && useStore.getState().projectLoads === loads) useStore.getState().setCompile({ progress: { ...waiting, preview: { ...preview, ...seed } } });
          };
          const draw = (sketch: BuildPreview['drawings'][number]) => {
            preview.drawings = [...preview.drawings.filter((d) => d.target !== sketch.target), sketch];
            show();
          };
          const signal = controller!.signal;
          ahead = lateAhead(
            (async () => {
              const t = await resolveTransport(store.settings);
              if (!t) return null;
              traceEvent('writing ahead', questions.map((q) => q.ask));
              const writing = writeAhead({
                idea: idea!,
                ...pageBrief(project),
                questions: questions.map((q) => q.ask),
                transport: t,
                settings: effectiveSettings(store.settings, t),
                signal,
                watch: {
                  models: streamModels,
                  title: (title) => void ((preview.title = title), show()),
                  game: (info) => {
                    const notes = pageNotes({ title: '', ...info });
                    preview.notes = notes;
                    preview.cast = info.characters.map((c) => ({ name: c.name, description: c.role, x: 0, y: 0 }));
                    show();
                  },
                },
              });
              // Written before the answers are in: its characters' own 3D models go straight onto the map.
              void writing.page.then(async (page) => {
                if (!page || signal.aborted) return;
                const pictures = await drawModels(page, signal);
                const current = useStore.getState();
                if (signal.aborted || current.projectLoads !== loads || current.compile.status !== 'running' || !Object.keys(pictures).length) return;
                for (const c of preview.cast ?? []) {
                  const url = pictures[modelKey(c.name)];
                  if (url) draw({ target: c.name, name: 'portrait', kind: 'costume', svg: '', url, done: true });
                }
                // Only seed an unbuilt game's portraits. A late draft must never replace the finished page.
                if (!current.project.compiled?.page) current.setModels(project.id, pictures);
              });
              return writing;
            })(),
          );
        },
        onSketches: (names, sketches) => {
          const place = names.find((s) => s.kind === 'scenery');
          seed = {
            cast: names.filter((s) => s.kind === 'character').map((s) => ({ name: s.name, description: s.looks, x: 0, y: 0 })),
            drawings: sketches,
            ...(place ? { notes: [{ name: 'World', role: 'the world', does: [], meets: [] }] } : {}),
          };
          if (useStore.getState().compile.status === 'running' && useStore.getState().projectLoads === loads) useStore.getState().setCompile({ progress: { ...waiting, preview: { ...seed, drawings: [...sketches] } } });
        },
      });
      answers = asked.answers || undefined;
      // What the page written ahead has shown of itself stays on the map while the answers are added.
      if (ahead && seed) starters = { guide: '', take: () => null, seed };
      if (asked.starters) {
        const drawn = asked.starters;
        starters = { guide: startersGuide(drawn.list, mode), take: (job) => drawn.take(job), seed };
        traceEvent('starters', drawn.list);
        afterBuild = () => traceEvent('starters used', drawn.used());
      }
    } catch {
      // Stopped while asking: nothing was built.
      endTrace('cancelled', 'Stopped while answering the questions');
      controller = null;
      quietBuild = false;
      useStore.getState().setCompile({ status: 'idle', progress: null, building: [], forPlay: false });
      return;
    }
    if (useStore.getState().projectLoads !== loads) {
      endTrace('cancelled', 'Another game was opened');
      controller = null;
      return;
    }
    traceEvent('answers', answers ?? '(none)');
    // Kept with the game: making it again doesn't ask again.
    useStore.getState().update((p) => void (p.asked = { idea: idea!, answers: answers ?? '' }));
    useStore.getState().setCompile({ progress: { stage: 'thinking', message: 'Thinking up your game', ...(starters?.seed ? { preview: { ...starters.seed, drawings: [...(starters.seed.drawings ?? [])] } } : {}) } });
  }
  // (The older way of asking, with choices while the game is written, is for builds that ask nothing first: a game made again keeps its answers and asks nothing.)
  const picks = idea && !first && kept === undefined ? askPlayer(idea, store.settings, controller.signal) : undefined;
  const made = instant ? null : buildWords(building, idea);
  const wish = lastWish && made?.before === lastWish.before ? lastWish : null;
  if (wish) lastWish = null;
  let proposed: Expansion | undefined;
  const done = (compiled: CompiledGame, wrote = true) => {
    if (wrote && controller?.signal.aborted) throw new DOMException('Stopped', 'AbortError');
    // Another project was opened meanwhile: this build was for the one before.
    if (useStore.getState().projectLoads !== loads) return;
    useStore.getState().update((p) => {
      p.compiled = compiled;
    });
    useStore.getState().setCompile({ status: 'done', progress: null, building: [], forPlay: false });
    afterBuild?.();
    traceEvent('built', { title: compiled.title, sprites: compiled.sprites.map((x) => x.name), assets: compiled.assets.length, warnings: compiled.warnings ?? [], revised: compiled.revised ?? [], wrote });
    if (made && wrote) for (const fn of builtListeners) fn({ words: made.words, aim: made.aim, before: made.before ?? project, beforePicture: made.picture, ...(traceId ? { trace: traceId } : {}) });
    const revised = compiled.revised ?? [];
    if (revised.length) useStore.getState().notify('A few other things changed to fit.');
    // A quiet build only shows the new version on the stage, unless the flag was pressed meanwhile.
    // Blocks may have changed while it ran: then the flag builds those first, instead of playing the old ones.
    flushBlocks();
    editedDuringBuild = needsCompile(useStore.getState().project);
    if (playWhenBuilt && editedDuringBuild) playAgain = true;
    else if (playWhenBuilt) runGame();
    else if (useStore.getState().run.state !== 'running') previewProject(useStore.getState().project, true);
    if (!editedDuringBuild) {
      const built = useStore.getState().project;
      if (wrote && proposed && useStore.getState().projectLoads === loads && !declinedExpansion(built.id, proposed)) {
        useStore.getState().setExpansion(proposed);
      }
      void publishFirst(built, async () => {
        const picture = await player?.cover();
        return useStore.getState().project.id === built.id ? picture ?? null : null;
      }).catch(err => useStore.getState().notify('Could not publish. Use Share to retry. ' + err.message, 'error'));
    }
    playWhenBuilt = false;
  };
  const stages = new Set<string>();
  try {
    done(
      await compileProject(project, {
        settings: store.settings,
        signal: controller.signal,
        fixProblems,
        fresh: opts.fresh,
        picks,
        answers,
        starters,
        ahead,
        onExpansion: wish && !wish.aim ? kind => { proposed = kind; } : undefined,
        onModels: is3d(project) ? streamModels : undefined,
        aim: made?.aimAt,
        onProgress: instant
          ? undefined
          : (progress) => {
              // Each stage goes in the trace when it first starts (writing and drawing take turns reporting).
              if (!stages.has(progress.stage)) {
                stages.add(progress.stage);
                traceEvent('stage', progress.message ? `${progress.stage}: ${progress.message}` : progress.stage);
              }
              useStore.getState().setCompile({ progress });
            },
      }),
    );
  } catch (err) {
    const s = useStore.getState();
    const stopped = Boolean(controller?.signal.aborted);
    endTrace(stopped ? 'cancelled' : 'error', stopped ? 'Stopped' : err instanceof Error ? `${err.message}${err instanceof AiError && err.code ? ` [${err.code}]` : ''}` : String(err));
    // The build is over: whatever of it is still being asked for (drawings begun early) is stopped with it.
    if (!stopped) controller?.abort();
    if (stopped) {
      s.setCompile({ status: 'idle', progress: null, building: [], forPlay: false });
    } else if (err instanceof AiError && err.code === NO_ACCOUNT) {
      // Words wait for an account (their blocks say so); the flag still plays everything else.
      s.setNeedsAccount(true);
      if (opts.quiet && !playWhenBuilt) s.setCompile({ status: 'idle', progress: null, building: [], forPlay: false });
      else done(await compileProject(project, { settings: s.settings, offline: true }), false);
    } else if (opts.quiet && !playWhenBuilt) {
      // Building after typing never interrupts: problems show when the flag builds again.
      console.warn('Building in the background stopped:', err);
      s.setCompile({ status: 'idle', progress: null, building: [], forPlay: false });
    } else {
      // The failure shows on the blocks that were building, and next to the flag; nothing pops open.
      // (Without any address in it: a provider's message may point at its own settings pages.)
      const message = (err instanceof Error ? err.message : String(err)).replace(/\s*(?:Manage it using\s*)?https?:\/\/\S+/gi, '').trim();
      s.setCompile({ status: 'error', progress: null, error: message, building: [], forPlay: false, failed: building });
      // A change that didn't build is taken back out, so the game that was there still plays (the flag would otherwise build the change again, every time).
      const undo = wish?.undoBlockId;
      if (undo && s.projectLoads === loads && s.project.compiled?.code.length && live?.targetId() !== s.project.stage.id) {
        s.update((p) => void (p.stage.blocks = withoutFailedWish(p.stage.blocks, undo, wish.rule)));
      }
    }
  } finally {
    endTrace('done');
    controller = null;
    quietBuild = false;
    // The questions go with the build, and so do the words it was building.
    if (useStore.getState().ask) useStore.getState().setAsk(null);
    if (useStore.getState().wish) useStore.getState().setWish(null);
  }
  if (playAgain) startGame();
  // Words typed while this build ran build quietly too (after a successful build only, so a failing one doesn't repeat).
  // Only if there are some now: a drawing deleted after the build waits for the flag, as it always does.
  // A piece still missing after repair also needs a request. Never retry that same input in a loop.
  else if (editedDuringBuild && useStore.getState().compile.status === 'done' && useStore.getState().projectLoads === loads && compileNeedsRequest(useStore.getState().project)) scheduleQuietBuild();
}

let quietTimer: number | null = null;

/**
 * Builds new words quietly in a moment, if there are any by then. Not a whole game (the dial or the
 * art style moved meanwhile): that is a full, paid rebuild, and waits for the flag.
 */
function scheduleQuietBuild(): void {
  if (quietTimer !== null) window.clearTimeout(quietTimer);
  quietTimer = window.setTimeout(() => {
    quietTimer = null;
    if (!wholeGamePending(useStore.getState().project)) buildQuietly();
  }, 1200);
}

/** Builds what changed without starting the game (e.g. to export it), and returns the project as built. */
export async function buildNow(action: 'exported' | 'shared' = 'exported'): Promise<Project> {
  flushBlocks();
  const loads = useStore.getState().projectLoads;
  const checkProject = () => {
    if (useStore.getState().projectLoads !== loads) throw new Error(`The open game changed, so it wasn't ${action}.`);
  };
  while (controller) {
    await new Promise((r) => window.setTimeout(r, 100));
    checkProject();
  }
  const s = useStore.getState();
  if (needsCompile(s.project) || (compileNeedsRequest(s.project) && !s.needsAccount)) await compile(undefined, { play: false });
  checkProject();
  const after = useStore.getState();
  // Exporting a game that didn't build would quietly ship the last version (or nothing).
  if (after.compile.status === 'error') throw new Error(`The game didn't build, so it wasn't ${action}: ${after.compile.error ?? 'unknown problem'}`);
  if (needsCompile(after.project) || compileNeedsRequest(after.project)) throw new Error(`The game didn't finish building, so it wasn't ${action}. Try again.`);
  return after.project;
}

export function cancelCompile(): void {
  controller?.abort();
}

/**
 * Builds new words quietly once the student has finished typing them, so the flag usually has nothing
 * left to wait for. Nothing happens without new words, during another build, or without an account.
 */
export function buildQuietly(): void {
  const s = useStore.getState();
  if (controller || s.needsAccount || !compileNeedsRequest(s.project)) return;
  void compile(undefined, { quiet: true });
}

/** "Fix": compiles the words again, with the problems from the last run. */
export function fixProblems(): void {
  track('repair');
  const { run, project } = useStore.getState();
  const problems = run.errors.map(
    (e) => `${e.target ? `${e.target}` : 'Game'}${e.script ? ` (${e.script})` : ''}: ${e.message}${e.line ? ` [line ${e.line}]` : ''}`,
  );
  problems.push(...activeWarnings(project.compiled?.warnings, run.logs));
  if (problems.length) void compile([...new Set(problems)].slice(0, 30));
}

/** A 3D game is put right by itself this many times per visit; after that, the warning button and its Fix are the way. */
const SELF_FIXES = 2;
const selfFixed = new Map<string, number>();
let selfFixTimer: ReturnType<typeof setTimeout> | null = null;

/**
 * A 3D game (a page) reported an error while it was being played. It was tried before it was handed
 * over (pageBuild.ts), but a trial can't reach everything: so the first errors of a game are sent
 * to be fixed without anyone asking, a moment after they happen (others often follow at once), and
 * the game starts again mended.
 */
export function gameWentWrong(): void {
  const s = useStore.getState();
  const id = s.project.id;
  if (inFullscreen) { track('repair-skipped'); return; }
  if (s.home || selfFixTimer || controller || s.needsAccount || !is3d(s.project) || !s.project.compiled?.page) return;
  if ((selfFixed.get(id) ?? 0) >= SELF_FIXES) return;
  const source = s.project.compiled.page;
  const firstError = s.run.errors[0];
  selfFixTimer = setTimeout(() => {
    selfFixTimer = null;
    const now = useStore.getState();
    if (controller || inFullscreen || now.home || now.run.state !== 'running' || now.project.id !== id || !firstError || now.run.errors[0] !== firstError || now.project.compiled?.page !== source) return;
    track('auto-repair', (selfFixed.get(id) ?? 0) + 1, true);
    selfFixed.set(id, (selfFixed.get(id) ?? 0) + 1);
    fixProblems();
  }, 700);
}

// -----------------------------------------------------------------------------
// Sign in with ChatGPT (through Codex, when Amble runs on your computer)
// -----------------------------------------------------------------------------

/** Re-reads whether Codex is installed here and how it's signed in (null on static hosting). */
export async function refreshChatGpt(): Promise<CodexStatus | null> {
  const status = await fetchCodexStatus();
  useStore.getState().setCodex(status);
  return status;
}

let loginPoll: number | null = null;

function stopLoginPoll(): void {
  if (loginPoll !== null) window.clearInterval(loginPoll);
  loginPoll = null;
}

function signedIn(): void {
  const { setSettings, notify } = useStore.getState();
  setSettings({ useChatGpt: true });
  notify('Signed in. Blocks in your own words build now.');
}

/**
 * Uses Codex's ChatGPT sign-in if it already has one; otherwise runs `codex login`, which opens
 * the ChatGPT sign-in page, and waits for it to finish.
 */
export async function signInWithChatGpt(): Promise<void> {
  const { notify, setDialog, setCodex } = useStore.getState();
  try {
    const status = await refreshChatGpt();
    if (!status) {
      notify('Signing in with ChatGPT works when Amble runs on your computer (npm run dev).', 'error');
      return;
    }
    if (!status.installed) {
      setDialog('settings');
      return;
    }
    if (status.auth === 'chatgpt') {
      signedIn();
      return;
    }
    const started = await startCodexLogin();
    setCodex(started);
    if (started.login.error) {
      notify(started.login.error, 'error');
      return;
    }
    setDialog('settings');
    stopLoginPoll();
    loginPoll = window.setInterval(() => {
      void refreshChatGpt().then((s) => {
        if (!s) return stopLoginPoll();
        if (s.auth === 'chatgpt') {
          stopLoginPoll();
          signedIn();
        } else if (!s.login.pending) {
          stopLoginPoll();
          if (s.login.error) notify(`Signing in didn't finish: ${s.login.error}`, 'error');
        }
      });
    }, 1500);
  } catch (err) {
    notify(`Couldn't start signing in: ${(err as Error).message}`, 'error');
  }
}

export async function cancelChatGptSignIn(): Promise<void> {
  stopLoginPoll();
  try {
    useStore.getState().setCodex(await cancelCodexLogin());
  } catch {
    await refreshChatGpt();
  }
}

/** Stops using the ChatGPT sign-in. Codex itself stays signed in on this computer. */
export function signOutOfChatGpt(): void {
  const { setSettings, notify } = useStore.getState();
  setSettings({ useChatGpt: false });
  notify('Signed out. Amble will use an API key if you add one.');
}

// -----------------------------------------------------------------------------
// Compiled assets
// -----------------------------------------------------------------------------

function stripCompiled(asset: CompiledAsset): CostumeAsset | SoundAsset {
  const { targetId: _t, targetName: _n, request, ...rest } = asset;
  void _t;
  void _n;
  return { ...rest, description: rest.description ?? request } as CostumeAsset | SoundAsset;
}

/** Moves a compiled asset into the author's own assets. */
export function keepCompiledAsset(assetId: string): void {
  const { update, notify } = useStore.getState();
  update((p) => {
    const compiled = p.compiled;
    if (!compiled) return;
    const asset = compiled.assets.find((a) => a.id === assetId);
    if (!asset) return;
    const target = p.stage.id === asset.targetId ? p.stage : p.sprites.find((s) => s.id === asset.targetId);
    if (!target) return;
    const own = stripCompiled(asset);
    if (own.kind === 'sound') {
      own.name = uniqueName(own.name, target.sounds.map((s) => s.name));
      target.sounds.push(own);
    } else {
      own.name = uniqueName(own.name, target.costumes.map((c) => c.name));
      target.costumes.push(own);
    }
    compiled.assets = compiled.assets.filter((a) => a.id !== assetId);
  });
  notify('Kept. It is now one of your assets.');
}

/** Deletes a compiled asset. The code may still use it, so the next build makes a new one. */
export function deleteCompiledAsset(assetId: string): void {
  useStore.getState().update((p) => {
    const compiled = p.compiled;
    const asset = compiled?.assets.find((a) => a.id === assetId);
    if (!compiled || !asset) return;
    compiled.assets = compiled.assets.filter((a) => a.id !== assetId);
    const kind = asset.kind === 'sound' ? 'sound' : asset.targetId === p.stage.id ? 'backdrop' : 'costume';
    const size = asset.kind === 'image' ? { width: Math.round(asset.width / (asset.resolution || 1)), height: Math.round(asset.height / (asset.resolution || 1)) } : { width: 0, height: 0 };
    compiled.remake = [...(compiled.remake ?? []).filter((r) => !(r.targetId === asset.targetId && r.kind === kind && r.name === asset.name)), { targetId: asset.targetId, kind, name: asset.name, description: asset.request, ...size }];
  });
}

/** Turns a compiled sprite into one of the author's sprites (keeping its compiled behavior until the next build). */
export function keepCompiledSprite(spriteId: string): void {
  const { update, select, notify } = useStore.getState();
  update((p) => {
    const compiled = p.compiled;
    const s = compiled?.sprites.find((x) => x.id === spriteId);
    if (!compiled || !s) return;
    const assets = compiled.assets.filter((a) => a.targetId === spriteId);
    const sprite: SpriteTarget = {
      id: s.id,
      kind: 'sprite',
      name: uniqueName(s.name, p.sprites.map((x) => x.name)),
      description: s.description,
      costumes: assets.filter((a) => a.kind !== 'sound').map((a) => stripCompiled(a) as CostumeAsset),
      sounds: assets.filter((a) => a.kind === 'sound').map((a) => stripCompiled(a) as SoundAsset),
      currentCostume: 0,
      // What it did becomes a block of its own: an "always:" in its own words, built like any other.
      blocks: workspace(block('ru_always', { RULE: s.description.trim() || `be ${s.name}` })),
      x: s.x,
      y: s.y,
      z: 0,
      size: s.size,
      direction: s.direction,
      visible: s.visible,
      rotationStyle: s.rotationStyle,
    };
    p.sprites.push(sprite);
    compiled.sprites = compiled.sprites.filter((x) => x.id !== spriteId);
    compiled.assets = compiled.assets.filter((a) => a.targetId !== spriteId);
  });
  select(spriteId);
  notify('Kept. What it does is now a block in its code.');
  window.setTimeout(buildQuietly, 300);
}

// -----------------------------------------------------------------------------
// Renaming (blocks follow, like in Scratch)
// -----------------------------------------------------------------------------

/** The block editor, so that renames also reach the blocks on screen. */
export interface LiveBlocks {
  /** Saves the editor's blocks into the project now. */
  flush(): void;
  /** The sprite or stage shown in the editor. */
  targetId(): string | null;
  /** Renames dropdown values in the editor's blocks. */
  renameMenus(kinds: MenuKind[], from: string, to: string): void;
  /** Adds a standalone block to the blocks on screen, below the others. */
  append(block: JsonBlock): void;
  /** Sets a field of the first standalone block of this type on screen (switched-off blocks aside); false when there is none. */
  setField(type: string, field: string, value: string): boolean;
  /** Takes the standalone blocks of this type off the screen (switched-off ones stay). */
  remove(type: string): void;
}

let live: LiveBlocks | null = null;

export function registerLiveBlocks(next: LiveBlocks | null): void {
  live = next;
}

/** Does the project make its game from the game: line (the dial is past "My blocks", and the line has words)? */
export function hasGameLine(project: Project): boolean {
  if (projectFreedom(project) === 'just what I say') return false;
  return topBlocks(project.stage.blocks).some((b) => b.type === 'br_game' && !isDisabled(b) && oneLine(b.fields?.WHAT));
}

/**
 * "Change something": a wish in plain words for a game made from an idea. It becomes a rule: block
 * on the stage (so it stays, can be edited and can be taken away), and the game builds again with
 * it: the compiler sees the whole game it wrote and changes what the wish needs.
 */
export function addWish(words: string, aim: string | null = useStore.getState().aim): void {
  const said = is3d(useStore.getState().project) ? changeLine(words) : words.trim().replace(/\s+/g, ' ');
  if (!said) return;
  flushBlocks();
  const store = useStore.getState();
  // Aimed at a character, the rule says so first: "Fox: run faster each wave" (or "The world: make it night").
  const world = Boolean(aim && gameMap(store.project).some((c) => c.world && c.name === aim));
  const text = aim ? `${world ? 'The world' : aim}: ${said}` : said;
  // The stage as it is now pictures the game before the change (its first version, if it has none yet).
  const picture = store.versions.length ? undefined : (player?.snapshot() ?? undefined);
  const rule = block('ga_rule', { RULE: text });
  lastWish = { rule: text, words: said, ...(aim ? { aim, aimAt: world ? WORLD_AIM : aim } : {}), before: store.project, picture, undoBlockId: rule.id };
  store.setWish({ words: said, aim });
  const stageId = store.project.stage.id;
  if (live?.targetId() === stageId) live.append(rule);
  else store.update((p) => void (p.stage.blocks = withBlockBelow(p.stage.blocks, rule)));
  startGame();
}

/**
 * A change that asks for the other kind of world ("make it 3D"): the game is made again as that,
 * with the change among its rules. The version before stays in its versions.
 */
export function changeWorld(words: string, mode: WorldMode): void {
  const said = words.trim().replace(/\s+/g, ' ');
  if (!said || controller) return;
  flushBlocks();
  const store = useStore.getState();
  const picture = store.versions.length ? undefined : (player?.snapshot() ?? undefined);
  lastWish = { rule: said, words: said, before: store.project, picture };
  store.setAim(null);
  store.setWish({ words: said, aim: null });
  const rule = block('ga_rule', { RULE: said });
  if (live?.targetId() === store.project.stage.id) live.append(rule);
  else store.update((p) => void (p.stage.blocks = withBlockBelow(p.stage.blocks, rule)));
  flushBlocks();
  store.update((p) => {
    p.mode = mode;
    if (mode === '3d') p.engine3d = 1;
    else delete p.engine3d;
  });
  void compile(undefined, { fresh: true });
}

/**
 * The dial: how much of the game Amble makes from the stage's game: line, 0 ("My blocks": nothing)
 * to 4 ("Grand"). The game then needs building, and the green flag builds it: nothing is built
 * here, so moving the dial back before then keeps the game that's there (a whole game takes
 * minutes to make, and the one before is gone when it is done).
 */
export function setDial(dial: Dial): void {
  flushBlocks();
  // Where it already stands (a project from before the dial says it with its imagination: block): nothing changes.
  if (projectDial(useStore.getState().project) === dial) return;
  // The dial replaced the imagination: block: one left from before goes, on screen and in the project.
  live?.remove('br_freedom');
  useStore.getState().update((p) => applyDial(p as Project, dial));
}

/**
 * The style knob: the stage's art style: block gets these words as they are (a preset's, or the
 * author's own), a new block if the stage has none; no words takes the block away. Like the dial,
 * it says what the next build makes: the green flag builds it.
 */
export function setStyle(words: string): void {
  const text = words.trim();
  flushBlocks();
  const store = useStore.getState();
  if (projectStyle(store.project) === text) return;
  if (live?.targetId() !== store.project.stage.id) store.update((p) => void (p.stage.blocks = withStyle(p.stage.blocks, text)));
  // The stage is in the editor: its blocks on screen change (and are saved from there).
  else if (!text) live.remove('br_style');
  else if (!live.setField('br_style', 'STYLE', text)) live.append(block('br_style', { STYLE: text }));
}

/** "Load from your computer": asks for a saved game (a .amble file) and reads it. Null when none was picked. */
export async function pickSavedProject(): Promise<Project | null> {
  const files = await pickFile('.amble,application/json');
  return files.length ? readProjectFile(files[0]) : null;
}

/** Saves the blocks on screen into the project now (the editor otherwise does it a moment after each edit). */
export function flushBlocks(): void {
  live?.flush();
}

/** Applies a rename to the project (with `rename` changing the name itself) and to the blocks on screen. */
function renameWithBlocks(rename: (p: Project) => RenameChange | null): void {
  live?.flush();
  let change: RenameChange | null = null;
  useStore.getState().update((p) => {
    change = rename(p);
    if (change) applyRename(p, change);
  });
  const done = change as RenameChange | null;
  const shown = live?.targetId();
  if (!done || !shown) return;
  const { kinds, targetIds } = renameScope(useStore.getState().project, done);
  if (!targetIds.includes(shown)) return;
  live?.renameMenus(kinds.filter((k) => k !== 'costume' || shown === done.targetId), done.from, done.to);
}

/** Renames a costume (or backdrop); blocks that switch to it follow. */
export function renameCostume(targetId: string, assetId: string, name: string): void {
  const wanted = name.trim();
  if (!wanted) return;
  renameWithBlocks((p) => {
    const t = findTarget(p, targetId);
    const c = t?.costumes.find((x) => x.id === assetId);
    if (!t || !c) return null;
    const next = uniqueName(wanted, t.costumes.filter((x) => x.id !== assetId).map((x) => x.name));
    if (next === c.name) return null;
    const change: RenameChange = { kind: 'costume', targetId, from: c.name, to: next };
    c.name = next;
    return change;
  });
}

/** Renames a sound; blocks that play it follow. */
export function renameSound(targetId: string, assetId: string, name: string): void {
  const wanted = name.trim();
  if (!wanted) return;
  renameWithBlocks((p) => {
    const t = findTarget(p, targetId);
    const snd = t?.sounds.find((x) => x.id === assetId);
    if (!t || !snd) return null;
    const next = uniqueName(wanted, t.sounds.filter((x) => x.id !== assetId).map((x) => x.name));
    if (next === snd.name) return null;
    const change: RenameChange = { kind: 'sound', targetId, from: snd.name, to: next };
    snd.name = next;
    return change;
  });
}

/** Renames a sprite; "create clone of" blocks that name it follow. */
export function renameSprite(spriteId: string, name: string): void {
  const wanted = name.trim();
  if (!wanted) return;
  renameWithBlocks((p) => {
    const sprite = p.sprites.find((x) => x.id === spriteId);
    if (!sprite) return null;
    const next = uniqueName(wanted, p.sprites.filter((x) => x.id !== spriteId).map((x) => x.name));
    if (next === sprite.name) return null;
    const change: RenameChange = { kind: 'sprite', targetId: spriteId, from: sprite.name, to: next };
    sprite.name = next;
    return change;
  });
}

/** Renames a variable (for all sprites, or the edited sprite's own); every block using it follows. */
export function renameVariable(editedTargetId: string | null, from: string, to: string): void {
  if (!to || to === from) return;
  renameWithBlocks((p) => renameVariableDeclaration(p, editedTargetId, from, to));
}

/** Removes a variable's declaration. */
export function deleteVariable(editedTargetId: string | null, name: string): void {
  useStore.getState().update((p) => deleteVariableDeclaration(p, editedTargetId, name));
}
