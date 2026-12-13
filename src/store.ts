import type { Expansion } from './compiler/expansion';
import { current, original } from 'immer';
import { create } from 'zustand';
import { immer } from 'zustand/middleware/immer';
import type { CompileProgress } from './compiler/compile';
import type { AiSettings } from './compiler/openai';
import type { CodexStatus } from './compiler/codexTypes';
import type { PlayerError } from './player/protocol';
import type { CompiledAsset, CompiledSprite, CostumeAsset, Project, SoundAsset, SpriteTarget, Target } from './project/types';
import { loadSettings, saveSettings } from './project/persistence';
import { newProject } from './project/defaults';
import { migrateProject } from './project/migrate';
import type { VersionInfo } from './project/versions';

export type Tab = 'code' | 'costumes' | 'sounds';

const VIEW_KEY = 'amble:view';
/** The main area as it was left in this browser: the map, unless the blocks were open. */
function loadView(): 'map' | 'inside' {
  try {
    // The old blocks view is only for developers and the tests that cover it (amble:blocks = on).
    return import.meta.env.DEV && localStorage.getItem(VIEW_KEY) === 'inside' && localStorage.getItem('amble:blocks') === 'on' ? 'inside' : 'map';
  } catch {
    return 'map';
  }
}
/** Scratch's stage size buttons: the normal stage, or a small one that leaves more room for code. */
export type StageSize = 'small' | 'large';
export type PaletteMode = 'simple' | 'all';
const PALETTE_KEY = 'amble:palette';

function loadPalette(): PaletteMode {
  try {
    return localStorage.getItem(PALETTE_KEY) === 'all' ? 'all' : 'simple';
  } catch {
    return 'simple';
  }
}

export type RunState = 'loading' | 'idle' | 'running' | 'paused' | 'stopped';
export type OutputTab = 'game' | 'problems' | 'console' | 'code';

/** A question shown in a Scratch-style dialog (New Variable, New Message...). */
export interface PromptRequest {
  title: string;
  /** The question: the text field's label, or the message of a confirmation. */
  label: string;
  /** 'prompt' (default) asks for a name; 'confirm' asks yes or no; 'alert' only informs. */
  kind?: 'prompt' | 'confirm' | 'alert';
  defaultValue?: string;
  /** Offer "For all sprites" / "For this sprite only". */
  scope?: boolean;
  /** The main button's text ("OK" by default). */
  confirmLabel?: string;
  /** A destructive action: the main button is red. */
  danger?: boolean;
}

export interface LogEntry {
  id: number;
  level: 'log' | 'warn' | 'error';
  message: string;
}

