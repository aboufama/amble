import { expansions, type Expansion } from '../compiler/expansion';
import { declineExpansion } from '../project/expansions';
import { track, record } from '../telemetry';
import { hasBuild } from '../project/world';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { gameSound, onGameSound, PlayerHost, setGameSound } from '../player/host';
import { addWish, changeWorld, hasGameLine, moveSpriteFromStage, previewProject, registerPlayer, replayBuiltGame, setPlaybackOnly, startGame, stopGame, gameWentWrong } from '../actions';
import { confirmUser } from '../prompt';
import { compileNeedsRequest, type BuildPreview, type CompileProgress } from '../compiler/compile';
import { sketchUrl } from '../compiler/sketch';
import { projectFreedom } from '../compiler/codegen';
import { isDisabled, oneLine, topBlocks } from '../compiler/serialize';
import type { Project } from '../project/types';
import { useStore } from '../store';
import { ExpandIcon, FlagIcon, LargeStageIcon, ShrinkIcon, SmallStageIcon, StopIcon, WarningIcon } from './icons';
import { useProblemCount } from './ProblemsDialog';
import { Icon, Key } from './Keys';
import { useGameMap } from './useGameMap';
import { DEV_TOOLS } from './ProblemsDialog';
import { is3d } from '../project/gameMap';
import { answer, skipQuestions } from '../asking';
import { onBusy } from '../compiler/openai';
import { makeGameHere } from '../games';
import { useNewProject } from './NewProjectStart';
import { guessMode, ideaProject, worldAsked } from '../project/idea';

function isEditable(el: EventTarget | null): boolean {
  const node = el as HTMLElement | null;
  if (!node) return false;
  if (node.isContentEditable) return true;
  return ['INPUT', 'TEXTAREA', 'SELECT'].includes(node.tagName);
}

/** The game: line, when the build under way is writing the whole game from it. */
export function gameLineBeingBuilt(project: Project, building: Array<{ targetId: string; words: string }>): string | null {
  if (projectFreedom(project) === 'just what I say') return null;
  const line = topBlocks(project.stage.blocks).find((b) => b.type === 'br_game' && !isDisabled(b));
  const words = oneLine(line?.fields?.WHAT);
  return words && building.some((b) => b.targetId === project.stage.id && b.words === words) ? words : null;
}

/** Shown over the stage while a whole game is made from an idea: what is happening, and for how long. */
function MakingGame({ progress, lean = false }: { progress: CompileProgress; lean?: boolean }) {
  const [seconds, setSeconds] = useState(0);
  // Turned away as busy (lots of games being made at once): the build waits its turn, and says so.
  const [busy, setBusy] = useState(false);
  useEffect(() => onBusy(setBusy), []);
  useEffect(() => {
    const started = Date.now();
    const t = window.setInterval(() => setSeconds(Math.floor((Date.now() - started) / 1000)), 500);
    return () => window.clearInterval(t);
  }, []);
  let step = 'Thinking';
  if (progress.stage === 'writing') step = 'Writing the game';
  else if (progress.stage === 'checking' || progress.stage === 'repairing') step = 'Checking';
  else if (progress.stage === 'assets') step = progress.assetsTotal ? `Art and sounds ${progress.assetsDone ?? 0} / ${progress.assetsTotal}` : 'Art and sounds';
  const time = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
  const preview = progress.preview;
  const shown = Boolean(preview && (preview.title || preview.drawings.length));
  const backdrop = preview?.drawings.filter((d) => d.kind === 'backdrop').at(-1);
  return (
    <div className={`making-game ${shown ? 'has-preview' : ''}`} role="status" aria-live="polite">
      {backdrop && <SketchImage className="making-backdrop" svg={backdrop.svg} />}
      {shown && (
        <div className="making-head">
          {preview!.title && <div className="making-title">{preview!.title}</div>}
          {preview!.howToPlay && <div className="making-how">{preview!.howToPlay}</div>}
        </div>
      )}
      {!lean && <AskCard />}
      {!lean && preview && <MakingCast preview={preview} />}
      <div className="making-status" hidden={lean}>
        <div className="making-dots" aria-hidden="true">
          <span />
          <span />
          <span />
        </div>
        <div className="making-step">{step}</div>
        <div className="making-time">{time}</div>
      </div>
      {busy && <div className="making-busy">Lots of people are making games right now. Yours is next in line…</div>}
    </div>
  );
}

