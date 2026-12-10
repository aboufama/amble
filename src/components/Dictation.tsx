/**
 * Talking instead of typing: a microphone key beside a text box. Press it and say the words; they
 * appear in the box as they are heard, and the author reads them (or has them read) before pressing
 * the button that sends them. Press it again, or stop talking for a few seconds, and it stops listening.
 *
 * The listening is the browser's own (the Web Speech API: Chrome, Edge and Safari have it, Firefox
 * doesn't, and there the key isn't shown). The browser asks for the microphone the first time, and
 * sends what it hears to its maker's speech service to be turned into words; Amble's server never
 * gets the sound.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { useStore } from '../store';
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

/** Can this browser listen? */
export const canDictate = (): boolean => Boolean(recognition());

/** How long it keeps listening with nothing new heard: before the first word, and after the last. */
const WAIT_FOR_FIRST_MS = 9000;
const WAIT_AFTER_LAST_MS = 3500;

/** The one box being talked to: starting another stops it. */
let stopOther: (() => void) | null = null;

export interface Dictation {
  supported: boolean;
  listening: boolean;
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
  const rec = useRef<Recognition | null>(null);
  const timer = useRef<number | null>(null);
  // The newest of each, for the listener that was set up when the key was pressed.
  const now = useRef({ value, onChange, maxLength });
  now.current = { value, onChange, maxLength };

  // Done talking (the key pressed again, or a few seconds of quiet): the last words still come in.
  const finish = useCallback(() => {
    if (timer.current !== null) window.clearTimeout(timer.current);
    timer.current = null;
    try {
      rec.current?.stop();
    } catch {
      /* it had stopped already */
    }
  }, []);

  // The box has moved on (typed in, sent, another question): what is still on its way isn't written.
  const stop = useCallback(() => {
    if (timer.current !== null) window.clearTimeout(timer.current);
    timer.current = null;
    const r = rec.current;
    if (!r) return;
    r.onresult = null;
    try {
      r.abort();
    } catch {
      /* it had stopped already */
    }
  }, []);

  const start = useCallback(() => {
    const Recognizer = recognition();
    if (!Recognizer) return;
    stopOther?.();
    const r = new Recognizer();
    const before = now.current.value;
    r.lang = navigator.language || 'en-US';
    r.continuous = true;
    r.interimResults = true;
    r.maxAlternatives = 1;
    const wait = (ms: number) => {
      if (timer.current !== null) window.clearTimeout(timer.current);
      timer.current = window.setTimeout(finish, ms);
    };
    r.onresult = (event) => {
      let said = '';
      for (let i = 0; i < event.results.length; i++) said += `${event.results[i][0].transcript} `;
      now.current.onChange(joinSpoken(before, said, now.current.maxLength));
      wait(WAIT_AFTER_LAST_MS);
    };
    r.onerror = (event) => {
      const why = whyNotHeard(event.error);
      if (why) useStore.getState().notify(why, 'error');
    };
    r.onend = () => {
      if (timer.current !== null) window.clearTimeout(timer.current);
      timer.current = null;
      if (rec.current === r) rec.current = null;
      if (stopOther === stop) stopOther = null;
      setListening(false);
    };
    try {
      r.start();
    } catch {
      return;
    }
    rec.current = r;
    stopOther = stop;
    setListening(true);
    wait(WAIT_FOR_FIRST_MS);
  }, [finish, stop]);

  // The box goes away: so does its listening.
  useEffect(
    () => () => {
      if (timer.current !== null) window.clearTimeout(timer.current);
      try {
        rec.current?.abort();
      } catch {
        /* gone already */
      }
    },
    [],
  );

  const toggle = useCallback(() => (rec.current ? finish() : start()), [start, finish]);
  return { supported: canDictate(), listening, toggle, stop };
}

/**
 * The microphone key. With `label`, it says "Talk" (and "Listening" while it listens): the Home box,
 * where it has to be found by someone who has never seen it. Without, it is the icon alone.
 */
export function MicKey({ dictation, label = false, disabled = false, what }: { dictation: Dictation; label?: boolean; disabled?: boolean; what: string }) {
  if (!dictation.supported) return null;
  const on = dictation.listening;
  return (
    <button
      type="button"
      className={`mic-key ${label ? 'mic-key--label' : ''} ${on ? 'on' : ''}`}
      aria-pressed={on}
      aria-label={on ? 'Stop listening' : `Say ${what} instead of typing`}
      title={on ? 'Listening. Press to stop.' : `Say ${what} instead of typing`}
      disabled={disabled}
      onClick={dictation.toggle}
    >
      <span className="mic-key-icon">
        <Icon name="mic" size={label ? 20 : 18} />
      </span>
      {label && <span className="mic-key-word">{on ? 'Listening' : 'Talk'}</span>}
    </button>
  );
}
