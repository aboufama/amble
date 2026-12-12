import { useEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent } from 'react';
import type { Dial } from '../blocks/spec';
import { DIAL_STOPS } from '../project/controls';
import { drawing, type Shape } from './HomeDoodles';

interface GameDialProps {
  value: Dial;
  onChange(dial: Dial): void;
  /** 'bar' (a top bar): a short track. 'page' (the home screen): a longer one. Both show the stop's name beside the track. */
  look?: 'bar' | 'page';
  /** The stop being pointed at, dragged to or reached with the keyboard, to explain it elsewhere; null when none is. */
  onPreview?(dial: Dial | null): void;
  /** (No longer shown: the stops explain themselves by their names.) */
  note?(stop: Dial): string | undefined;
}

/**
 * The dial stops at "Wild": "Grand" (several acts, a boss in phases) costs several times as much to
 * make, and is off the dial. (A game already set to Grand shows as Wild here and stays as it is until the dial is moved.)
 */
const STOPS = DIAL_STOPS.filter((s) => s.label !== 'Grand' && s.dial !== 0);
/** The dial's first stop, as the project counts stops: "My blocks" (0), where Amble makes nothing, is off this dial too. */
const FIRST = STOPS[0].dial;
/** The stop that goes off: the last one on the dial, "Wild". */
const TOP = STOPS.length - 1;

/** What flies out of the thumb when the dial reaches its last stop, Wild: small drawings in the pen and the marker tints of Home's sketchbook. */
const BURST: Array<{ shape: Shape; tint: 'a' | 'b' | 'c' | 'd' | null; size: number }> = [
  { shape: 'star', tint: 'a', size: 29 },
  { shape: 'spark', tint: null, size: 20 },
  { shape: 'heart', tint: 'd', size: 23 },
  { shape: 'bolt', tint: 'a', size: 26 },
  { shape: 'swirl', tint: null, size: 23 },
  { shape: 'star', tint: 'b', size: 20 },
  { shape: 'spark', tint: null, size: 26 },
  { shape: 'plus', tint: 'c', size: 19 },
  { shape: 'coin', tint: 'a', size: 20 },
  { shape: 'wave', tint: null, size: 29 },
  { shape: 'heart', tint: 'b', size: 17 },
  { shape: 'spark', tint: null, size: 16 },
];

/**
 * The burst: each drawing leaves the thumb on its own heading, turning as it goes, and fades at the
 * end of its flight. A new `go` (the dial reached Wild again) plays it again. Nothing for reduced motion (CSS).
 */
function TopBurst({ go }: { go: number }) {
  const bits = useMemo(
    () =>
      BURST.map((b, i) => {
        const d = drawing(b.shape, 40 + i);
        // Round the thumb, a little uneven, and thrown a little upward.
        const angle = (i / BURST.length) * Math.PI * 2 + ((i * 7) % 5) * 0.11;
        const far = 44 + ((i * 13) % 5) * 11;
        return { ...b, line: d.frames[0], fill: d.fill, x: Math.cos(angle) * far, y: Math.sin(angle) * far * 0.8 - 8, turn: (i % 2 ? 1 : -1) * (40 + ((i * 17) % 60)), late: (i % 4) * 22 };
      }),
    [],
  );
  if (!go) return null;
  return (
    <span key={go} className="dial-burst" aria-hidden="true" style={{ '--stop': TOP } as CSSProperties}>
      {bits.map((b, i) => (
        <svg key={i} className="dial-burst-bit" viewBox="-8 -8 116 116" style={{ '--s': `${b.size}px`, '--bx': `${b.x.toFixed(1)}px`, '--by': `${b.y.toFixed(1)}px`, '--br': `${b.turn}deg`, '--d': `${b.late}ms` } as CSSProperties}>
          {b.tint && b.fill && <path className={`doodle-tint--${b.tint}`} d={b.fill} transform="translate(4.5 3.5)" opacity={0.75} />}
          {b.line.map((s, j) => (
            <path key={j} className={s.dot ? 'doodle-dot' : 'doodle-line'} d={s.d} />
          ))}
        </svg>
      ))}
    </span>
  );
}

/** The last stop's number (the stops are 0 to LAST). */
const LAST = STOPS.length - 1;
/** The thumb's width in px: its centre travels from one end of the rail to the other (see .dial-thumb). */
const THUMB = 16;

const clamp = (n: number) => Math.min(LAST, Math.max(0, n));

/**
 * The dial: how much of the game Amble makes from the game: line, in three stops from "Small" to "Wild". A slider: drag the thumb, or press anywhere on the track and drag, and it
 * snaps to the nearest stop when let go. The arrow keys (and Home and End) move it a stop at a time.
 * While a finger or the mouse moves it, the thumb follows by a transform only (no layout).
 */
export function GameDial({ value: set, onChange: tell, look = 'bar', onPreview }: GameDialProps) {
  // Here the stops count from the dial's own first (0, 1, 2…), never past its ends; the project hears its own numbers.
  const value = Math.max(0, Math.min(set - FIRST, LAST)) as Dial;
  const onChange = (stop: Dial) => tell((stop + FIRST) as Dial);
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

  useEffect(() => onPreview?.(shown === null ? null : ((shown + FIRST) as Dial)), [shown, onPreview]);

  // Reaching Wild, the last stop (dragged there, clicked, or by a key), sets off the burst; starting on it doesn't.
  const at = landing ?? value;
  const was = useRef(at);
  const [burst, setBurst] = useState(0);
  useEffect(() => {
    if (at === TOP && was.current !== TOP) setBurst((n) => n + 1);
    was.current = at;
  }, [at]);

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

  const stop = STOPS[landing ?? value];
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
        aria-valuetext={STOPS[value].label}
        aria-description={STOPS[value].hint}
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
        {STOPS.slice(1, -1).map((s) => (
          <span key={s.dial} className="dial-notch" style={{ '--stop': s.dial } as CSSProperties} />
        ))}
        <span className="dial-thumb" />
        <TopBurst go={burst} />
      </div>
      <span className="dial-name" aria-hidden="true">
        {stop.label}
      </span>
    </div>
  );
}
