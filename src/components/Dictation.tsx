/**
 * Talking instead of typing: a microphone key beside a text box. Press it and say the words; they
 * go in the box, and the author reads them (or has them read) before pressing the button that
 * sends them. Press it again, or stop talking for a moment, and it stops listening.
 *
 * Two ways of listening, and the author never chooses:
 *  - the browser's own (the Web Speech API, in Chrome, Edge and Safari): the words appear as they
 *    are said. The browser sends the sound to its maker's speech service; Amble's server never gets it.
 *  - on this computer (src/speech): where the browser has no listening of its own (Firefox), or it
 *    can't reach its service (Brave, a network that blocks it), the microphone is recorded and a
 *    model in the browser writes the words when the talking stops. Nothing is sent anywhere. Once
 *    the browser's own has failed, this browser uses the model from then on.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { useStore } from '../store';
import { canListenHere, record, type Recording } from '../speech/listen';
import { Icon } from './Keys';
import { joinSpoken, whyNotHeard } from './dictationText';

interface SpokenResult {
  isFinal: boolean;
  0: { transcript: string };
}
interface Recognition {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  start(): void;
  stop(): void;
  abort(): void;
  onresult: ((event: { results: ArrayLike<SpokenResult> }) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
}

function recognition(): (new () => Recognition) | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as { SpeechRecognition?: new () => Recognition; webkitSpeechRecognition?: new () => Recognition };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

const HERE = 'amble:talk';

/** Has the browser's own listening failed here before? (Then the model on this computer listens.) */
function ownFailed(): boolean {
  try {
    return localStorage.getItem(HERE) === 'here';
  } catch {
    return false;
  }
}

/** Which way this browser listens: its own, the model on this computer, or not at all. */
function way(): 'own' | 'here' | null {
  if (recognition() && !ownFailed()) return 'own';
  return canListenHere() ? 'here' : recognition() ? 'own' : null;
}

/** Can this browser listen? */
export const canDictate = (): boolean => way() !== null;

/** The browser's listening couldn't reach its service (not: the microphone was refused, nothing was said). */
const serviceFailed = (error: string) => error === 'network' || error === 'service-not-allowed' || error === 'language-not-supported';

/** How long it keeps listening with nothing new heard: before the first word, and after the last. */
const WAIT_FOR_FIRST_MS = 9000;
const WAIT_AFTER_LAST_MS = 3500;
/** The longest one turn of listening lasts, whatever is heard: in a room full of voices there is never a quiet moment. */
const LONGEST_MS = 30_000;

/** The one box being talked to: starting another stops it. */
let stopOther: (() => void) | null = null;

export interface Dictation {
  supported: boolean;
  listening: boolean;
  /** What was said is being written (the model on this computer is at work). */
  writing: boolean;
  toggle(): void;
  /** Stops listening at once, and nothing more is written (the author started typing, or sent the words). */
  stop(): void;
}

/**
 * Listening for one text box. `value` is what the box holds, `onChange` writes it; what is said is
 * added after what was there when the key was pressed.
 */