export interface EditorState {
  project: Project;
  /** Counts whole-project replacements (loading a file, New, examples), so editors reload. */
  projectLoads: number;
  /** Initial stage mode for this whole-project load, never saved in the game. */
  playPageOnLoad: boolean;
  remixOnEdit: boolean;
  selectedId: string;
  tab: Tab;
  stageSize: StageSize;
  /** The block palette: the few blocks most games need, or all of them (kept in this browser). */
  palette: PaletteMode;
  costumeSel: Record<string, string>;
  soundSel: Record<string, string>;
  settings: AiSettings;
  /** ChatGPT sign-in through Codex on this computer; null when unavailable (e.g. GitHub Pages). */
  codex: CodexStatus | null;
  compile: {
    status: 'idle' | 'running' | 'error' | 'done';
    progress: CompileProgress | null;
    error: string | null;
    /** The words being built (shown assembling on their blocks), while a build runs. */
    building: Array<{ targetId: string; words: string }>;
    /** The green flag asked for this build (or for the game once it is built): the flag shows it building. */
    forPlay: boolean;
    /** The words a build that failed was building (the failure shows on their blocks). */
    failed: Array<{ targetId: string; words: string }>;
  };
  /** Words can't build without a sign-in or a key: found on the last try, until the settings or the sign-in change. */
  needsAccount: boolean;
  run: { state: RunState; errors: PlayerError[]; logs: LogEntry[] };
  /** A 3D game's characters as its own models, drawn by its page on the stage: pictures by name (lower case), and the game they are of. */
  models: { game: string; pictures: Record<string, string> };
  dialog: null | 'settings' | 'about' | 'share' | 'account';
  /** Home is shown: a page of its own, in place of the editor (which stays as it is underneath). */
  home: boolean;
  /** Home was opened from the editor (the logo, File > New game), so there may be a project to keep. */
  homeFromEditor: boolean;
  prompt: PromptRequest | null;
  /** The tab shown in the problems dialog ('game' is an old name for 'problems'). */
  outputTab: OutputTab;
  /** The problems dialog (problems, console, compiled code) is open. */
  problemsOpen: boolean;
  /** The Sounds tab's Record Sound dialog is open. */
  recording: boolean;
  /** Edit > Restore: puts back the last deleted sprite, costume, backdrop or sound. */
  restore: { what: 'Sprite' | 'Costume' | 'Backdrop' | 'Sound'; run(): void } | null;
  toast: { id: number; message: string; tone: 'info' | 'error' } | null;
  /** Questions for the player while their game is made from an idea (src/asking.ts). */
  ask: AskState | null;
  /** A new game is waiting to be told what it looks like, before it is built (LookQuestion.tsx). */
  look: boolean;
  /** The open game's versions, newest first (src/project/versions.ts). */
  versions: VersionInfo[];
  /** The version the game is at now (the newest, or one gone back to); null before its first. */
  versionAt: string | null;
  /** The character a change typed now is aimed at (its name), or null for the whole game. */
  aim: string | null;
  /** The main area: the game's map, or inside it (the blocks, costumes and sounds). */
  view: 'map' | 'inside';
  /** The character whose rules and code are open (Look inside), by name. */
  inspect: string | null;
  /** Optional next edit for this build only, outside the saved game. */
  expansion: Expansion | null;
  setExpansion(kind: Expansion | null): void;
  /** The pending change and its target. */
  wish: { words: string; aim: string | null } | null;

  setProject(project: Project, options?: { playPage?: boolean; remixOnEdit?: boolean }): void;
  update(fn: (draft: Project) => void): void;
  select(id: string): void;
  setTab(tab: Tab): void;
  setStageSize(size: StageSize): void;
  setPalette(mode: PaletteMode): void;
  selectCostume(targetId: string, assetId: string): void;
  selectSound(targetId: string, assetId: string): void;
  setSettings(patch: Partial<AiSettings>): void;
  setCodex(status: CodexStatus | null): void;
  setCompile(patch: Partial<EditorState['compile']>): void;
  setNeedsAccount(needs: boolean): void;
  setRunState(state: RunState): void;
  setModels(game: string, pictures: Record<string, string>): void;
  addError(error: PlayerError): void;
  addLog(level: LogEntry['level'], message: string): void;
  clearRunOutput(): void;
  setDialog(dialog: EditorState['dialog']): void;
  /** Shows Home: when a visit starts, or from the editor. */
  openHome(fromEditor: boolean): void;
  /** Back to the editor, as it was. */
  closeHome(): void;
  setPrompt(prompt: PromptRequest | null): void;
  setOutputTab(tab: OutputTab): void;
  setProblemsOpen(open: boolean): void;
  setRestore(restore: EditorState['restore']): void;
  setRecording(open: boolean): void;
  setAsk(ask: AskState | null): void;
  setLook(open: boolean): void;
  setVersions(versions: VersionInfo[], at?: string | null): void;
  setAim(name: string | null): void;
  setView(view: 'map' | 'inside'): void;
  setWish(wish: EditorState['wish']): void;
  setInspect(name: string | null): void;
  notify(message: string, tone?: 'info' | 'error'): void;
}

/** Questions while a game is made: null questions while they are being thought of; an answer per question asked so far (null: "you choose"). */
export interface AskState {
  questions: Array<{ ask: string; choices: string[] }> | null;
  answers: Array<string | null>;
  /** Asked before the game is written: every question gets a written answer, then the build starts. */
  first?: boolean;
  /** The idea being asked about (asked first). */
  idea?: string;
  /** The picks have gone to the art (all answered, skipped, or out of time): the questions go. */
  done: boolean;
}

export function remixTitle(title: string) {
  return ('Remix of ' + (title.trim() || 'Untitled game')).slice(0, 60);
}

let logId = 0;
const initial = newProject();

