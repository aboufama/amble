import { useEffect, useRef, useState } from 'react';
import { useStore } from '../store';
import { setStyle, startGame } from '../actions';
import { removeGame } from '../games';
import { STYLE_PRESETS } from '../project/styles';
import { MicKey, useDictation } from './Dictation';

/**
 * The first question about a new game, asked right after "Make my game" and before anything is
 * written: what it should look like. A picture of each art style to press, the author's own words
 * (typed or said), or "Amble picks". One press and the game is on its way: the choice becomes the
 * stage's `art style:` block, as the style knob in the editor would write it, and can be changed there.
 * (It used to be a knob on Home, beside the idea: one more thing to read before starting.)
 */
export function LookQuestion() {
  const open = useStore((s) => s.look);
  const [own, setOwn] = useState('');
  const box = useRef<HTMLInputElement>(null);
  const talk = useDictation(own, setOwn, 200);

  const first = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    setOwn('');
    // The question has the keys: the first look is a press of Enter away, and Escape cancels.
    first.current?.focus({ preventScroll: true });
  }, [open]);

  if (!open) return null;

  const choose = (words: string) => {
    talk.stop();
    setStyle(words);
    useStore.getState().setLook(false);
    // (A moment, so the style is in the stage's blocks before the build reads them.)
    window.setTimeout(startGame, 50);
  };

  // Cancel: nothing is built, and the game that was never made isn't left behind: back to Home.
  const cancel = () => {
    talk.stop();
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
      aria-label="What your game looks like"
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
          if (own.trim()) choose(own.trim());
          else box.current?.focus();
        }}
      >
        <div className="question">
          <span className="question-ask" id="look-ask">
            What should it look like?
          </span>
          <div className="look-styles" role="group" aria-labelledby="look-ask">
            {STYLE_PRESETS.map((p, i) => (
              <button key={p.id} ref={i === 0 ? first : undefined} type="button" className="look-style" title={p.words} onClick={() => choose(p.words)}>
                <span className="style-swatch" data-style={p.id} aria-hidden="true" />
                <span className="look-style-name">{p.label}</span>
              </button>
            ))}
          </div>
          <div className="question-answer-row look-own">
            <input
              ref={box}
              className="look-own-words"
              value={own}
              maxLength={200}
              placeholder={talk.writing ? 'Writing what you said…' : talk.listening ? 'Listening… say how it looks' : talk.supported ? 'Or type or say your own look' : 'Or type your own look'}
              aria-label="Your own look, in your words"
              onChange={(e) => {
                talk.stop();
                setOwn(e.target.value);
              }}
            />
            <MicKey dictation={talk} what="how it looks" />
          </div>
        </div>
        <footer className="questions-foot">
          <button type="button" className="questions-cancel" onClick={cancel}>
            Cancel
          </button>
          <span className="questions-space" />
          <button type="button" className="questions-back" onClick={() => choose('')}>
            Amble picks
          </button>
          <button type="submit" className="questions-build" disabled={!own.trim()}>
            Next
          </button>
        </footer>
      </form>
    </section>
  );
}
