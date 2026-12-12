import { useEffect, useMemo, useRef, useState } from 'react';
import { UNTITLED } from '../project/idea';
import { useStore } from '../store';
import { setStyle, startGame } from '../actions';
import { cancelNewGame } from '../games';
import { STYLE_PRESETS, type StylePreset } from '../project/styles';
import { StyleArt } from './StyleArt';
import { WorldArt } from './WorldArt';

/** How many art styles are offered at a time. */
const STYLES_SHOWN = 8;

/**
 * Some of the styles, picked and ordered by chance: there are more styles than places, and no style
 * is favoured by where it stands (the first place is the one a hurried press lands on).
 */
function someStyles(count: number): StylePreset[] {
  const mix = <T,>(list: T[]): T[] => {
    for (let i = list.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [list[i], list[j]] = [list[j], list[i]];
    }
    return list;
  };
  // Two are always offered (the two most asked for by name); the rest of the places go to the others by chance.
  const always = STYLE_PRESETS.filter((p) => ALWAYS.includes(p.id));
  const others = mix(STYLE_PRESETS.filter((p) => !ALWAYS.includes(p.id)));
  return mix([...always, ...others.slice(0, Math.max(0, count - always.length))]);
}

/** The looks that are always among those offered. */
const ALWAYS = ['realistic', 'lowpoly'];

/** The two kinds of world, each with a picture that says which it is (WorldArt.tsx). */
const WORLDS = [
  { mode: '2d', name: '2D' },
  { mode: '3d', name: '3D' },
] as const;

/**
 * The first questions about a new game, asked right after "Make my game" and before anything is
 * written: 2D or 3D (a drawing of each to press), then what it should look like (a picture of each
 * of eight art styles, drawn by chance from all of them, the author's own words, or "Amble picks"). A press each and the game is on its way: the
 * kind of world is the project's, and the look becomes the stage's `art style:` block, as the style
 * knob in the editor would write it, and can be changed there.
 * (Both used to be controls on Home, beside the idea: more to read before starting.)
 */
export function LookQuestion() {
  const name = useStore(s => s.project.title);
  const title = name === UNTITLED ? '' : name;
  const named = Boolean(title.trim() && title.trim() !== UNTITLED);
  const open = useStore((s) => s.look);
  /** Which question is showing: the kind of world, then the look. */
  const [step, setStep] = useState<'world' | 'look'>('world');
  const [own, setOwn] = useState('');
  const box = useRef<HTMLInputElement>(null);
  // Drawn afresh each time the question opens.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const styles = useMemo(() => someStyles(STYLES_SHOWN), [open]);

  useEffect(() => {
    if (!open) return;
    setOwn('');
    setStep('world');
  }, [open]);
  const card = useRef<HTMLFormElement>(null);
  /** When the question showing appeared. */
  const shownAt = useRef(0);
  useEffect(() => {
    // The card has the keys (Escape cancels, Tab reaches the choices), but no choice has them yet: an Enter
    // still on its way from the idea box, or pressed twice, must not pick an answer nobody has seen.
    if (open) (card.current?.querySelector<HTMLInputElement>('.game-name input') ?? card.current)?.focus({ preventScroll: true });
    shownAt.current = performance.now();
  }, [open, step]);

  if (!open) return null;

  /** A press that comes right after a question appeared is the second half of a double press on the one before: not an answer. */
  const tooSoon = () => performance.now() - shownAt.current < 450;

  /** 2D or 3D: the game is made as that. */
  const world = (mode: '2d' | '3d') => {
    if (!named || tooSoon()) return;
    useStore.getState().update((p) => {
      p.title = title.trim();
      if (mode === '3d') {
        p.mode = '3d';
        p.engine3d = 1;
      } else {
        p.mode = '2d';
        delete p.engine3d;
      }
    });
    setStep('look');
  };

  const choose = (words: string) => {
    if (tooSoon()) return;
    if (!named) return setStep('world');
    setStyle(words);
    useStore.getState().setLook(false);
    // (A moment, so the style is in the stage's blocks before the build reads them.)
    window.setTimeout(startGame, 50);
  };

  // Cancel: nothing is built (games.ts: an empty project is left as it was; an idea from Home leaves nothing).
  const cancel = () => void cancelNewGame();

  return (
    <section
      className="questions"
      role="dialog"
      aria-modal="false"
      aria-label={step === 'world' ? '2D or 3D' : 'What your game looks like'}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.stopPropagation();
          cancel();
        }
      }}
    >
      <form
        ref={card}
        tabIndex={-1}
        className="questions-card"
        onSubmit={(e) => {
          e.preventDefault();
          if (step !== 'look') return;
          if (own.trim()) choose(own.trim());
          else box.current?.focus();
        }}
      >
        {step === 'world' ? (
          <div className="question" key="world">
            <label className="game-name">
              Name your game
              <input required className="look-own-words" value={title} maxLength={60} placeholder="Game name"
                onChange={e => useStore.getState().update(p => { p.title = e.target.value; })} />
            </label>
            <span className="question-ask" id="world-ask">
              2D or 3D?
            </span>
            <div className="look-worlds" role="group" aria-labelledby="world-ask">
              {WORLDS.map((w) => (
                <button key={w.mode} disabled={!named} type="button" className="look-world" onClick={() => world(w.mode)}>
                  <WorldArt mode={w.mode} />
                  <span className="look-world-name">{w.name}</span>
                </button>
              ))}
            </div>
          </div>
        ) : (
          <div className="question" key="look">
            <span className="question-ask" id="look-ask">
              What should it look like?
            </span>
            <div className="look-styles" role="group" aria-labelledby="look-ask">
              {styles.map((p) => (
                <button key={p.id} type="button" className="look-style" title={p.words} onClick={() => choose(p.words)}>
                  <StyleArt id={p.id} />
                  <span className="look-style-name">{p.label}</span>
                </button>
              ))}
            </div>
            <div className="look-own">
              <input ref={box} className="look-own-words" value={own} maxLength={200} placeholder="Or type your own look" aria-label="Your own look, in your words" onChange={(e) => setOwn(e.target.value)} />
            </div>
          </div>
        )}
        <footer className="questions-foot">
          <button type="button" className="questions-cancel" onClick={cancel}>
            Cancel
          </button>
          <span className="questions-space" />
          {step === 'look' && (
            <>
              <button type="button" className="questions-back" onClick={() => setStep('world')}>
                Back
              </button>
              <button type="button" className="questions-back" onClick={() => choose('')}>
                Amble picks
              </button>
              <button type="submit" className="questions-build" disabled={!own.trim()}>
                Next
              </button>
            </>
          )}
        </footer>
      </form>
    </section>
  );
}