export const useStore = create<EditorState>()(
  immer((set) => ({
    project: initial,
    projectLoads: 0,
    playPageOnLoad: false,
    remixOnEdit: false,
    selectedId: initial.sprites[0]?.id ?? initial.stage.id,
    tab: 'code',
    stageSize: 'large',
    palette: loadPalette(),
    costumeSel: {},
    soundSel: {},
    settings: loadSettings(),
    codex: null,
    compile: { status: 'idle', progress: null, error: null, building: [], forPlay: false, failed: [] },
    needsAccount: false,
    run: { state: 'loading', errors: [], logs: [] },
    models: { game: '', pictures: {} },
    dialog: null,
    home: false,
    homeFromEditor: false,
    prompt: null,
    outputTab: 'game',
    problemsOpen: false,
    restore: null,
    recording: false,
    toast: null,
    ask: null,
    look: false,
    versions: [],
    versionAt: null,
    aim: null,
    view: loadView(),
    wish: null,
    expansion: null,
    setExpansion: (expansion) => set({ expansion }),
    inspect: null,

    setProject: (project, options) =>
      set((s) => {
        // Projects from older versions of Amble get the current blocks.
        s.project = migrateProject(project);
        s.projectLoads += 1;
        s.remixOnEdit = Boolean(options?.remixOnEdit);
        s.playPageOnLoad = Boolean(options?.playPage && s.project.compiled?.page);
        s.expansion = null;
        s.models = { game: '', pictures: {} };
        s.look = false;
        s.selectedId = project.sprites[0]?.id ?? project.stage.id;
        s.costumeSel = {};
        s.soundSel = {};
        s.compile = { status: 'idle', progress: null, error: null, building: [], forPlay: false, failed: [] };
        s.run.errors = [];
        s.run.logs = [];
        s.restore = null;
        s.aim = null;
        s.inspect = null;
      }),
    update: (fn) =>
      set((s) => {
        fn(s.project as Project);
        // Opening a shared game already allocated a private id. Playing,
        // refreshing its build and no-op editor syncs are not creator edits.
        if (s.remixOnEdit) {
          const before = original(s.project)!;
          const after = current(s.project);
          if (Object.keys(after).some(k => k !== 'compiled' && after[k as keyof Project] !== before[k as keyof Project])) {
            if (after.title === before.title) s.project.title = remixTitle(before.title);
            s.remixOnEdit = false;
            s.toast = { id: ++logId, message: 'You’re editing your own remix.', tone: 'info' };
          }
        }
      }),
    select: (id) =>
      set((s) => {
        s.selectedId = id;
      }),
    setTab: (tab) =>
      set((s) => {
        s.tab = tab;
      }),
    setStageSize: (size) =>
      set((s) => {
        s.stageSize = size;
      }),
    setPalette: (mode) =>
      set((s) => {
        s.palette = mode;
        try {
          localStorage.setItem(PALETTE_KEY, mode);
        } catch {
          /* ignore */
        }
      }),
    selectCostume: (targetId, assetId) =>
      set((s) => {
        s.costumeSel[targetId] = assetId;
      }),
    selectSound: (targetId, assetId) =>
      set((s) => {
        s.soundSel[targetId] = assetId;
      }),
    setSettings: (patch) =>
      set((s) => {
        Object.assign(s.settings, patch);
        saveSettings({ ...s.settings });
        s.needsAccount = false;
      }),
    setCodex: (status) =>
      set((s) => {
        if (JSON.stringify(s.codex) !== JSON.stringify(status)) s.needsAccount = false;
        s.codex = status;
      }),
    setCompile: (patch) =>
      set((s) => {
        if (patch.status === 'running') s.expansion = null;
        Object.assign(s.compile, patch);
      }),
    setNeedsAccount: (needs) =>
      set((s) => {
        s.needsAccount = needs;
      }),
    setRunState: (state) =>
      set((s) => {
        s.run.state = state;
      }),
    setModels: (game, pictures) =>
      set((s) => {
        // (Nothing to nothing is no change: a 2D game says "none" every time it loads.)
        if (!Object.keys(pictures).length && !Object.keys(s.models.pictures).length) return;
        s.models = { game, pictures };
      }),
    addError: (error) =>
      set((s) => {
        if (s.run.errors.length >= 50) return;
        // The same broken animation can throw on every frame. Keep the first
        // occurrence of each distinct problem for the repair request.
        if (!s.run.errors.some(e => e.phase === error.phase && e.line === error.line && e.message === error.message &&
          e.script === error.script && e.target === error.target)) s.run.errors.push(error);
      }),
    addLog: (level, message) =>
      set((s) => {
        if (level !== 'log' && s.run.logs.some(l => l.level === level && l.message === message)) return;
        s.run.logs.push({ id: ++logId, level, message });
        if (s.run.logs.length > 300) s.run.logs.splice(0, s.run.logs.length - 300);
      }),
    clearRunOutput: () =>
      set((s) => {
        s.run.errors = [];
        s.run.logs = [];
      }),
    setDialog: (dialog) =>
      set((s) => {
        s.dialog = dialog;
      }),
    openHome: (fromEditor) =>
      set((s) => {
        s.home = true;
        s.homeFromEditor = fromEditor;
      }),
    closeHome: () =>
      set((s) => {
        s.home = false;
      }),
    setPrompt: (prompt) =>
      set((s) => {
        s.prompt = prompt;
      }),
    setOutputTab: (tab) =>
      set((s) => {
        s.outputTab = tab;
      }),
    setProblemsOpen: (open) =>
      set((s) => {
        s.problemsOpen = open;
      }),
    setRestore: (restore) =>
      set((s) => {
        s.restore = restore;
      }),
    setRecording: (open) =>
      set((s) => {
        s.recording = open;
      }),
    setAsk: (ask) =>
      set((s) => {
        s.ask = ask;
      }),
    setLook: (open) =>
      set((s) => {
        s.look = open;
      }),
    setVersions: (versions, at) =>
      set((s) => {
        s.versions = versions;
        if (at !== undefined) s.versionAt = at;
        else if (!versions.some((v) => v.id === s.versionAt)) s.versionAt = versions[0]?.id ?? null;
      }),
    setAim: (name) =>
      set((s) => {
        s.aim = name;
      }),
    setInspect: (name) =>
      set((s) => {
        s.inspect = name;
      }),
    setWish: (wish) =>
      set((s) => {
        s.wish = wish;
        if (wish) s.expansion = null;
      }),
    setView: (view) =>
      set((s) => {
        s.view = view;
        try {
          localStorage.setItem(VIEW_KEY, view);
        } catch {
          /* ignore */
        }
      }),
    notify: (message, tone = 'info') =>
      set((s) => {
        s.toast = { id: ++logId, message, tone };
      }),
  })),
);

