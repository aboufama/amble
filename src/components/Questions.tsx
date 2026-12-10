import { useEffect, useRef, useState } from 'react';
import { useStore } from '../store';
import { submitAnswers, writeAnswer } from '../asking';
import { cancelCompile } from '../actions';
import { removeGame } from '../games';
import { MicKey, useDictation } from './Dictation';

/**
 * Before a new game is written: open questions about the idea, one after another, each answered in
 * the author's own words (no suggestions: the ideas are theirs). The game is built after the last
 * answer, and the answers go into its code and its art.
 */
export function Questions() {
  const ask = useStore((s) => s.ask);
  const [at, setAt] = useState(0);
  const [nudge, setNudge] = useState(false);
  const boxRef = useRef<HTMLTextAreaElement>(null);
  const showing = Boolean(ask?.first && !ask.done);
  const questions = ask?.questions ?? null;

  useEffect(() => {
    setAt(0);
  }, [questions]);
  useEffect(() => {
    if (questions?.length) boxRef.current?.focus();
    setNudge(false);
  }, [questions, at]);
  useEffect(() => {
    if (!nudge) return;
    const t = window.setTimeout(() => setNudge(false), 2000);
    return () => window.clearTimeout(t);
  }, [nudge]);

  // Talking instead of typing: what is said is the answer to the question showing.
  const spoken = String(ask?.answers[at] ?? '');
  const talk = useDictation(spoken, (text) => writeAnswer(at, text.replace(/\n/g, ' ')), 200);

  if (!showing || !ask) return null;
  const q = questions?.[at];
  const answer = String(ask.answers[at] ?? '');
  const last = Boolean(questions && at === questions.length - 1);

  // Cancel: nothing is built. A game that was never made isn't left behind as an empty one: back to Home it goes.
  const cancel = () => {
    const game = useStore.getState().project;
    cancelCompile();
    if (game.compiled?.code.length) return;
    void removeGame(game.id)
      .catch(() => undefined)
      .then(() => useStore.getState().openHome(true));
  };

  const next = () => {
    if (!questions) return;
    talk.stop();
    if (!answer.trim()) {
      setNudge(false);
      requestAnimationFrame(() => setNudge(true));
      boxRef.current?.focus();
      return;
    }
    if (last) submitAnswers();
    else setAt(at + 1);
  };

  return (
    <section className="questions" role="dialog" aria-modal="false" aria-label="Questions about your game">
      <form
        className="questions-card"
        onSubmit={(e) => {
          e.preventDefault();
          next();
        }}
      >
        {!questions || !q ? (
          <div className="questions-loading" role="status">
            <span className="questions-spinner" aria-hidden="true" />
            Thinking of questions…
          </div>
        ) : (
          <div className="question" key={at}>
            <div className="question-step" aria-hidden="true">
              {questions.map((_, i) => (
                <span key={i} className={`question-dot ${i < at ? 'done' : i === at ? 'now' : ''}`} />
              ))}
              <span className="question-count">
                {at + 1} of {questions.length}
              </span>
            </div>
            <label className="question-ask" htmlFor="question-answer">
              {q.ask}
            </label>
            <div className="question-answer-row">
              <textarea
                id="question-answer"
                ref={boxRef}
                className={`question-answer ${nudge ? 'shake' : ''}`}
                rows={2}
                maxLength={200}
                value={answer}
                placeholder={talk.writing ? 'Writing what you said…' : talk.listening ? 'Listening… say your answer' : nudge ? (talk.supported ? 'Type or say an answer first' : 'Write an answer first') : talk.supported ? 'Type your answer, or press the microphone and say it' : 'Write your answer'}
                onChange={(e) => {
                  talk.stop();
                  writeAnswer(at, e.target.value.replace(/\n/g, ' '));
                  setNudge(false);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    next();
                  }
                }}
              />
              <MicKey dictation={talk} what="your answer" />
            </div>
          </div>
        )}
        <footer className="questions-foot">
          <button type="button" className="questions-cancel" onClick={cancel}>
            Cancel
          </button>
          <span className="questions-space" />
          {at > 0 && (
            <button
              type="button"
              className="questions-back"
              onClick={() => {
                talk.stop();
                setAt(at - 1);
              }}
            >
              Back
            </button>
          )}
          <button type="submit" className="questions-build" disabled={!questions}>
            {last ? 'Build my game' : 'Next'}
          </button>
        </footer>
      </form>
    </section>
  );
}
