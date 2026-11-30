import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent } from 'react';
import type { Dial } from '../blocks/spec';
import { DIAL_STOPS } from '../project/controls';

interface GameDialProps {
  value: Dial;
  onChange(dial: Dial): void;
  /**
   * 'bar' (a top bar): a short track, the stop explained in a card under it. 'page' (the home
   * screen): a longer track, the card over it. Both show the stop's name beside the track.
   */
  look?: 'bar' | 'page';
  /** The stop being pointed at, dragged to or reached with the keyboard, to explain it elsewhere; null when none is. */
  onPreview?(dial: Dial | null): void;
  /** One more line for the card that explains a stop, if there is something to add. */
  note?(stop: Dial): string | undefined;
}

/** The last stop's number (the stops are 0 to LAST). */
const LAST = DIAL_STOPS.length - 1;
/** The thumb's width in px: its centre travels from one end of the rail to the other (see .dial-thumb). */
const THUMB = 16;

const clamp = (n: number) => Math.min(LAST, Math.max(0, n));

/**
 * The dial: how much of the game Amble makes from the game: line, in five stops from "My blocks"
 * (nothing) to "Grand". A slider: drag the thumb, or press anywhere on the track and drag, and it
 * snaps to the nearest stop when let go. The arrow keys (and Home and End) move it a stop at a time.
 * While a finger or the mouse moves it, the thumb follows by a transform only (no layout).
 */
export function GameDial({ value, onChange, look = 'bar', onPreview, note }: GameDialProps) {
  const track = useRef<HTMLDivElement>(null);
  /** The pointer that holds the thumb, while one does. */
  const holder = useRef<number | null>(null);
  const [dragging, setDragging] = useState(false);
  /** The stop the dragged thumb would land on (null when it isn't being dragged). */
  const [landing, setLanding] = useState<Dial | null>(null);
  /** The stop under the mouse, while it is over the track. */
  const [hover, setHover] = useState<Dial | null>(null);
  /** Is the dial focused from the keyboard? (Its stop is explained then, as one pointed at.) */
  const [keyboard, setKeyboard] = useState(false);
  const shown = landing ?? hover ?? (keyboard ? value : null);

  useEffect(() => onPreview?.(shown), [shown, onPreview]);

  /** Where the pointer is along the rail, in stops (0 to LAST, fractional). */
  const along = (e: PointerEvent) => {
    const r = track.current!.getBoundingClientRect();
    return clamp(((e.clientX - r.left - THUMB / 2) / Math.max(1, r.width - THUMB)) * LAST);
  };
  /** Puts the thumb (and the fill) there, at once: a custom property that only transforms read. */
  const place = (at: number) => track.current?.style.setProperty('--dial-pos', String(at));

  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || holder.current !== null) return;
    // No text selection, no scrolling on touch (touch-action is none too); the dial takes the focus.
    e.preventDefault();
    e.currentTarget.focus({ preventScroll: true });
    e.currentTarget.setPointerCapture(e.pointerId);
    holder.current = e.pointerId;
    const at = along(e);
    place(at);
    setDragging(true);
    setLanding(Math.round(at) as Dial);
    setKeyboard(false);
  };

  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    const at = along(e);
    if (holder.current === e.pointerId) {
      place(at);
      setLanding(Math.round(at) as Dial);
    } else if (holder.current === null && e.pointerType === 'mouse') setHover(Math.round(at) as Dial);
  };

  /** Lets go: on the nearest stop, or back where it was when the gesture was cancelled. */
  const letGo = (e: PointerEvent<HTMLDivElement>, keep: boolean) => {
    if (holder.current !== e.pointerId) return;
    holder.current = null;
    const next = keep ? (Math.round(along(e)) as Dial) : value;
    // It snaps there with a short ease (the transition comes back with the drag's end).
    place(next);
    setDragging(false);
    setLanding(null);
    if (next !== value) onChange(next);
  };

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const to = ({ ArrowRight: value + 1, ArrowUp: value + 1, ArrowLeft: value - 1, ArrowDown: value - 1, PageUp: value + 1, PageDown: value - 1, Home: 0, End: LAST } as Record<string, number>)[e.key];
    if (to === undefined || e.metaKey || e.ctrlKey || e.altKey) return;
    // The dial has the keys: not the game on the stage, and not the block editor.
    e.preventDefault();
    e.stopPropagation();
    const next = clamp(to) as Dial;
    place(next);
    setKeyboard(true);
    if (next !== value) onChange(next);
  };

  const stop = DIAL_STOPS[landing ?? value];
  return (
    <div className={`dial dial-${look}`}>
      <div
        ref={track}
        className={`dial-track ${dragging ? 'dragging' : ''}`}
        role="slider"
        tabIndex={0}
        aria-label="Dial: how much of the game Amble makes"
        aria-orientation="horizontal"
        aria-valuemin={0}
        aria-valuemax={LAST}
        aria-valuenow={value}
        aria-valuetext={DIAL_STOPS[value].label}
        aria-description={DIAL_STOPS[value].hint}
        style={{ '--dial-pos': value, '--dial-last': LAST } as CSSProperties}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={(e) => letGo(e, true)}
        onPointerCancel={(e) => letGo(e, false)}
        onLostPointerCapture={(e) => letGo(e, false)}
        onPointerLeave={() => setHover(null)}
        onKeyDown={onKeyDown}
        // Reached with the keyboard, the dial's stop is explained like one pointed at (a click only sets it).
        onFocus={(e) => setKeyboard(e.currentTarget.matches(':focus-visible'))}
        onBlur={() => setKeyboard(false)}
      >
        <span className="dial-rail">
          <span className="dial-fill" />
        </span>
        {DIAL_STOPS.slice(1, -1).map((s) => (
          <span key={s.dial} className="dial-notch" style={{ '--stop': s.dial } as CSSProperties} />
        ))}
        <span className="dial-thumb" />
      </div>
      <span className="dial-name" aria-hidden="true">
        {stop.label}
      </span>
      {shown !== null && (
        <div className="dial-card" role="tooltip">
          <b>{DIAL_STOPS[shown].label}</b>
          <span>{DIAL_STOPS[shown].hint}</span>
          {note?.(shown) && <span className="dial-note">{note(shown)}</span>}
        </div>
      )}
    </div>
  );
}
