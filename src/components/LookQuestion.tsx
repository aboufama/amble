import { useEffect, useMemo, useRef, useState } from 'react';
import { useStore } from '../store';
import { setStyle, startGame } from '../actions';
import { removeGame } from '../games';
import { STYLE_PRESETS, type StylePreset } from '../project/styles';
import { StyleArt } from './StyleArt';

/** How many art styles are offered at a time. */
const STYLES_SHOWN = 8;

/**
 * Some of the styles, picked and ordered by chance: there are more styles than places, and no style
 * is favoured by where it stands (the first place is the one a hurried press lands on).
 */
function someStyles(count: number): StylePreset[] {
  const all = [...STYLE_PRESETS];
  for (let i = all.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [all[i], all[j]] = [all[j], all[i]];
  }
  return all.slice(0, count);
}

/** A picture of each kind of world: one of Amble's own 2D games, and its 3D one. */
const WORLDS = [
  { mode: '2d', name: '2D', picture: 'demos/disco-rex.jpg' },
  { mode: '3d', name: '3D', picture: 'demos/ember-sky-run.jpg' },
] as const;

/**
 * The first questions about a new game, asked right after "Make my game" and before anything is
 * written: 2D or 3D (a picture of each to press), then what it should look like (a picture of each
 * of eight art styles, drawn by chance from all of them, the author's own words, or "Amble picks"). A press each and the game is on its way: the
 * kind of world is the project's, and the look becomes the stage's `art style:` block, as the style
 * knob in the editor would write it, and can be changed there.
 * (Both used to be controls on Home, beside the idea: more to read before starting.)
 */
export function LookQuestion() {
  const open = useStore((s) => s.look);
  const guessed = useStore((s) => (s.project.mode === '3d' ? '3d' : '2d'));
  /** Which question is showing: the kind of world, then the look. */
  const [step, setStep] = useState<'world' | 'look'>('world');
  const [own, setOwn] = useState('');
  const box = useRef<HTMLInputElement>(null);
  const first = useRef<HTMLButtonElement>(null);
  // Drawn afresh each time the question opens.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const styles = useMemo(() => someStyles(STYLES_SHOWN), [open]);

  useEffect(() => {
    if (!open) return;
    setOwn('');
    setStep('world');
  }, [open]);
  useEffect(() => {
    // The question has the keys: its first choice is a press of Enter away, and Escape cancels.
    if (open) first.current?.focus({ preventScroll: true });
  }, [open, step]);

  if (!open) return null;

  /** 2D or 3D: the game is made as that. */
  const world = (mode: '2d' | '3d') => {
    useStore.getState().update((p) => {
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
    setStyle(words);
    useStore.getState().setLook(false);
    // (A moment, so the style is in the stage's blocks before the build reads them.)
    window.setTimeout(startGame, 50);
  };

  // Cancel: nothing is built, and the game that was never made isn't left behind: back to Home.
  const cancel = () => {
    const game = useStore.getState().project;
    useStore.getState().setLook(false);
    if (game.compiled?.code.length) return;
    void removeGame(game.id)
      .catch(() => undefined)
      .then(() => useStore.getState().openHome(true));
  };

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
            <span className="question-ask" id="world-ask">
              2D or 3D?
            </span>
            <div className="look-worlds" role="group" aria-labelledby="world-ask">
              {WORLDS.map((w) => (
                <button key={w.mode} ref={w.mode === guessed ? first : undefined} type="button" className="look-world" onClick={() => world(w.mode)}>
                  <img src={w.picture} alt="" draggable={false} />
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
              {styles.map((p, i) => (
                <button key={p.id} ref={i === 0 ? first : undefined} type="button" className="look-style" title={p.words} onClick={() => choose(p.words)}>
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