/**
 * While the game is written: a few quick questions about how it looks, one at a time. The art follows
 * the picks; "You choose" leaves one to Amble, and the questions go once the art can't wait any longer.
 */
export function AskCard() {
  const ask = useStore((s) => s.ask);
  const [thanks, setThanks] = useState(false);
  const picked = Boolean(ask?.answers.some(Boolean));
  useEffect(() => {
    if (!ask?.done || !picked) return;
    setThanks(true);
    const t = window.setTimeout(() => setThanks(false), 2600);
    return () => window.clearTimeout(t);
  }, [ask?.done, picked]);
  if (ask?.first) return null;
  if (thanks) return <div className="ask-card ask-thanks">Drawing it your way…</div>;
  if (!ask || ask.done || !ask.questions) return null;
  const at = ask.answers.length;
  const q = ask.questions[at];
  if (!q) return null;
  return (
    <div className="ask-card" role="group" aria-label="A question about your game">
      <div className="ask-top">
        <span className="ask-lead">While I build it…</span>
        <span className="ask-dots" aria-hidden="true">
          {ask.questions.map((_, i) => (
            <span key={i} className={i < at ? 'done' : i === at ? 'now' : ''} />
          ))}
        </span>
      </div>
      <div className="ask-question">{q.ask}</div>
      <div className="ask-choices">
        {q.choices.map((c) => (
          <button key={c} className="ask-choice" onClick={() => answer(c)}>
            {c}
          </button>
        ))}
      </div>
      <div className="ask-more">
        <button className="ask-skip" onClick={() => answer(null)}>
          You choose
        </button>
        {ask.questions.length - at > 1 && (
          <button className="ask-skip" onClick={skipQuestions}>
            Just make it
          </button>
        )}
      </div>
    </div>
  );
}

/** A drawing (as far as it is drawn), as an image: an <img> can't run an SVG's scripts or load anything. */
function SketchImage({ svg, className, alt = '' }: { svg: string; className?: string; alt?: string }) {
  const src = useMemo(() => sketchUrl(svg), [svg]);
  return <img className={className} src={src} alt={alt} draggable={false} />;
}

/** The cast as it is drawn: each character's latest drawing, popping in as it starts and wobbling while it is drawn. */
function MakingCast({ preview }: { preview: BuildPreview }) {
  const byTarget = new Map<string, BuildPreview['drawings']>();
  for (const d of preview.drawings) {
    if (d.kind !== 'costume') continue;
    if (!byTarget.has(d.target)) byTarget.set(d.target, []);
    byTarget.get(d.target)!.push(d);
  }
  if (!byTarget.size) return null;
  // While a sprite's frames are drawn, it shows the one being drawn; once all are, its first.
  const cast = [...byTarget.values()].map((list) => [...list].reverse().find((d) => !d.done) ?? list[0]);
  return (
    <div className="making-cast">
      {cast.slice(0, 10).map((d) => (
        <div key={d.target} className={`making-card ${d.done ? '' : 'drawing'}`}>
          <SketchImage svg={d.svg} alt={d.target} />
          <span>{d.target}</span>
        </div>
      ))}
    </div>
  );
}

/**
 * "Change something": a wish in plain words, added to the game as a rule and built in. With a
 * character picked on the map, the change goes to it. Ideas for the next change sit above it.
 */