export function useDictation(value: string, onChange: (text: string) => void, maxLength: number): Dictation {
  const [listening, setListening] = useState(false);
  const [writing, setWriting] = useState(false);
  const rec = useRef<Recognition | null>(null);
  const tape = useRef<Recording | null>(null);
  /** Each press of the key is a turn: words that arrive for an earlier one are not written. */
  const turn = useRef(0);
  const timer = useRef<number | null>(null);
  // The newest of each, for the listener that was set up when the key was pressed.
  const now = useRef({ value, onChange, maxLength });
  now.current = { value, onChange, maxLength };

  const clearWait = () => {
    if (timer.current !== null) window.clearTimeout(timer.current);
    timer.current = null;
  };

  // Done talking (the key pressed again, or a few seconds of quiet): the last words still come in.
  const finish = useCallback(() => {
    clearWait();
    tape.current?.finish();
    try {
      rec.current?.stop();
    } catch {
      /* it had stopped already */
    }
  }, []);

  // The box has moved on (typed in, sent, another question): what is still on its way isn't written.
  const stop = useCallback(() => {
    clearWait();
    turn.current++;
    tape.current?.cancel();
    tape.current = null;
    setWriting(false);
    // The key goes back up now: the listener's own end comes later, and for a turn that is over.
    setListening(false);
    if (stopOther === stop) stopOther = null;
    const r = rec.current;
    rec.current = null;
    if (!r) return;
    r.onresult = null;
    try {
      r.abort();
    } catch {
      /* it had stopped already */
    }
  }, []);

  /** Listening on this computer: recorded, then written by the model when the talking stops. */
  const startHere = useCallback(
    (before: string) => {
      const mine = ++turn.current;
      const done = () => {
        if (turn.current !== mine) return false;
        tape.current = null;
        if (stopOther === stop) stopOther = null;
        setListening(false);
        setWriting(false);
        return true;
      };
      stopOther = stop;
      setListening(true);
      void record({
        onWriting: () => {
          if (turn.current !== mine) return;
          setListening(false);
          setWriting(true);
        },
        onDone: (text) => {
          if (done() && text) now.current.onChange(joinSpoken(before, text, now.current.maxLength));
        },
        onError: (why) => {
          if (!done()) return;
          if (why === 'quiet') useStore.getState().notify("I didn't hear anything. Press the microphone and try again.", 'info');
          else useStore.getState().notify(why === 'microphone' ? whyNotHeard('not-allowed')! : "Talking isn't working on this computer. You can type instead.", 'error');
        },
      }).then((recording) => {
        // (No recording: the microphone was refused, and the key is up again.)
        if (!recording) return;
        // (Stopped while the browser was still asking for the microphone.)
        if (turn.current !== mine) recording.cancel();
        else tape.current = recording;
      });
    },
    [stop],
  );

  const start = useCallback(() => {
    const how = way();
    if (!how) return;
    stopOther?.();
    const before = now.current.value;
    if (how === 'here') return startHere(before);
    const Recognizer = recognition()!;
    const r = new Recognizer();
    const mine = ++turn.current;
    let failedService = false;
    r.lang = navigator.language || 'en-US';
    r.continuous = true;
    r.interimResults = true;
    r.maxAlternatives = 1;
    const wait = (ms: number) => {
      clearWait();
      timer.current = window.setTimeout(finish, ms);
    };
    const longest = window.setTimeout(() => rec.current === r && finish(), LONGEST_MS);
    r.onresult = (event) => {
      let said = '';
      for (let i = 0; i < event.results.length; i++) said += `${event.results[i][0].transcript} `;
      now.current.onChange(joinSpoken(before, said, now.current.maxLength));
      wait(WAIT_AFTER_LAST_MS);
    };
    r.onerror = (event) => {
      // The browser can't reach its speech service: from now on this browser listens on this computer.
      if (serviceFailed(event.error) && canListenHere()) {
        failedService = true;
        try {
          localStorage.setItem(HERE, 'here');
        } catch {
          /* it finds out again next visit */
        }
        return;
      }
      const why = whyNotHeard(event.error);
      if (why) useStore.getState().notify(why, 'error');
    };
    r.onend = () => {
      window.clearTimeout(longest);
      if (rec.current === r) clearWait();
      if (rec.current === r) rec.current = null;
      if (turn.current !== mine) return;
      // The key was pressed and the author is waiting to talk: the model takes over without another press.
      if (failedService) return startHere(before);
      if (stopOther === stop) stopOther = null;
      setListening(false);
    };
    try {
      r.start();
    } catch {
      window.clearTimeout(longest);
      return;
    }
    rec.current = r;
    stopOther = stop;
    setListening(true);
    wait(WAIT_FOR_FIRST_MS);
  }, [finish, stop, startHere]);

  // The box goes away: so does its listening.
  useEffect(
    () => () => {
      clearWait();
      turn.current++;
      tape.current?.cancel();
      try {
        rec.current?.abort();
      } catch {
        /* gone already */
      }
    },
    [],
  );

  const toggle = useCallback(() => (rec.current || tape.current ? finish() : start()), [start, finish]);
  return { supported: canDictate(), listening, writing, toggle, stop };
}

/**
 * The microphone key. With `label`, it says "Talk" ("Listening" while it listens, "Writing" while the words are worked out): the Home box,
 * where it has to be found by someone who has never seen it. Without, it is the icon alone.
 */
export function MicKey({ dictation, label = false, disabled = false, what }: { dictation: Dictation; label?: boolean; disabled?: boolean; what: string }) {
  if (!dictation.supported) return null;
  const on = dictation.listening;
  const busy = dictation.writing;
  return (
    <button
      type="button"
      className={`mic-key ${label ? 'mic-key--label' : ''} ${on ? 'on' : ''} ${busy ? 'writing' : ''}`}
      aria-pressed={on}
      aria-busy={busy}
      aria-label={busy ? 'Writing what you said' : on ? 'Stop listening' : `Say ${what} instead of typing`}
      title={busy ? 'Writing what you said' : on ? 'Listening. Press to stop.' : `Say ${what} instead of typing`}
      disabled={disabled || busy}
      onClick={dictation.toggle}
    >
      <span className="mic-key-icon">
        <Icon name="mic" size={label ? 20 : 18} />
      </span>
      {label && <span className="mic-key-word">{busy ? 'Writing' : on ? 'Listening' : 'Talk'}</span>}
    </button>
  );
}
