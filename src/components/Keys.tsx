import type { ButtonHTMLAttributes, ReactNode, Ref } from 'react';

/** The editor's line icons (20 × 20, drawn with the text's colour). */
const PATHS = {
  back: <path d="M16 10H4.5M9.5 4.5 4 10l5.5 5.5" />,
  pencil: <path d="M4 16.2l.9-3.6 8.6-8.6a1.9 1.9 0 0 1 2.7 2.7l-8.6 8.6z" />,
  share: <path d="M10 12.5V3.2M6.4 6.6 10 3l3.6 3.6M4.2 10.5v4.6c0 1 .8 1.8 1.8 1.8h8c1 0 1.8-.8 1.8-1.8v-4.6" />,
  play: <path className="fill" d="M7 4.6v10.8c0 .7.8 1.2 1.4.8l8.3-5.4a1 1 0 0 0 0-1.6L8.4 3.8C7.8 3.4 7 3.9 7 4.6z" />,
  restart: <path d="M15.5 10a5.5 5.5 0 1 1-1.8-4.1M15.5 3.8v3.4h-3.4" />,
  stop: <rect className="fill" x="5" y="5" width="10" height="10" rx="2.2" />,
  full: <path d="M4 8V5a1 1 0 0 1 1-1h3M12 4h3a1 1 0 0 1 1 1v3M16 12v3a1 1 0 0 1-1 1h-3M8 16H5a1 1 0 0 1-1-1v-3" />,
  x: <path d="M5.5 5.5l9 9M14.5 5.5l-9 9" />,
  mic: <path d="M10 2.8a2.4 2.4 0 0 1 2.4 2.4v4.2a2.4 2.4 0 0 1-4.8 0V5.2A2.4 2.4 0 0 1 10 2.8zM5.4 9.4a4.6 4.6 0 0 0 9.2 0M10 14v3.2M7.4 17.2h5.2" />,
  sound: <path d="M3.5 8h2.6l3.9-3.2v10.4L6.1 12H3.5zM13 7.6a3.4 3.4 0 0 1 0 4.8M15 5.6a6.2 6.2 0 0 1 0 8.8" />,
  soundOff: <path d="M3.5 8h2.6l3.9-3.2v10.4L6.1 12H3.5zM13.2 8.2l3.6 3.6M16.8 8.2l-3.6 3.6" />,
  spark: <path className="fill" d="M10 2.5c.7 3.6 3.9 6.8 7.5 7.5-3.6.7-6.8 3.9-7.5 7.5-.7-3.6-3.9-6.8-7.5-7.5 3.6-.7 6.8-3.9 7.5-7.5z" />,
  blocks: <path d="M3.5 5.5c0-.6.4-1 1-1h3l1 1.2h1.5l1-1.2h3.5c.6 0 1 .4 1 1v2.6c0 .6-.4 1-1 1h-10c-.6 0-1-.4-1-1zM6.5 12c0-.6.4-1 1-1h1.5l1 1.2h1.5l1-1.2h2c.6 0 1 .4 1 1v2.5c0 .6-.4 1-1 1h-8c-.6 0-1-.4-1-1z" />,
  more: (
    <>
      <circle className="fill" cx="5" cy="10" r="1.6" />
      <circle className="fill" cx="10" cy="10" r="1.6" />
      <circle className="fill" cx="15" cy="10" r="1.6" />
    </>
  ),
  warn: <path d="M10 3.5 2.8 16h14.4zM10 8.2v3.6M10 14.2v.1" />,
} as const;

export type IconName = keyof typeof PATHS;

export function Icon({ name, size = 20 }: { name: IconName; size?: number }) {
  return (
    <svg className="icon" width={size} height={size} viewBox="0 0 20 20" aria-hidden="true" focusable="false">
      {PATHS[name]}
    </svg>
  );
}

type KeyKind = 'accent' | 'device' | 'mat' | 'chip';

/**
 * A key: a face over a thicker edge, like a key on a toy. It dips while held, rises a little under
 * the pointer, and a latched one (aria-pressed) stays half down. Its look is in editor.css (.key).
 */
export function Key({ kind, small, icon, className = '', children, ref, ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { kind?: KeyKind; small?: boolean; icon?: boolean; children: ReactNode; ref?: Ref<HTMLButtonElement> }) {
  return (
    <button type="button" ref={ref} {...rest} className={`key ${kind ? `key--${kind}` : ''} ${small ? 'key--sm' : ''} ${icon ? 'key--icon' : ''} ${className}`}>
      <span className="cap">{children}</span>
    </button>
  );
}