// -----------------------------------------------------------------------------
// Selectors
// -----------------------------------------------------------------------------

/** A compiled sprite shown in the sprite list (read-only). */
export interface CompiledView {
  kind: 'compiled';
  sprite: CompiledSprite;
  costumes: CompiledAsset[];
  sounds: CompiledAsset[];
}

export function findTarget(project: Project, id: string): Target | null {
  if (project.stage.id === id) return project.stage;
  return project.sprites.find((s) => s.id === id) ?? null;
}

export function findCompiledSprite(project: Project, id: string): CompiledView | null {
  const sprite = project.compiled?.sprites.find((s) => s.id === id);
  if (!sprite) return null;
  const assets = project.compiled!.assets.filter((a) => a.targetId === id);
  return { kind: 'compiled', sprite, costumes: assets.filter((a) => a.kind !== 'sound'), sounds: assets.filter((a) => a.kind === 'sound') };
}

export function compiledAssetsFor(project: Project, targetId: string): CompiledAsset[] {
  return project.compiled?.assets.filter((a) => a.targetId === targetId) ?? [];
}

export function isSprite(t: Target | null): t is SpriteTarget {
  return Boolean(t && t.kind === 'sprite');
}

export function allCostumeNames(t: Target): string[] {
  return t.costumes.map((c: CostumeAsset) => c.name);
}

export function allSoundNames(t: Target): string[] {
  return t.sounds.map((s: SoundAsset) => s.name);
}

// The end-to-end tests reach the store on the dev server (e.g. to add a key without the Settings dialog).
if (import.meta.env.DEV && typeof window !== "undefined") (window as unknown as { __ambleStore?: typeof useStore }).__ambleStore = useStore;