export function WishBox({ busy, make = false }: { busy: boolean; make?: boolean }) {
  const [wish, setWish] = useState('');
  const aim = useStore((s) => s.aim);
  const setAim = useStore((s) => s.setAim);
  const map = useGameMap();
  const aimPicture = useMemo(() => (aim ? map.find((c) => c.name === aim)?.picture : undefined), [aim, map]);
  const inputRef = useRef<HTMLInputElement>(null);
  const world = useMemo(() => Boolean(aim && map.some((c) => c.world && c.name === aim)), [aim, map]);
  const building = useStore((s) => s.wish);
  const proposal = useStore((s) => s.expansion);
  const decide = (kind: Expansion, accept: boolean) => {
    const state = useStore.getState();
    if (state.expansion !== kind || state.compile.status === 'running') return;
    state.setExpansion(null);
    track(accept ? 'expansion-accepted' : 'expansion-declined');
    if (accept) addWish(expansions[kind].wish, null);
    else {
      declineExpansion(state.project.id, kind);
      inputRef.current?.focus({ preventScroll: true });
    }
  };
  // Questions about a new game are open (what it looks like, then the rest): changes wait for the answers.
  const answering = useStore((s) => Boolean(s.look || (s.ask?.first && !s.ask.done)));
  const [nudge, setNudge] = useState(false);
  const [pickedMode, setPickedMode] = useState<'2d' | '3d' | null>(null);
  useEffect(() => {
    if (!nudge) return;
    const t = window.setTimeout(() => setNudge(false), 2400);
    return () => window.clearTimeout(t);
  }, [nudge]);
  const send = (words = wish) => {
    if (busy || answering) return;
    if (!words.trim()) {
      setNudge(false);
      requestAnimationFrame(() => setNudge(true));
      inputRef.current?.focus();
      return;
    }
    // A change that asks for the other kind of world makes the game again: the author says yes first.
    const game = useStore.getState().project;
    const to = make ? null : worldAsked(words, is3d(game) ? '3d' : '2d');
    if (to) {
      void confirmUser({
        title: to === '3d' ? 'Make it a 3D game?' : 'Make it a 2D game?',
        message: `Your game is made again as a ${to === '3d' ? '3D world' : '2D game'}, with everything you asked for. The ${to === '3d' ? '2D' : '3D'} one stays in Versions.`,
        confirmLabel: to === '3d' ? 'Make it 3D' : 'Make it 2D',
      }).then((yes) => {
        if (!yes) return inputRef.current?.focus();
        changeWorld(words, to);
        setWish('');
      });
      return;
    }
    // Nothing made yet: the words are the idea for a whole new game.
    if (make) void makeGameHere(ideaProject(words.trim(), 'go wild', '', pickedMode ?? guessMode(words)));
    else addWish(words);
    setWish('');
  };
  // Picking a character puts the cursor here, ready for its change.
  useEffect(() => {
    if (aim) inputRef.current?.focus({ preventScroll: true });
  }, [aim]);
  return (
    <div className="change-bar">
      {proposal && !make && !busy && !answering && !aim && !wish && (
        <div className="change-next expansion" role="group" aria-label="Suggested change">
          <span aria-live="polite">{expansions[proposal].question}</span>
          <button type="button" onClick={() => decide(proposal, true)}>{expansions[proposal].action}</button>
          <button type="button" onClick={() => decide(proposal, false)}>No thanks</button>
        </div>
      )}
      <form
        className={`wish-box composer ${aim ? 'aimed' : ''} ${nudge ? 'shake' : ''} ${busy ? 'busy' : ''}`}
        onSubmit={(e) => {
          e.preventDefault();
          send();
        }}
      >
        {make && !busy && (
          <div className="mode-choice" role="radiogroup" aria-label="2D or 3D">
            {(['2d', '3d'] as const).map((m) => (
              <button key={m} type="button" role="radio" aria-checked={(pickedMode ?? guessMode(wish)) === m} className={`mode-choice-option ${(pickedMode ?? guessMode(wish)) === m ? 'on' : ''}`} onClick={() => setPickedMode(m)}>
                {m === '2d' ? '2D' : '3D'}
              </button>
            ))}
          </div>
        )}
        {aim && (
          <button type="button" className="change-aim composer-token" title="Change the whole game instead" aria-label={`Changing ${aim}: let go`} onClick={() => setAim(null)}>
            {aimPicture && <img src={aimPicture} alt="" draggable={false} />}
            <span>{aim}</span>
            <Icon name="x" size={14} />
          </button>
        )}
        <input
          ref={inputRef}
          value={busy ? (building?.words ?? '') : wish}
          onChange={(e) => {
                    setWish(e.target.value);
            setNudge(false);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Backspace' && !wish && aim) setAim(null);
          }}
          placeholder={answering ? 'Answer the questions above first' : busy ? (building?.aim ? `Changing ${building.aim}…` : building ? 'Changing your game…' : 'Making your game…') : nudge ? (make ? 'Type your game idea first' : 'Type a change first') : make ? 'What do you want to make?' : aim ? (world ? 'Change the world…' : `Change ${aim}…`) : 'Change something…'}
          aria-label={make ? 'What do you want to make?' : aim ? `Change ${aim}` : 'Change something in the game'}
          className="composer-input"
          maxLength={1600}
          disabled={busy || answering}
        />
        <button className="composer-send" type="submit" disabled={busy || answering}>
          {make && !busy ? 'Make it' : 'Change'}
        </button>
      </form>
    </div>
  );
}

