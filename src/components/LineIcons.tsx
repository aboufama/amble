/**
 * A few more line icons for Home and the dialogs, drawn like the editor's (Keys.tsx: a 20 × 20 grid,
 * a 1.6 stroke in the text's colour, styled by `.icon` in editor.css). Keys.tsx has the rest.
 */
const PATHS = {
  eye: <><path d="M1.5 10Q10 -2 18.5 10Q10 22 1.5 10Z" /><circle cx="10" cy="10" r="2.6" /></>,
  eyeOff: <path d="M3 3l14 14M7 4.7q6-2 11.5 5.3l-2.2 2.5M4.2 7.1 1.5 10q5.2 7.6 12.2 5M8 8a2.8 2.8 0 0 0 4 4" />,
  copy: (
    <>
      <rect x="7.2" y="7.2" width="9.3" height="9.3" rx="2" />
      <path d="M12.8 7.2V5.4c0-1-.8-1.9-1.9-1.9H5.4c-1 0-1.9.8-1.9 1.9v5.5c0 1 .8 1.9 1.9 1.9h1.8" />
    </>
  ),
  folder: <path d="M3.2 6.1c0-1 .8-1.8 1.8-1.8h3.2l1.7 1.9H15c1 0 1.8.8 1.8 1.8v6.6c0 1-.8 1.8-1.8 1.8H5c-1 0-1.8-.8-1.8-1.8z" />,
  plus: <path d="M10 4.5v11M4.5 10h11" />,
  chevron: <path d="M6.5 8.2 10 11.7l3.5-3.5" />,
  code: <path d="M7.4 6.2 3.6 10l3.8 3.8M12.6 6.2l3.8 3.8-3.8 3.8" />,
  link: <path d="M8.6 11.4a3 3 0 0 0 4.2 0l2.6-2.6a3 3 0 0 0-4.2-4.2l-.9.9M11.4 8.6a3 3 0 0 0-4.2 0l-2.6 2.6a3 3 0 0 0 4.2 4.2l.9-.9" />,
  heart: <path className="heart" d="M10 16.4s-6.3-3.7-6.3-8.2A3.5 3.5 0 0 1 10 6a3.5 3.5 0 0 1 6.3 2.2c0 4.5-6.3 8.2-6.3 8.2z" />,
  share: <path d="M10 12.5V3.2M6.4 6.6 10 3l3.6 3.6M4.2 10.5v4.6c0 1 .8 1.8 1.8 1.8h8c1 0 1.8-.8 1.8-1.8v-4.6" />,
} as const;

export type LineIconName = keyof typeof PATHS;

export function LineIcon({ name, size = 16, className = '' }: { name: LineIconName; size?: number; className?: string }) {
  return (
    <svg className={`icon ${className}`} width={size} height={size} viewBox="0 0 20 20" aria-hidden="true" focusable="false">
      {PATHS[name]}
    </svg>
  );
}
