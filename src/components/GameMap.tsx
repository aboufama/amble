import { useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { useStore } from '../store';
import { is3d, WORLD, type MapCharacter } from '../project/gameMap';
import { modelKey } from '../player/pageFrame';
import { useGameMap } from './useGameMap';
import { between, gridLayout, type Placed } from '../project/mapLayout';
import { sketchUrl } from '../compiler/sketch';
import type { BuildPreview } from '../compiler/compile';
import { STAGE_HEIGHT, STAGE_WIDTH } from '../player/protocol';
import { gameLineBeingBuilt } from './StagePanel';
import { LAUNCH_HANG_MS } from './EngineAnimation';
import { Key } from './Keys';
import { hashSeed, sketchArrow, sketchRing } from './sketch';
import { goToVersion } from '../games';
import { whenChanged } from '../project/myGames';

/** A character as the map shows it now: from the game, or from the build under way. */
export interface Shown extends MapCharacter {
  /** Its drawing is still being drawn. */
  drawing: boolean;
  /** The build under way is changing it (its notes are new). */
  changing: boolean;
}

const CARD_W = 124;
/** A card's height before it is measured (a name, a role and two rows of chips). */
const CARD_H = 118;
const GAP_X = 28;
const GAP_Y = 30;

const reduceMotion = () => typeof window !== 'undefined' && (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches || document.documentElement.dataset.motion === 'reduce');

/**
 * The characters to show: the game's, with what the build under way has said so far laid over them.
 * A whole new game shows only its new cast (and its world), as they are written and drawn.
 */
export function shownCharacters(game: MapCharacter[], preview: BuildPreview | undefined, newGame: boolean, machine = false, three = false): Shown[] {
  const drawings = new Map<string, BuildPreview['drawings'][number]>();
  /** Each character's first finished drawing. */
  const drawn = new Map<string, BuildPreview['drawings'][number]>();
  let backdrop: BuildPreview['drawings'][number] | undefined;
  for (const d of preview?.drawings ?? []) {
    if (d.kind === 'backdrop') {
      backdrop ??= d;
      continue;
    }
    if (d.done && !drawn.has(d.target)) drawn.set(d.target, d);
    const had = drawings.get(d.target);
    // Its first drawing once all are done; the one being drawn while they aren't.
    if (!had || (had.done && !d.done)) drawings.set(d.target, d);
  }
  const notes = new Map((preview?.notes ?? []).map((n) => [WORLD.test(n.name) ? '\u0000world' : n.name, n]));
  const base: Shown[] = newGame ? [] : game.map((c) => ({ ...c, drawing: false, changing: false }));
  // The world, once the build has said what it is (a new game's, or a change to it).
  const worldNote = notes.get('\u0000world');
  if (worldNote) {
    const name = WORLD.exec(worldNote.name)?.[1]?.trim() || 'World';
    const had = base.findIndex((c) => c.world);
    const world: Shown = { id: 'world', name, description: '', role: worldNote.role || 'the world', does: worldNote.does, meets: worldNote.meets, picture: backdrop ? sketchUrl(backdrop.svg) : '', x: 0, y: 0, own: true, world: true, drawing: Boolean(backdrop && !backdrop.done), changing: true };
    if (had >= 0) base[had] = { ...base[had], role: world.role, does: world.does, meets: world.meets, changing: true };
    else base.unshift(world);
  }
  const names = new Set(base.map((c) => c.name));
  const incoming = [...(preview?.cast ?? []).map((c) => c.name), ...drawings.keys()];
  for (const name of incoming) {
    if (names.has(name)) continue;
    // While the game engine works, a new character lands on the map when the engine has made it: finished, out of its chimney.
    if (machine && !three && !drawn.has(name)) continue;
    names.add(name);
    const c = preview?.cast?.find((x) => x.name === name);
    base.push({ id: `new:${name}`, name, description: c?.description ?? '', role: '', does: [], meets: [], picture: '', x: c?.x ?? 0, y: c?.y ?? 0, own: false, drawing: true, changing: true });
  }
  return base.map((c) => {
    if (c.world) return c;
    // While the game engine works, only finished drawings show (it hands them over whole).
    const d = machine ? drawn.get(c.name) : drawings.get(c.name);
    const n = notes.get(c.name);
    // Older pages and starter sketches can still supply flat portraits. Only a rendered model
    // can fill a 3D slot. Keep an existing model visible throughout an edit.
    const picture = three ? c.picture || d?.url || '' : d && (!c.picture || c.drawing) ? (d.url ?? sketchUrl(d.svg)) : c.picture;
    const drawing = d ? !d.done : c.drawing && !c.picture;
    return { ...c, picture, drawing, ...(n ? { role: n.role, does: n.does, meets: n.meets, changing: true } : {}) };
  });
}

function useSize(ref: React.RefObject<HTMLElement | null>): { width: number; height: number } {
  const [size, setSize] = useState({ width: 0, height: 0 });
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => {
      const width = el.clientWidth;
      const height = el.clientHeight;
      setSize(prev => prev.width === width && prev.height === height ? prev : { width, height });
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [ref]);
  return size;
}

/** Where a character comes from, on screen: out of the game engine's chimney while it works (`engine`), else where it stands on the stage. */
function stagePoint(c: { x: number; y: number }): { x: number; y: number; engine?: boolean } | null {
  const mouth = document.querySelector('.engine-mouth')?.getBoundingClientRect();
  if (mouth && (mouth.left || mouth.top)) return { x: mouth.left, y: mouth.top, engine: true };
  const frame = document.querySelector('.stage-frame');
  const r = frame?.getBoundingClientRect();
  if (!r || !r.width) return null;
  const x = Math.min(STAGE_WIDTH / 2, Math.max(-STAGE_WIDTH / 2, c.x));
  const y = Math.min(STAGE_HEIGHT / 2, Math.max(-STAGE_HEIGHT / 2, c.y));
  return { x: r.left + ((x + STAGE_WIDTH / 2) / STAGE_WIDTH) * r.width, y: r.top + ((STAGE_HEIGHT / 2 - y) / STAGE_HEIGHT) * r.height };
}

/** "hits: −1 heart": what happens, then its effect (a gain in green, a loss in red). */
export function splitLabel(text: string): { what: string; effect: string; tone: 'good' | 'bad' | '' } {
  const at = text.lastIndexOf(':');
  if (at < 0) return { what: text, effect: '', tone: '' };
  const effect = text.slice(at + 1).trim();
  const tone = /^\+/.test(effect) ? 'good' : /^[-−–]/.test(effect) ? 'bad' : '';
  return { what: text.slice(0, at).trim(), effect: tone === 'bad' ? effect.replace(/^[-–]/, '−') : effect, tone };
}

function LineLabel({ text }: { text: string }) {
  const { what, effect, tone } = splitLabel(text);
  if (!effect) return <>{what}</>;
  return (
    <>
      {what}: <b className={tone ? `effect-${tone}` : undefined}>{effect}</b>
    </>
  );
}

/** The game's map: its characters as pieces on a play mat, joined by what happens when they meet. Picking one aims the next change at it. */
export function GameMap() {
  const project = useStore((s) => s.project);
  const compile = useStore((s) => s.compile);
  const aim = useStore((s) => s.aim);
  const setAim = useStore((s) => s.setAim);
  const projectLoads = useStore((s) => s.projectLoads);
  const wish = useStore((s) => s.wish);
  const versions = useStore((s) => s.versions);
  const versionAt = useStore((s) => s.versionAt);
  const older = versions.length > 1 && versionAt && versionAt !== versions[0].id ? versions.find((v) => v.id === versionAt) : undefined;
  const matRef = useRef<HTMLDivElement>(null);
  const size = useSize(matRef);
  // While the author answers questions, their card sits low over the map: the first characters are laid out above it.
  const asking = useStore((s) => Boolean(s.ask?.first && !s.ask.done));
  const roomH = asking ? Math.max(220, size.height - 270) : size.height;
  const running = compile.status === 'running';
  const preview = running ? compile.progress?.preview : undefined;
  const newGame = running && Boolean(gameLineBeingBuilt(project, compile.building));
  const game = useGameMap();
  const three = is3d(project);
  const models = useStore(s => s.models);
  const shown = useMemo(() => {
    const cast = shownCharacters(game, preview, newGame, running && !asking, three);
    if (!running || !three || models.game !== project.id) return cast;
    return cast.map(c => {
      const picture = !c.world && models.pictures[modelKey(c.name)];
      return picture ? { ...c, picture, drawing: false } : c;
    });
  }, [game, preview, newGame, running, asking, three, models, project.id]);

  // Cards are as tall as the tallest one (measured), so the board's rows line up.
  const [cardH, setCardH] = useState(CARD_H);
  // Each card keeps its cell while the game is open (a new game starts the board over).
  const board = useRef<{ loads: number; newGame: boolean; edges: string; cells: Map<string, { col: number; row: number }> }>({ loads: -1, newGame: false, edges: '', cells: new Map() });
  if (board.current.loads !== projectLoads || board.current.newGame !== newGame) board.current = { loads: projectLoads, newGame, edges: board.current.edges, cells: newGame ? new Map() : board.current.loads === projectLoads ? board.current.cells : new Map() };
  const shape = JSON.stringify(shown.map((c) => [c.name, c.meets.map((m) => m.who), Boolean(c.world)]));
  // Who meets whom: when it changes (and the build has said all of it), the board is laid out afresh and the cards glide to their new places.
  const edges = JSON.stringify(shown.flatMap((c) => c.meets.map((m) => [c.name, m.who].sort().join('~'))).sort());
  const notesDone = !running || (newGame && (preview?.notes ?? []).filter((n) => !WORLD.test(n.name)).length >= (preview?.cast?.length ?? Infinity));
  const layout = useMemo(() => {
    if (!size.width) return { placed: [] as Placed[], height: size.height };
    const fresh = edges !== board.current.edges && notesDone;
    const out = gridLayout(
      shown.map((c) => ({ name: c.name, meets: c.meets.map((m) => m.who), world: c.world })),
      { width: size.width, height: roomH, cardW: CARD_W, cardH, gapX: GAP_X, gapY: GAP_Y },
      fresh ? undefined : board.current.cells,
    );
    board.current.cells = out.cells;
    if (fresh) board.current.edges = edges;
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shape, size.width, roomH, cardH, projectLoads, newGame, notesDone]);
  const placed = layout.placed;
  const area = Math.max(layout.height, size.height);
  const at = new Map(placed.map((p) => [p.name, p]));


  // A character that turns up while a game is being built flies in from where it stands on the stage.
  const seen = useRef<{ loads: number; names: Set<string> }>({ loads: -1, names: new Set() });
  const cards = useRef(new Map<string, HTMLButtonElement>());
  // Where each card was last drawn: a card that moves glides there (only its transform animates).
  const was = useRef(new Map<string, Placed>());
  useLayoutEffect(() => {
    let tallest = 0;
    for (const el of cards.current.values()) tallest = Math.max(tallest, el.offsetHeight);
    if (tallest && Math.abs(tallest - cardH) > 2) setCardH(tallest);
    const glide = !reduceMotion();
    for (const p of placed) {
      const before = was.current.get(p.name);
      const el = cards.current.get(p.name);
      if (glide && before && el && (before.x !== p.x || before.y !== p.y)) {
        el.animate([{ transform: `translate(${before.x - p.x}px, ${before.y - p.y}px)` }, { transform: 'none' }], { duration: 320, easing: 'cubic-bezier(0.65, 0, 0.35, 1)' });
      }
    }
    was.current = new Map(placed.map((p) => [p.name, p]));
  }, [placed, cardH]);
  useLayoutEffect(() => {
    const names = shown.map((c) => c.name);
    if (seen.current.loads !== projectLoads) {
      seen.current = { loads: projectLoads, names: new Set(running ? [] : names) };
      if (!running) return;
    }
    const fresh = shown.filter((c) => !seen.current.names.has(c.name) && at.has(c.name));
    for (const c of fresh) seen.current.names.add(c.name);
    if (!running || reduceMotion()) return;
    fresh.forEach((c, i) => {
      const el = cards.current.get(c.name);
      const from = c.world ? null : stagePoint(c);
      if (!el) return;
      if (!from) {
        el.animate([{ transform: 'scale(0.96)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 220, delay: i * 50, easing: 'cubic-bezier(0.2, 0, 0, 1)', fill: 'backwards' });
        return;
      }
      const r = el.getBoundingClientRect();
      const dx = from.x - (r.left + r.width / 2);
      const dy = from.y - (r.top + r.height / 2);
      // Out of the engine: it leaves from the top of its jump, one after another (as the engine lets them out).
      el.animate(
        [
          { transform: `translate(${dx}px, ${dy}px) scale(${from.engine ? 0.58 : 0.4})`, opacity: 0 },
          { transform: `translate(${dx}px, ${dy}px) scale(${from.engine ? 0.58 : 0.42})`, opacity: 1, offset: from.engine ? 0.03 : 0.12 },
          { transform: 'none', opacity: 1 },
        ],
        { duration: from.engine ? 620 : 560, delay: from.engine ? LAUNCH_HANG_MS + i * 640 : i * 50, easing: 'cubic-bezier(0.2, 0, 0, 1)', fill: 'backwards' },
      );
    });
  });

  // The picked character is always in view (vertically: the board may scroll).
  useEffect(() => {
    if (aim) cards.current.get(aim)?.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: reduceMotion() ? 'auto' : 'smooth' });
  }, [aim]);

  // Escape lets go of the picked character (not while a dialog or a menu is open: Escape is theirs).
  useEffect(() => {
    if (!aim) return;
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !document.querySelector('[role="dialog"], [role="menu"]')) setAim(null);
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [aim, setAim]);

  // The picked character goes when it leaves the game.
  useEffect(() => {
    if (aim && !running && !shown.some((c) => c.name === aim)) setAim(null);
  }, [aim, running, shown, setAim]);

  /** Arrow keys move between characters: to the nearest one that way. */
  const moveFocus = (from: string, e: ReactKeyboardEvent) => {
    const dir = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
    const a = at.get(from);
    if (!dir || !a) return;
    e.preventDefault();
    let best: { name: string; score: number } | null = null;
    for (const p of placed) {
      if (p.name === from) continue;
      const dx = p.x - a.x;
      const dy = p.y - a.y;
      const along = dx * dir[0] + dy * dir[1];
      if (along <= 0) continue;
      const across = Math.abs(dx * dir[1] - dy * dir[0]);
      const score = along + across * 2;
      if (!best || score < best.score) best = { name: p.name, score };
    }
    if (best) cards.current.get(best.name)?.focus();
  };

  // What happens when they meet, for the picked character only: hand-drawn arrows that draw themselves in.
  const lines: Array<{ key: string; label: string; d: string; d2: string; mid: { x: number; y: number }; spots: Array<{ x: number; y: number }> }> = [];
  if (aim) {
    for (const c of shown) {
      for (const m of c.meets) {
        if (c.name !== aim && m.who !== aim) continue;
        const a = at.get(c.name);
        const b = at.get(m.who);
        if (!a || !b) continue;
        const seg = between(a, b, CARD_W / 2 - 8, cardH / 2 - 6);
        const both = shown.find((x) => x.name === m.who)?.meets.some((y) => y.who === c.name);
        const seed = hashSeed(`${c.name}>${m.who}`);
        const sketch = sketchArrow(seg.from, seg.to, seed, both ? 0.24 : 0.12);
        lines.push({ key: `${c.name}>${m.who}`, label: m.then, d: sketch.d, d2: sketch.d2, mid: sketch.label, spots: sketch.spots });
      }
    }
    // Each line's words go in the first spot along it that covers no other words and no drawing.
    const taken: Array<{ x: number; y: number; w: number; h: number }> = placed.map((p) => ({ x: p.x, y: p.y - 8, w: CARD_W - 24, h: cardH - 22 }));
    // How much a label there would cover of what's already placed (0: nothing).
    const covers = (x: number, y: number, w: number, h: number) =>
      taken.reduce((sum, t) => sum + Math.max(0, (t.w + w) / 2 + 4 - Math.abs(t.x - x)) * Math.max(0, (t.h + h) / 2 + 2 - Math.abs(t.y - y)), 0);
    for (const l of lines) {
      if (!l.label) continue;
      const w = Math.min(180, l.label.length * 8 + 8);
      const h = l.label.length * 8 + 8 > 180 ? 38 : 20;
      let best = l.spots[0];
      let least = Infinity;
      for (const p of l.spots) {
        const c = covers(p.x, p.y, w, h);
        if (c < least - 0.5) ((least = c), (best = p));
        if (c === 0) break;
      }
      l.mid = best;
      taken.push({ x: l.mid.x, y: l.mid.y, w, h });
    }
  }
  // A change under way: the author's words wait over the character it's aimed at.
  const bubbleAt = running && wish?.aim && !newGame ? at.get(wish.aim) : undefined;
  const pickedAt = aim ? at.get(aim) : undefined;

  return (
    <div className="map" aria-label="Your game's characters">
      {older && (
        <div className="map-banner" role="status">
          <span>Viewing an earlier version{Date.now() - older.at > 60_000 ? ` · ${whenChanged(older.at)}` : ''}</span>
          <Key kind="accent" small disabled={running} onClick={() => void goToVersion(versions[0].id)}>
            Back to latest
          </Key>
        </div>
      )}
      <div className="map-mat" ref={matRef}>
        <div className="map-canvas" style={{ height: layout.height > roomH ? layout.height : '100%' }}>
          {shown.length === 0 && !running && (
            <div className="map-empty">
              <div className="map-empty-title">Your characters land here</div>
            </div>
          )}
          <svg className="map-lines" width={size.width} height={area} aria-hidden="true" key={aim ?? ''}>
            {pickedAt && <path className="map-ring" pathLength={1} d={sketchRing(pickedAt, CARD_W / 2 - 4, cardH / 2 - 2, hashSeed(aim!))} />}
            {lines.map((l, i) => (
              <g key={l.key} style={{ animationDelay: `${120 + i * 90}ms` }} className="map-sketch">
                <path className="map-sketch-line" pathLength={1} d={l.d} style={{ animationDelay: `${120 + i * 90}ms` }} />
                <path className="map-sketch-line faint" pathLength={1} d={l.d2} style={{ animationDelay: `${160 + i * 90}ms` }} />
              </g>
            ))}
          </svg>
          {lines
            .filter((l) => l.label)
            .map((l, i) => (
              <span key={l.key} className="map-note" style={{ left: l.mid.x, top: l.mid.y, animationDelay: `${380 + i * 90}ms` }}>
                <LineLabel text={l.label} />
              </span>
            ))}
          {bubbleAt && wish && (
            <div className="map-bubble" style={{ left: bubbleAt.x, top: bubbleAt.y - cardH / 2 - 26 }} role="status">
              {wish.words}
            </div>
          )}
          {[...shown]
            .sort((x, y) => (at.get(x.name)?.y ?? 0) - (at.get(y.name)?.y ?? 0) || (at.get(x.name)?.x ?? 0) - (at.get(y.name)?.x ?? 0))
            .map((c) => {
            const p = at.get(c.name);
            if (!p) return null;
            const isPicked = aim === c.name;
            const working = running && !newGame && (c.changing || isPicked);
            return (
              <button
                key={c.name}
                ref={(el) => {
                  if (el) cards.current.set(c.name, el);
                  else cards.current.delete(c.name);
                }}
                className={`map-node ${c.world ? 'world' : ''} ${c.world && c.picture.startsWith('data:image/svg') && is3d(project) ? 'scenery' : ''} ${isPicked ? 'picked' : ''} ${c.drawing ? 'drawing' : ''} ${working ? 'working' : ''}`}
                style={{ left: p.x - CARD_W / 2, top: p.y - cardH / 2, width: CARD_W, minHeight: cardH }}
                aria-pressed={isPicked}
                aria-label={`${c.name}${c.role ? `, ${c.role}` : ''}${c.does.length ? `: ${c.does.join(', ')}` : ''}${c.meets.length ? `. ${c.meets.map((m) => `Meets ${m.who}${m.then ? `: ${m.then}` : ''}`).join('. ')}` : ''}`}
                title={c.description || undefined}
                onClick={() => setAim(isPicked ? null : c.name)}
                onKeyDown={(e) => moveFocus(c.name, e)}
              >
                <span className="map-node-figure">
                  {c.picture ? (
                    <img className={three && !c.world ? 'map-model' : undefined} src={c.picture} alt="" draggable={false} />
                  ) : three && !c.world ? (
                    <svg className="map-model-slot" width="52" height="60" viewBox="0 0 52 60" aria-hidden="true">
                      <path fill="#b4acdf" d="M26 3 49 16 26 29 3 16Z" />
                      <path fill="#9489cd" d="M3 16 26 29V56L3 43Z" />
                      <path fill="#6e62a8" d="M49 16 26 29V56L49 43Z" />
                    </svg>
                  ) : null}
                </span>
                <span className="map-node-name">{c.name}</span>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