/** Why a build didn't finish, in words for its author (the build's own error is for developers). */
function whyNot(error: string | null | undefined): string {
  const e = String(error ?? '');
  if (/can't make that/i.test(e)) return "Amble can't make that. Try another idea.";
  // (Out of credit, a key at its limit, a key refused: nothing the player can fix by pressing Play again.)
  if (/quota|billing|credit|key limit|limit exceeded|forbidden|\b401\b|\b402\b|\b403\b|no api key|api key/i.test(e)) return "Amble can't build right now. Tell a grown-up.";
  if (/so many people|rate limit|\b429\b|busy/i.test(e)) return 'Lots of people are building. Press Play to try again.';
  return "Didn't build. Press Play to try again.";
}

/** What the build is doing, in a few words. */
function statusLine(p: CompileProgress, blocks: number, aim: string | null, newGame: boolean): string {
  if (p.stage === 'preparing' && p.message === 'Waiting for your answers') return 'Waiting for your answers…';
  if (!newGame && p.stage !== 'assets') return p.stage === 'checking' || p.stage === 'repairing' ? 'Checking it works…' : aim ? `Changing ${aim}…` : blocks > 1 ? `Making ${blocks} changes…` : 'Changing your game…';
  if (p.stage === 'assets') return p.assetsTotal ? `Drawing… ${p.assetsDone ?? 0} of ${p.assetsTotal}` : 'Drawing…';
  if (p.stage === 'checking' || p.stage === 'repairing') return 'Checking it works…';
  if (p.stage === 'writing') return 'Writing the rules…';
  return 'Planning your game…';
}

/** About how far along a build is, 0 to 1 (writing to about 70%, then the art). */
function progressShare(p: CompileProgress): number {
  if (p.stage === 'assets') return 0.7 + 0.3 * ((p.assetsDone ?? 0) / Math.max(1, p.assetsTotal ?? 1));
  if (p.stage === 'checking' || p.stage === 'repairing') return 0.95;
  if (p.stage === 'writing') return Math.min(0.7, 0.08 + ((p.chars ?? 0) / 14000) * 0.62);
  return 0.05;
}

/** The change bar under the map: changes for the whole game or the picked character, or, before anything is made, the idea for one. */
export function MapChangeBar() {
  const project = useStore((s) => s.project);
  const busy = useStore((s) => s.compile.status === 'running');
  const fromIdea = useMemo(() => hasGameLine(project), [project]);
  const make = !fromIdea && !hasBuild(project);
  // (A new project has its own page over the map, with Home's idea box: no second box under it.)
  const fresh = useNewProject();
  if (fresh) return null;
  return <WishBox busy={busy} make={make} />;
}

/** The game stage: a sandboxed player iframe with green flag / stop / compile controls. */
export function StagePanel() {
  const frameRef = useRef<HTMLDivElement>(null);
  const shellRef = useRef<HTMLDivElement>(null);
  const hostRef = useRef<PlayerHost | null>(null);
  const project = useStore((s) => s.project);
  const runState = useStore((s) => s.run.state);
  const compileState = useStore((s) => s.compile);
  const stageSize = useStore((s) => s.stageSize);
  const setStageSize = useStore((s) => s.setStageSize);
  const [fullscreen, setFullscreen] = useState(false);
  // (A new game's first questions are open: Play waits for them.)
  const asking = useStore((st) => st.look);
  const problems = useProblemCount();
  // New words (or a new brief) the flag will build first; exact blocks build instantly anyway.
  const needsAccount = useStore((s) => s.needsAccount);
  // Turned away as busy (lots of games being made at once): the build waits its turn, and the console says so.
  const [queued, setQueued] = useState(false);
  useEffect(() => onBusy(setQueued), []);
  // The games' sound, on or off (the speaker key): a class of games playing at once is loud.
  const [sound, setSound] = useState(gameSound);
  useEffect(() => onGameSound(setSound), []);
  const dirty = useMemo(() => compileNeedsRequest(project), [project]) && !needsAccount && !fullscreen;

  const loads = useStore((s) => s.projectLoads);
  // Retire the previous game's frame before the next map paints. Edits within a game
  // keep the host, so typing doesn't interrupt play or allocate another renderer.
  useLayoutEffect(() => {
    const store = useStore.getState;
    const host = new PlayerHost(frameRef.current!, {
      onState: (state) => store().setRunState(state),
      onLoaded: () => track('load'),
      onInput: pointer => track(pointer ? 'pointer' : 'input'),
      onError: (e) => {
        const count = store().run.errors.length;
        store().addError(e);
        if (store().run.errors.length === count) return;
        store().setOutputTab('problems');
        // (A 3D game mends itself the first times it goes wrong.)
        gameWentWrong();
      },
      onLog: (level, message) => {
        if (level === 'error' || level === 'warn') {
          track(level === 'error' ? 'console-error' : message.includes('PCFSoftShadowMap') ? 'shadow-fallback' : 'warn');
          record('event', { level, message: message.slice(0, 2000) });
        }
        store().addLog(level, message);
      },
      onSpriteMoved: moveSpriteFromStage,
      onModels: (pictures, page) => {
        const { project, setModels } = store();
        // The previous frame may still be alive during the preview debounce.
        if (page === (project.compiled?.page ?? null)) setModels(project.id, pictures);
      },
      // (Escape pressed while the keys are in the game: the same as Escape pressed on the page.)
      onEscape: () => setFullscreen(false),
    });
    hostRef.current = host;
    registerPlayer(host);
    previewProject(store().project);
    return () => {
      registerPlayer(null);
      host.destroy();
    };
  }, [loads]);

  // Keep the idle stage in sync with the editor (positions, costumes, new sprites...).
  useEffect(() => {
    if (runState === 'running' || runState === 'paused') return;
    const t = setTimeout(() => {
      const current = useStore.getState();
      if (current.project === project && current.run.state !== 'running' && current.run.state !== 'paused') previewProject(project);
    }, 350);
    return () => clearTimeout(t);
  }, [project]);

  // While the game runs, keys pressed anywhere in the editor (outside text fields) go to the game.
  useEffect(() => {
    if (runState !== 'running') return;
    const down = (e: KeyboardEvent) => {
      if (isEditable(e.target) || e.metaKey || e.ctrlKey || e.altKey) return;
      if ((e.target as HTMLElement)?.closest?.('.blocklyWidgetDiv, .blocklyHtmlInput')) return;
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', ' '].includes(e.key)) e.preventDefault();
      if (!e.repeat) hostRef.current?.key('down', e.key, e.code);
    };
    const up = (e: KeyboardEvent) => hostRef.current?.key('up', e.key, e.code);
    const blur = () => hostRef.current?.releaseKeys();
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    window.addEventListener('blur', blur);
    return () => {
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
      window.removeEventListener('blur', blur);
    };
  }, [runState]);

  // Scratch's full screen mode fills the page (not the screen): the stage header on top,
  // the stage as large as fits below it. Escape leaves it.
  useLayoutEffect(() => {
    setPlaybackOnly(fullscreen);
    return () => setPlaybackOnly(false);
  }, [fullscreen]);
  useLayoutEffect(() => { setFullscreen(false); }, [loads]);
  const [fit, setFit] = useState({ width: 480, height: 360 });
  useEffect(() => {
    if (!fullscreen) return;
    const measure = () => {
      let height = window.innerHeight - 44 - 6;
      let width = (height * 4) / 3;
      if (width > window.innerWidth - 6) {
        width = window.innerWidth - 6;
        height = (width * 3) / 4;
      }
      setFit({ width: Math.floor(width), height: Math.floor(height) });
    };
    const key = (e: KeyboardEvent) => e.key === 'Escape' && setFullscreen(false);
    measure();
    window.addEventListener('resize', measure);
    window.addEventListener('keydown', key);
    return () => {
      window.removeEventListener('resize', measure);
      window.removeEventListener('keydown', key);
    };
  }, [fullscreen]);

  const compiling = compileState.status === 'running';
  const progress = compileState.progress;
  // The flag shows a build it is waiting for; any build shows on its blocks and in a small chip.
  const building = compiling && compileState.forPlay;
  const buildingCount = new Set(compileState.building.map((b) => `${b.targetId}\u0000${b.words}`)).size;
  const running = runState === 'running' || runState === 'paused';
  // A whole game being made from the game: line takes a couple of minutes: the stage says what's happening.
  const makingGame = compiling ? gameLineBeingBuilt(project, compileState.building) : null;
  const howToPlay = project.compiled?.howToPlay?.trim();
  // A game made from an idea can be changed the way it was made: by saying so.
  // (In the map, any game that has been built can be changed by saying so; inside, a game made from an idea.)
  const view = useStore((s) => s.view);
  const wish = useStore((s) => s.wish);
  const askOpen = useStore((s) => Boolean(s.ask?.first && !s.ask.done));
  const fromIdea = useMemo(() => hasGameLine(project), [project]);
  const built = hasBuild(project);
  const canWish = view === 'map' || (fromIdea && Boolean(project.compiled?.pieces?.some((p) => p.kind === 'game')));
  // In the map, a game with nothing made yet starts from an idea.
  const make = view === 'map' && !fromIdea && !built;

  // In the map, the stage is a game console: Play (or what it's doing), Stop, a status line with a progress bar, full screen.
  const consoleHead = view === 'map' && (
    <div className="device-head">
      <Key
        className={`play ${dirty && !compiling ? 'has-new' : ''}`}
        kind={running && !building ? 'device' : 'accent'}
        aria-busy={building}
        aria-label={running && !building ? 'Restart' : 'Play'}
        disabled={compiling || asking || (fullscreen && (!built || project.compiled?.mode !== project.mode))}
        title={building ? 'Building your game. Stop cancels.' : dirty ? 'Play: your change is built first' : running ? 'Start again from the beginning' : 'Play'}
        onClick={fullscreen ? replayBuiltGame : startGame}
      >
        <Icon name={running && !building ? 'restart' : 'play'} />
        {running && !building ? 'Restart' : 'Play'}
      </Key>
      <Key kind="device" icon aria-label="Stop" title="Stop" disabled={!running && !compiling} onClick={stopGame}>
        <Icon name="stop" />
      </Key>
      <div className="device-status" aria-live="polite">
        {compileState.status === 'error' && !fullscreen ? (
          <button className="device-status-text bad" title={DEV_TOOLS ? (compileState.error ?? undefined) : undefined} onClick={startGame}>
            <span className="live" />
            <span className="device-status-words">{whyNot(compileState.error)}</span>
          </button>
        ) : needsAccount && !compiling ? (
          <div className="device-status-text bad">
            <span className="live" />
            <span className="device-status-words">Amble can't build right now.</span>
          </div>
        ) : (
          <div className="device-status-text">
            {(running || compiling) && <span className="live" />}
            <span className="device-status-words" title={!compiling && howToPlay ? howToPlay : undefined}>
              {compiling && queued ? 'Waiting in line…' : compiling && progress ? statusLine(progress, buildingCount, wish?.aim ?? null, Boolean(makingGame)) : howToPlay && project.compiled ? howToPlay : running ? 'Playing' : project.compiled ? 'Stopped' : ''}
            </span>
          </div>
        )}
        <div className={`device-progress ${compiling ? 'on' : ''}`}>
          <i style={{ transform: `scaleX(${compiling && progress ? progressShare(progress) : 0})` }} />
        </div>
      </div>
      {problems.count > 0 && (
        <Key
          kind="device"
          small
          className={`problems-btn ${problems.errors ? 'has-errors' : ''}`}
          title="Problems"
          aria-label={`${problems.count} ${problems.count === 1 ? 'problem' : 'problems'}`}
          onClick={() => {
            const s = useStore.getState();
            s.setOutputTab('problems');
            s.setProblemsOpen(true);
          }}
        >
          <Icon name="warn" size={16} />
          {problems.count}
        </Key>
      )}
      <Key kind="device" icon aria-pressed={!sound} aria-label={sound ? 'Turn the sound off' : 'Turn the sound on'} title={sound ? 'Sound is on' : 'Sound is off'} onClick={() => setGameSound(!sound)}>
        <Icon name={sound ? 'sound' : 'soundOff'} />
      </Key>
      <Key kind="device" icon aria-label={fullscreen ? 'Exit full screen' : 'Full screen'} title={fullscreen ? 'Exit full screen (Esc)' : 'Full screen'} onClick={() => {
        setFullscreen(!fullscreen);
        if (running) hostRef.current?.focus();
      }}>
        <Icon name="full" />
      </Key>
    </div>
  );

  return (
    <div className={`stage-panel ${fullscreen ? 'full-screen' : ''}`}>
      {consoleHead}
      <div className="stage-header" hidden={Boolean(consoleHead)}>
        <div className="stage-controls">
          <button
            className={`green-flag ${runState === 'running' ? 'active' : ''} ${building ? 'building' : ''} ${dirty && !compiling ? 'has-new' : ''}`}
            title={building ? 'Building your new blocks. Stop cancels.' : dirty ? 'Start: your new blocks are built first' : 'Start (green flag)'}
            aria-label={building ? 'Building your new blocks' : 'Start (green flag)'}
            onClick={startGame}
            aria-busy={building}
          >
            <FlagIcon size={24} />
          </button>
          <button className={`stop-all ${running || building ? 'active' : ''}`} title="Stop" aria-label="Stop" onClick={stopGame}>
            <StopIcon size={24} />
          </button>
          {compiling && progress && (
            <span className="build-chip" role="status">
              {progress.stage === 'assets' && progress.assetsTotal ? `Making art ${progress.assetsDone ?? 0} of ${progress.assetsTotal}` : buildingCount ? `Building ${buildingCount} block${buildingCount > 1 ? 's' : ''}` : progress.message}
            </span>
          )}
          {compileState.status === 'error' && (
            <button className="build-chip failed" title={compileState.error ? `${compileState.error} Click to try again.` : 'Click to try again.'} onClick={startGame}>
              Didn't build
            </button>
          )}
          {problems.count > 0 && (
            <button
              className={`problems-btn ${problems.errors ? 'has-errors' : ''}`}
              title="Problems"
              aria-label={`${problems.count} ${problems.count === 1 ? 'problem' : 'problems'}`}
              onClick={() => {
                const s = useStore.getState();
                s.setOutputTab('problems');
                s.setProblemsOpen(true);
              }}
            >
              <WarningIcon size={16} />
              {problems.count}
            </button>
          )}
        </div>
        <div className="stage-size-row">
          <div className="stage-size-toggle" role="group" aria-label="Stage size">
            <button aria-pressed={stageSize === 'small'} title="Small stage" onClick={() => setStageSize('small')}>
              <SmallStageIcon size={20} />
            </button>
            <button aria-pressed={stageSize === 'large'} title="Normal stage" onClick={() => setStageSize('large')}>
              <LargeStageIcon size={20} />
            </button>
          </div>
          <button className="stage-button" aria-pressed={!sound} title={sound ? 'Sound is on' : 'Sound is off'} aria-label={sound ? 'Turn the sound off' : 'Turn the sound on'} onClick={() => setGameSound(!sound)}>
            <Icon name={sound ? 'sound' : 'soundOff'} size={18} />
          </button>
          {fullscreen ? (
            <button className="stage-button" title="Exit full screen" aria-label="Exit full screen" onClick={() => setFullscreen(false)}>
              <ShrinkIcon size={18} />
            </button>
          ) : (
            <button className="stage-button" title="Full screen" aria-label="Full screen" onClick={() => setFullscreen(true)}>
              <ExpandIcon size={18} />
            </button>
          )}
        </div>
      </div>
      <div className={`stage-shell ${view === 'map' && compiling && !askOpen ? 'building' : ''}`} ref={shellRef} style={fullscreen ? fit : undefined}>
        <div className="stage-frame" ref={frameRef} />
        {!compiling && !project.compiled && runState !== 'running' && (
          <div className="stage-hint">
            Press Play.
          </div>
        )}
        {makingGame && progress && <MakingGame progress={progress} lean={view === 'map'} />}
        {/* The game engine at work while a change is built (in the map). */}
        {view === 'map' && compiling && !askOpen && (
          <div className="engine-overlay">
            {/* A plain spinner and what is being built. (The spot new drawings fly to the map from is its middle: GameMap looks for .engine-mouth.) */}
            <div className="build-wait" role="status">
              <span className="build-spinner" aria-hidden="true" />
              <span className="engine-mouth" aria-hidden="true" />
              {wish?.aim ? `Building ${wish.aim}` : makingGame ? 'Building your game' : 'Building your change'}
            </div>
          </div>
        )}
        {/* A change to the whole game: its words wait over the stage until it lands. */}

      </div>
      {/* How to play a game the compiler made from an idea (it says so itself). */}
      {howToPlay && !fullscreen && view !== 'map' && (
        <p className="how-to-play" title={howToPlay}>
          {howToPlay}
        </p>
      )}
      {/* In the map, the change bar sits under the map (MapChangeBar); inside, under the stage. */}
      {canWish && !fullscreen && view !== 'map' && <WishBox busy={compiling} make={make} />}
    </div>
  );
}
