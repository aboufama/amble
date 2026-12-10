import { useId, type ReactNode } from 'react';

/**
 * A small picture of each art style, for choosing one (LookQuestion.tsx). Every picture is the same
 * scene, a round creature on a hill under a sun and one star, drawn in its style to that style's own
 * brief (src/project/styles.ts: its palette, its line, its shading), so the styles can be told apart
 * at a glance and none is flattered by its subject. All drawn here, in SVG: nothing is loaded.
 *
 * Several are on the page at once, so every id inside a picture starts with that picture's own prefix.
 */

/** The star all the pictures share where a style draws one as a five-pointed outline: centred on (18, 14). */
const STAR = '18,8 19.5,11.9 23.7,12.1 20.5,14.8 21.5,18.9 18,16.6 14.5,18.9 15.5,14.8 12.3,12.1 16.5,11.9';
/** The hill: a rise across the picture, its top under the creature. */
const HILL = 'M-2 74V56Q24 44 48 44T98 56V74Z';

type Picture = (u: string) => ReactNode;

/** Pixel art: rectangles on a grid of 4-unit pixels and nothing else. `[column, row, columns, rows, colour]`. */
const PIXELS: Array<[number, number, number, number, string]> = [
  // Sky, in two bands.
  [0, 0, 24, 9, '#41a6f6'],
  [0, 9, 24, 9, '#73eff7'],
  // Sun, with its darker lower right.
  [18, 2, 3, 1, '#ffcd75'],
  [17, 3, 5, 3, '#ffcd75'],
  [18, 6, 3, 1, '#ffcd75'],
  [21, 5, 1, 1, '#ef7d57'],
  [20, 6, 1, 1, '#ef7d57'],
  [18, 3, 1, 1, '#f4f4f4'],
  // Star: a plus of light.
  [4, 2, 1, 3, '#f4f4f4'],
  [3, 3, 3, 1, '#f4f4f4'],
  // A cloud.
  [8, 3, 4, 1, '#f4f4f4'],
  [7, 4, 6, 1, '#f4f4f4'],
  // Hill, stepped, lit along its top.
  [6, 13, 12, 1, '#a7f070'],
  [3, 14, 18, 1, '#38b764'],
  [3, 14, 3, 1, '#a7f070'],
  [18, 14, 3, 1, '#a7f070'],
  [1, 15, 22, 1, '#38b764'],
  [0, 15, 3, 1, '#a7f070'],
  [21, 15, 3, 1, '#a7f070'],
  [0, 16, 24, 2, '#38b764'],
  // Creature: its dark outline, then its body inside it.
  [10, 5, 4, 1, '#1a1c2c'],
  [9, 6, 6, 1, '#1a1c2c'],
  [8, 7, 8, 1, '#1a1c2c'],
  [7, 8, 10, 3, '#1a1c2c'],
  [8, 11, 8, 1, '#1a1c2c'],
  [9, 12, 6, 1, '#1a1c2c'],
  [9, 13, 2, 1, '#1a1c2c'],
  [13, 13, 2, 1, '#1a1c2c'],
  [10, 6, 4, 1, '#b13e53'],
  [9, 7, 6, 1, '#b13e53'],
  [8, 8, 8, 3, '#b13e53'],
  [9, 11, 6, 1, '#b13e53'],
  [10, 6, 2, 1, '#ef7d57'],
  [9, 7, 2, 1, '#ef7d57'],
  [8, 8, 1, 1, '#ef7d57'],
  [15, 10, 1, 1, '#5d275d'],
  [13, 11, 2, 1, '#5d275d'],
  // Eyes.
  [10, 8, 1, 2, '#f4f4f4'],
  [13, 8, 1, 2, '#f4f4f4'],
  [10, 9, 1, 1, '#1a1c2c'],
  [13, 9, 1, 1, '#1a1c2c'],
];
/** The checker of darker pixels on the hill's foot. */
const DITHER: Array<[number, number]> = Array.from({ length: 24 }, (_, i): [number, number] => [i, 16 + (i % 2)]);

const PICTURES: Record<string, Picture> = {
  // Thick #2b2540 outlines with round joins, bright fills, one darker shape and one highlight on each form, big eyes.
  cartoon: () => (
    <>
      <rect width="96" height="72" fill="#bfe6ff" />
      <path d="M8 30q6-7 13-2q7-4 10 3z" fill="#ffffff" stroke="#2b2540" strokeWidth="2" strokeLinejoin="round" />
      <circle cx="75" cy="17" r="9" fill="#ffd23f" stroke="#2b2540" strokeWidth="3" />
      <path d="M81.4 12.6A9 9 0 0 1 72 25.5A11 11 0 0 0 81.4 12.6z" fill="#f58a2e" />
      <ellipse cx="71.5" cy="13" rx="2.6" ry="1.5" fill="#ffffff" transform="rotate(-35 71.5 13)" />
      <polygon points={STAR} fill="#ffd23f" stroke="#2b2540" strokeWidth="2.4" strokeLinejoin="round" />
      <path d={HILL} fill="#49b85c" stroke="#2b2540" strokeWidth="3" strokeLinejoin="round" />
      <path d="M60 46.5Q80 48 98 57V74H70Q74 58 60 46.5z" fill="#2f9a47" />
      <path d="M39 51v6h4M53 51v6h4" fill="none" stroke="#2b2540" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="48" cy="38" r="14" fill="#f47fb0" stroke="#2b2540" strokeWidth="3" />
      <path d="M61 33.5A13 13 0 0 1 44 50.4A17 17 0 0 0 61 33.5z" fill="#d9558f" />
      <ellipse cx="41" cy="29.5" rx="3.4" ry="1.8" fill="#ffffff" transform="rotate(-35 41 29.5)" />
      <circle cx="43.5" cy="36.5" r="4.2" fill="#ffffff" stroke="#2b2540" strokeWidth="2" />
      <circle cx="53.5" cy="36.5" r="4.2" fill="#ffffff" stroke="#2b2540" strokeWidth="2" />
      <circle cx="44.5" cy="37" r="1.9" fill="#2b2540" />
      <circle cx="54.5" cy="37" r="1.9" fill="#2b2540" />
      <circle cx="45.1" cy="36.3" r="0.6" fill="#ffffff" />
      <circle cx="55.1" cy="36.3" r="0.6" fill="#ffffff" />
      <path d="M44.5 43.5q4 3.4 8 0" fill="none" stroke="#2b2540" strokeWidth="2" strokeLinecap="round" />
    </>
  ),

  // Rectangles on a pixel grid, a 16-colour palette, a 1-pixel dark outline, a dithered hill.
  pixel: () => (
    <g shapeRendering="crispEdges">
      {PIXELS.map(([x, y, w, h, fill], i) => (
        <rect key={i} x={x * 4} y={y * 4} width={w * 4} height={h * 4} fill={fill} />
      ))}
      {DITHER.map(([x, y], i) => (
        <rect key={`d${i}`} x={x * 4} y={y * 4} width="4" height="4" fill="#257179" />
      ))}
    </g>
  ),

  // Flat uneven shapes with no outlines, each layer casting the same soft shadow on the one below.
  paper: (u) => (
    <>
      <defs>
        <filter id={`${u}s`} x="-20%" y="-20%" width="140%" height="140%">
          <feDropShadow dx="1" dy="1.5" stdDeviation="1" floodColor="#2b1d12" floodOpacity="0.4" />
        </filter>
      </defs>
      <rect width="96" height="72" fill="#f4ead5" />
      <g filter={`url(#${u}s)`}>
        <path d="M66 17.5l2.6-6.4 6.2-2.6 6.6 2.3 3.1 6-2.2 6.8-6.3 3.3-6.9-2.5z" fill="#e3a72f" />
      </g>
      <g filter={`url(#${u}s)`}>
        <polygon points="18,7.5 19.8,11.6 24,12 20.7,15 21.8,19.2 18,17 14.2,19.3 15.2,14.8 12,12.2 16.3,11.8" fill="#c8553d" />
      </g>
      <g filter={`url(#${u}s)`}>
        <path d="M-2 74V52l14-5 16 3 12-6 18 2 14-4 12 5 14-2v29z" fill="#8aa77b" />
      </g>
      <g filter={`url(#${u}s)`}>
        <path d="M-2 74V60l20-6 22 3 20-5 22 4 16-3v21z" fill="#3f7d83" />
      </g>
      <g filter={`url(#${u}s)`}>
        <path d="M38.5 50.5l1.5 5.5h4l-.5-5.5zM52.5 50.5l-.5 5.5h4l1.5-5.5z" fill="#3b3a3a" />
        <path d="M35 37l2.5-8.5 7.5-5 8.5.5 6.5 5.5 2.5 8-3 8-7.5 5-9-.5-6-5.5z" fill="#c8553d" />
      </g>
      <g filter={`url(#${u}s)`}>
        <path d="M40 36.5l1.5-3.4 3.4-.6 2.3 2.6-1.2 3.5-3.5.8z" fill="#f4ead5" />
        <path d="M50 36l1.6-3.2 3.5-.3 2 2.8-1.4 3.3-3.6.5z" fill="#f4ead5" />
      </g>
      <circle cx="44" cy="36.2" r="1.5" fill="#3b3a3a" />
      <circle cx="54" cy="35.8" r="1.5" fill="#3b3a3a" />
      <path d="M45 43.5l3.5 1.6 3.5-1.6-.6 2.4-2.9 1-2.9-1z" fill="#7a4a6a" />
    </>
  ),

  // Bright strokes in the dark, a see-through dark fill, and one blurred glow under the whole drawing.
  neon: (u) => (
    <>
      <defs>
        <linearGradient id={`${u}n`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#0b0b1e" />
          <stop offset="1" stopColor="#1d0b33" />
        </linearGradient>
        <filter id={`${u}g`} x="-25%" y="-25%" width="150%" height="150%">
          <feGaussianBlur stdDeviation="1.6" result="b" />
          <feMerge>
            <feMergeNode in="b" />
            <feMergeNode in="b" />
            <feMergeNode in="SourceGraphic" />
          </feMerge>
        </filter>
      </defs>
      <rect width="96" height="72" fill={`url(#${u}n)`} />
      <g stroke="#9b6bff" strokeWidth="0.6" opacity="0.45">
        <path d="M0 60h96M0 66h96M48 54L18 72M48 54l30 18M48 54L-6 66M48 54l54 12M48 54v18" />
      </g>
      <g filter={`url(#${u}g)`} fill="none" strokeLinecap="round" strokeLinejoin="round">
        <circle cx="75" cy="18" r="9" stroke="#ff3df0" strokeWidth="2" />
        <path d="M67.5 18h15M68.6 22h12.8M71 25.6h8" stroke="#ff3df0" strokeWidth="1.2" />
        <polygon points={STAR} stroke="#fff04a" strokeWidth="1.6" />
        <path d="M-2 56Q24 44 48 44T98 56" stroke="#22e6ff" strokeWidth="2.2" />
        <path d="M40 51v5h4M52 51v5h4" stroke="#7dff5a" strokeWidth="2" />
        <circle cx="48" cy="38" r="13" stroke="#7dff5a" strokeWidth="2.4" fill="#0b0b1e" fillOpacity="0.55" />
        <circle cx="43.5" cy="36" r="3" stroke="#22e6ff" strokeWidth="1.6" />
        <circle cx="53.5" cy="36" r="3" stroke="#22e6ff" strokeWidth="1.6" />
        <path d="M44.5 43q3.5 3 7 0" stroke="#ff3df0" strokeWidth="1.8" />
      </g>
      <circle cx="43.5" cy="36" r="0.9" fill="#ffffff" />
      <circle cx="53.5" cy="36" r="0.9" fill="#ffffff" />
      <circle cx="30" cy="9" r="0.7" fill="#ffffff" />
      <circle cx="56" cy="13" r="0.6" fill="#ffffff" />
    </>
  ),

  // Pastel gradients, thin soft outlines in a darker shade (never black), blurred blobs as the wash, rosy cheeks.
  storybook: (u) => (
    <>
      <defs>
        <linearGradient id={`${u}k`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#f3f8fb" />
          <stop offset="1" stopColor="#a9d0e6" />
        </linearGradient>
        <radialGradient id={`${u}u`} cx="40%" cy="35%" r="70%">
          <stop offset="0" stopColor="#fdf6d6" />
          <stop offset="1" stopColor="#f7e3a1" />
        </radialGradient>
        <linearGradient id={`${u}h`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#d7e8cc" />
          <stop offset="1" stopColor="#b7d3a8" />
        </linearGradient>
        <radialGradient id={`${u}b`} cx="38%" cy="32%" r="75%">
          <stop offset="0" stopColor="#fbe3d0" />
          <stop offset="1" stopColor="#f6c9a8" />
        </radialGradient>
        <filter id={`${u}w`}>
          <feGaussianBlur stdDeviation="1.2" />
        </filter>
      </defs>
      <rect width="96" height="72" fill={`url(#${u}k)`} />
      <g filter={`url(#${u}w)`} opacity="0.3">
        <ellipse cx="22" cy="30" rx="12" ry="4" fill="#ffffff" />
        <ellipse cx="64" cy="36" rx="10" ry="3" fill="#c9b6e0" />
      </g>
      <circle cx="75" cy="17" r="9" fill={`url(#${u}u)`} stroke="#d9b95a" strokeWidth="1.5" />
      <polygon points={STAR} fill="#f7e3a1" stroke="#7a5a48" strokeWidth="1.2" strokeLinejoin="round" />
      <path d={HILL} fill={`url(#${u}h)`} stroke="#86a877" strokeWidth="1.5" strokeLinejoin="round" />
      <g filter={`url(#${u}w)`} opacity="0.3">
        <ellipse cx="20" cy="62" rx="14" ry="4" fill="#7fa56f" />
        <ellipse cx="76" cy="64" rx="12" ry="3.5" fill="#e8d9c0" />
      </g>
      <path d="M40.5 50.5v5.5M55.5 50.5v5.5" stroke="#7a5a48" strokeWidth="1.5" strokeLinecap="round" />
      <path d="M48 24.5c8 0 13.5 5.8 13.5 13.6S56 51.7 48.3 51.7S34.2 46 34.4 38S40 24.5 48 24.5z" fill={`url(#${u}b)`} stroke="#c98f6c" strokeWidth="1.5" />
      <g filter={`url(#${u}w)`} opacity="0.3">
        <ellipse cx="53" cy="45" rx="6" ry="3.5" fill="#eea5a5" />
      </g>
      <circle cx="40.5" cy="41" r="2.4" fill="#eea5a5" opacity="0.75" />
      <circle cx="55.5" cy="41" r="2.4" fill="#eea5a5" opacity="0.75" />
      <circle cx="44" cy="37" r="1.3" fill="#7a5a48" />
      <circle cx="52" cy="37" r="1.3" fill="#7a5a48" />
      <path d="M46 41.6q2 1.8 4 0" fill="none" stroke="#7a5a48" strokeWidth="1.2" strokeLinecap="round" />
    </>
  ),

  // Notebook paper, marker fills that miss the lines, wobbly ink lines of one weight, and a hand's waver over it all.
  doodle: (u) => (
    <>
      <defs>
        <filter id={`${u}o`} x="-10%" y="-10%" width="120%" height="120%">
          <feTurbulence type="fractalNoise" baseFrequency="0.06" numOctaves="2" seed="4" />
          <feDisplacementMap in="SourceGraphic" scale="2.2" xChannelSelector="R" yChannelSelector="G" />
        </filter>
      </defs>
      <rect width="96" height="72" fill="#fbf8ee" />
      <path d="M0 12h96M0 24h96M0 36h96M0 48h96M0 60h96" stroke="#b9d3ee" strokeWidth="0.7" />
      <path d="M10 0v72" stroke="#e8505b" strokeWidth="0.7" opacity="0.7" />
      <g filter={`url(#${u}o)`}>
        <circle cx="76" cy="18" r="7.5" fill="#f7d94c" opacity="0.85" />
        <path d="M20 56l8 12M30 52l9 16M41 49l9 18M52 48l9 18M63 50l8 16M74 53l7 14" stroke="#5bb974" strokeWidth="4" strokeLinecap="round" opacity="0.8" />
        <circle cx="49" cy="39" r="11.5" fill="#f9a03f" opacity="0.85" />
        <g fill="none" stroke="#2a2a35" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M75 8.5c5.5-.5 10 3.5 10 9s-4.5 9.5-9.8 9.2s-9.2-4.5-9-9.7s3.8-8.2 8.3-8.7" />
          <path d="M75 3v3M88 7l-2.5 2.5M92 18h-3.5M63 8l2.5 2.5" />
          <path d="M18 8l1.8 4 4.2.3-3.3 2.9 1.2 4.2-3.9-2.4-3.8 2.5 1.1-4.4-3.4-2.7 4.4-.5z" />
          <path d="M-2 57c16-8 32-13.5 50-13.2s34 5.2 50 12.7" />
          <path d="M48 25c8-.6 14 5.5 14 13.2s-5.8 13.3-13.6 13.5s-14-5.5-14.2-13.2s5.4-13 12.6-13.5" />
          <path d="M40 51l-.5 5.5h4M55 51l.8 5.5h4" />
          <path d="M44.5 43.5c2.3 2.3 5.2 2.3 7.5.2" />
        </g>
        <circle cx="44" cy="37" r="1.5" fill="#2a2a35" />
        <circle cx="53" cy="37" r="1.5" fill="#2a2a35" />
      </g>
    </>
  ),

  // Lumps of plasticine: an off-centre radial gradient each, no outlines, white highlights, blurred contact shadows.
  clay: (u) => (
    <>
      <defs>
        <linearGradient id={`${u}y`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#8fd0f5" />
          <stop offset="1" stopColor="#dff3ff" />
        </linearGradient>
        <radialGradient id={`${u}a`} cx="35%" cy="30%" r="75%">
          <stop offset="0" stopColor="#fdeb9a" />
          <stop offset="0.55" stopColor="#f7cf3d" />
          <stop offset="1" stopColor="#c99a16" />
        </radialGradient>
        <radialGradient id={`${u}c`} cx="40%" cy="10%" r="95%">
          <stop offset="0" stopColor="#8fe096" />
          <stop offset="0.55" stopColor="#46b450" />
          <stop offset="1" stopColor="#257a2f" />
        </radialGradient>
        <radialGradient id={`${u}e`} cx="35%" cy="30%" r="75%">
          <stop offset="0" stopColor="#8fbcf2" />
          <stop offset="0.55" stopColor="#3b82d6" />
          <stop offset="1" stopColor="#1f4f96" />
        </radialGradient>
        <radialGradient id={`${u}f`} cx="35%" cy="30%" r="75%">
          <stop offset="0" stopColor="#ffffff" />
          <stop offset="1" stopColor="#d9d3c4" />
        </radialGradient>
        <filter id={`${u}t`}>
          <feGaussianBlur stdDeviation="1.5" />
        </filter>
      </defs>
      <rect width="96" height="72" fill={`url(#${u}y)`} />
      <ellipse cx="24" cy="26" rx="10" ry="4.5" fill={`url(#${u}f)`} />
      <ellipse cx="31" cy="23.5" rx="6" ry="4" fill={`url(#${u}f)`} />
      <circle cx="75" cy="17" r="9.5" fill={`url(#${u}a)`} />
      <ellipse cx="71.5" cy="12.5" rx="2.8" ry="1.6" fill="#ffffff" opacity="0.7" transform="rotate(-35 71.5 12.5)" />
      <polygon points={STAR} fill={`url(#${u}a)`} stroke="#f7cf3d" strokeWidth="2" strokeLinejoin="round" />
      <ellipse cx="48" cy="70" rx="60" ry="26" fill={`url(#${u}c)`} />
      <ellipse cx="28" cy="50" rx="7" ry="2" fill="#ffffff" opacity="0.35" />
      <ellipse cx="48" cy="52" rx="13" ry="3" fill="#123d18" opacity="0.35" filter={`url(#${u}t)`} />
      <ellipse cx="41.5" cy="52" rx="4" ry="2.6" fill={`url(#${u}e)`} />
      <ellipse cx="54.5" cy="52" rx="4" ry="2.6" fill={`url(#${u}e)`} />
      <circle cx="48" cy="38" r="14" fill={`url(#${u}e)`} />
      <ellipse cx="41.5" cy="29" rx="3.6" ry="2" fill="#ffffff" opacity="0.7" transform="rotate(-35 41.5 29)" />
      <circle cx="43.5" cy="36.5" r="4" fill={`url(#${u}f)`} />
      <circle cx="53.5" cy="36.5" r="4" fill={`url(#${u}f)`} />
      <circle cx="44.3" cy="37" r="1.9" fill="#2d2a32" />
      <circle cx="54.3" cy="37" r="1.9" fill="#2d2a32" />
      <circle cx="43.7" cy="36.3" r="0.6" fill="#ffffff" />
      <circle cx="53.7" cy="36.3" r="0.6" fill="#ffffff" />
      <ellipse cx="48.5" cy="44.5" rx="3.2" ry="1.6" fill="#e5484d" />
    </>
  ),

  // A few whole shapes with space between them: three colours, an off-white, and near-black for the eyes.
  minimal: () => (
    <>
      <rect width="96" height="72" fill="#f7f4ea" />
      <circle cx="74" cy="18" r="8" fill="#ff5a5f" />
      <rect x="14" y="10" width="7" height="7" fill="#22223b" transform="rotate(45 17.5 13.5)" />
      <circle cx="48" cy="104" r="58" fill="#2e86ab" />
      <circle cx="48" cy="34" r="12" fill="#ffc145" />
      <circle cx="43.5" cy="33" r="1.7" fill="#22223b" />
      <circle cx="52.5" cy="33" r="1.7" fill="#22223b" />
    </>
  ),

  // Black ink of two weights, flat primaries, halftone dots for shadow, a burst behind and speed lines.
  comic: (u) => (
    <>
      <defs>
        <pattern id={`${u}d`} width="3" height="3" patternUnits="userSpaceOnUse">
          <circle cx="1.5" cy="1.5" r="0.85" fill="#15131a" />
        </pattern>
        <clipPath id={`${u}p`}>
          <circle cx="48" cy="38" r="13" />
        </clipPath>
        <clipPath id={`${u}q`}>
          <path d={HILL} />
        </clipPath>
        <linearGradient id={`${u}m`} x1="1" y1="1" x2="0" y2="0">
          <stop offset="0" stopColor="#ffffff" />
          <stop offset="0.6" stopColor="#ffffff" stopOpacity="0" />
        </linearGradient>
        <mask id={`${u}v`}>
          <rect width="96" height="72" fill={`url(#${u}m)`} />
        </mask>
      </defs>
      <rect width="96" height="72" fill="#7fc8f8" />
      <rect width="96" height="72" fill={`url(#${u}d)`} opacity="0.4" mask={`url(#${u}v)`} />
      <polygon points="48,14 53,24 62,17 62,28 73,27 66,36 76,42 65,45 69,56 58,52 55,62 48,54 41,62 38,52 27,56 31,45 20,42 30,36 23,27 34,28 34,17 43,24" fill="#ffd60a" stroke="#e63946" strokeWidth="2" strokeLinejoin="round" />
      <circle cx="76" cy="16" r="8.5" fill="#f4812a" stroke="#15131a" strokeWidth="3" />
      <path d="M71.5 11.5q2-2.5 5-2.5" fill="none" stroke="#ffffff" strokeWidth="1.6" strokeLinecap="round" />
      <polygon points={STAR} fill="#ffffff" stroke="#15131a" strokeWidth="2" strokeLinejoin="round" />
      <path d={HILL} fill="#3aa655" stroke="#15131a" strokeWidth="3.5" strokeLinejoin="round" />
      <path d="M52 44Q80 46 98 57V74H60z" fill={`url(#${u}d)`} clipPath={`url(#${u}q)`} />
      <path d="M4 34h14M2 40h18M6 46h12" stroke="#15131a" strokeWidth="1.6" strokeLinecap="round" />
      <path d="M40 50.5v6h4M52 50.5v6h4" fill="none" stroke="#15131a" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="48" cy="38" r="13" fill="#1d6fb8" />
      <path d="M62 30A15 15 0 0 1 42 52A19 19 0 0 0 62 30z" fill={`url(#${u}d)`} clipPath={`url(#${u}p)`} />
      <circle cx="48" cy="38" r="13" fill="none" stroke="#15131a" strokeWidth="3.5" />
      <path d="M39.5 31.5q2.5-4 7-4.5" fill="none" stroke="#ffffff" strokeWidth="2" strokeLinecap="round" />
      <circle cx="43.5" cy="36.5" r="3.8" fill="#ffffff" stroke="#15131a" strokeWidth="1.8" />
      <circle cx="53.5" cy="36.5" r="3.8" fill="#ffffff" stroke="#15131a" strokeWidth="1.8" />
      <circle cx="44.5" cy="37" r="1.7" fill="#15131a" />
      <circle cx="54.5" cy="37" r="1.7" fill="#15131a" />
      <path d="M44 43.5q4.5 4 8.5 0z" fill="#e63946" stroke="#15131a" strokeWidth="1.8" strokeLinejoin="round" />
    </>
  ),

  // Washes with no outlines, overlapping and bleeding into one another, the paper left for the lights; details painted on top.
  watercolor: (u) => (
    <>
      <defs>
        <filter id={`${u}l`} x="-15%" y="-15%" width="130%" height="130%">
          <feGaussianBlur stdDeviation="0.8" />
        </filter>
        <filter id={`${u}x`} x="-30%" y="-30%" width="160%" height="160%">
          <feGaussianBlur stdDeviation="2.4" />
        </filter>
      </defs>
      <rect width="96" height="72" fill="#fbf7ee" />
      {/* The sky: wide wet washes that run into each other. */}
      <g filter={`url(#${u}x)`}>
        <ellipse cx="28" cy="13" rx="30" ry="10" fill="#3f5c8a" opacity="0.34" />
        <ellipse cx="62" cy="26" rx="30" ry="8" fill="#4f9a94" opacity="0.26" />
        <ellipse cx="12" cy="32" rx="13" ry="5" fill="#7d5a86" opacity="0.2" />
      </g>
      {/* Each form: two or three washes, a little out of step, pooling where they overlap. */}
      <g filter={`url(#${u}l)`}>
        <circle cx="75" cy="17" r="8.5" fill="#d9a441" opacity="0.75" />
        <circle cx="73.6" cy="18.6" r="6.2" fill="#c8674a" opacity="0.4" />
        <polygon points={STAR} fill="#d9a441" opacity="0.85" />
        <polygon points="18.8,9.5 20,12.6 23,12.8 20.8,14.9 21.4,18 18.6,16.4" fill="#c8674a" opacity="0.4" />
        <path d="M-2 74V57Q24 45 48 45T98 57V74Z" fill="#7fae6a" opacity="0.75" />
        <path d="M-2 74V63Q26 53 52 55T98 61V74Z" fill="#4f9a94" opacity="0.45" />
        <ellipse cx="22" cy="62" rx="10" ry="3.5" fill="#3f5c8a" opacity="0.3" />
        <circle cx="48" cy="38" r="13" fill="#d98a9a" opacity="0.8" />
        <circle cx="49.4" cy="39.4" r="11" fill="#c8674a" opacity="0.55" />
        <ellipse cx="52" cy="45.5" rx="7" ry="4" fill="#7d5a86" opacity="0.35" />
      </g>
      {/* Painted on top once the washes were dry. */}
      <ellipse cx="43" cy="31.5" rx="3.6" ry="1.9" fill="#fbf7ee" opacity="0.55" transform="rotate(-30 43 31.5)" />
      <circle cx="44" cy="37" r="1.6" fill="#3f5c8a" />
      <circle cx="53" cy="37" r="1.6" fill="#3f5c8a" />
      <path d="M45.5 42.5q3 2.4 6 0" fill="none" stroke="#7d5a86" strokeWidth="1.4" strokeLinecap="round" />
      <path d="M40.5 50.5v5M55.5 50.5v5" stroke="#7d5a86" strokeWidth="1.8" strokeLinecap="round" opacity="0.85" />
      <path d="M12 53q2-4 3 0M70 51q2-4 3 0M83 55q2-4 3 0M27 50q2-4 3 0" fill="none" stroke="#4f9a94" strokeWidth="1.3" strokeLinecap="round" opacity="0.9" />
    </>
  ),

  // Chalk on slate: rough pastel strokes, scribbled hatching in place of fills, smudges where it was wiped.
  chalk: (u) => (
    <>
      <defs>
        <filter id={`${u}r`} x="-10%" y="-10%" width="120%" height="120%">
          <feTurbulence type="fractalNoise" baseFrequency="0.8" numOctaves="2" seed="7" />
          <feDisplacementMap in="SourceGraphic" scale="1.6" xChannelSelector="R" yChannelSelector="G" />
        </filter>
        <clipPath id={`${u}i`}>
          <circle cx="48" cy="38" r="12" />
        </clipPath>
        <clipPath id={`${u}j`}>
          <path d={HILL} />
        </clipPath>
      </defs>
      <rect width="96" height="72" fill="#2b3a35" />
      <ellipse cx="26" cy="40" rx="18" ry="6" fill="#3a4c45" opacity="0.7" />
      <ellipse cx="70" cy="34" rx="14" ry="5" fill="#3a4c45" opacity="0.6" />
      <g filter={`url(#${u}r)`} fill="none" strokeLinecap="round" strokeLinejoin="round">
        <g clipPath={`url(#${u}j)`} stroke="#a9d9a0" strokeWidth="1.4" opacity="0.6">
          <path d="M-4 62l14-14M6 68l20-20M20 70l22-22M36 70l22-22M52 70l20-20M68 70l16-16M82 70l12-12" />
        </g>
        <path d="M-2 56Q24 44 48 44T98 56" stroke="#f4f1e8" strokeWidth="2.2" opacity="0.9" />
        <circle cx="75" cy="18" r="7.5" stroke="#f6dd7a" strokeWidth="2.2" opacity="0.9" />
        <path d="M75 5.5v3M75 27.5v3M62.5 18h3M84.5 18h3M66 9l2.2 2.2M84 9l-2.2 2.2M66 27l2.2-2.2M84 27l-2.2-2.2" stroke="#f6dd7a" strokeWidth="1.6" opacity="0.85" />
        <polygon points={STAR} stroke="#9cc9ee" strokeWidth="1.8" opacity="0.9" />
        <g clipPath={`url(#${u}i)`} stroke="#f2a7b8" strokeWidth="1.4" opacity="0.6">
          <path d="M32 44l14-18M36 50l18-24M42 52l18-24M50 52l14-18M58 50l8-10" />
        </g>
        <circle cx="48" cy="38" r="13" stroke="#f2a7b8" strokeWidth="2.4" opacity="0.9" />
        <path d="M40 51v5.5h4M52 51v5.5h4" stroke="#f4f1e8" strokeWidth="1.8" opacity="0.9" />
        <path d="M44.5 43q3.5 3 7 0" stroke="#f4f1e8" strokeWidth="1.8" opacity="0.9" />
        <circle cx="43.5" cy="36.5" r="1.2" stroke="#f4f1e8" strokeWidth="2" />
        <circle cx="53.5" cy="36.5" r="1.2" stroke="#f4f1e8" strokeWidth="2" />
      </g>
    </>
  ),

  // Folded paper: flat facets, each a shade of its sheet as the light falls from the upper left, and a shadow under the model.
  origami: (u) => (
    <>
      <defs>
        <filter id={`${u}z`}>
          <feGaussianBlur stdDeviation="1.4" />
        </filter>
      </defs>
      <polygon points="0,0 96,0 60,40 0,30" fill="#ece5d7" />
      <polygon points="96,0 96,72 60,40" fill="#e3dccc" />
      <polygon points="0,30 60,40 0,72" fill="#e7e0d1" />
      <polygon points="0,72 60,40 96,72" fill="#ddd5c4" />
      {/* Sun: eight facets round a point. */}
      <polygon points="75,17 75,7 82,10" fill="#f6d671" />
      <polygon points="75,17 82,10 85,17" fill="#f2c94c" />
      <polygon points="75,17 85,17 82,24" fill="#e0b43a" />
      <polygon points="75,17 82,24 75,27" fill="#cfa22e" />
      <polygon points="75,17 75,27 68,24" fill="#d8ab33" />
      <polygon points="75,17 68,24 65,17" fill="#e6bb40" />
      <polygon points="75,17 65,17 68,10" fill="#f4d060" />
      <polygon points="75,17 68,10 75,7" fill="#f9dd82" />
      {/* Star: four folds. */}
      <polygon points="18,6 21,14 18,14" fill="#8a6fb6" />
      <polygon points="18,6 18,14 15,14" fill="#9c84c4" />
      <polygon points="26,14 21,14 18,17" fill="#6d5298" />
      <polygon points="10,14 15,14 18,17" fill="#7a5ea8" />
      <polygon points="15,14 21,14 18,17" fill="#8a6fb6" />
      <polygon points="18,22 15,14 18,17" fill="#644a8c" />
      <polygon points="18,22 18,17 21,14" fill="#574079" />
      {/* Hill: three sheets. */}
      <polygon points="-2,74 -2,57 22,48 34,74" fill="#6cb37a" />
      <polygon points="22,48 48,44 34,74" fill="#5aa469" />
      <polygon points="48,44 76,49 62,74 34,74" fill="#4d9159" />
      <polygon points="76,49 98,57 98,74 62,74" fill="#427e4d" />
      <path d="M22 48L34 74M48 44L34 74M76 49L62 74" stroke="#356640" strokeWidth="0.8" />
      <polygon points="34,54 62,54 66,57 30,57" fill="#1d2a20" opacity="0.22" filter={`url(#${u}z)`} />
      {/* Creature: a faceted ball of one sheet. */}
      <polygon points="48,38 40,25 56,25" fill="#e96a5e" />
      <polygon points="48,38 56,25 63,36" fill="#d9483b" />
      <polygon points="48,38 63,36 58,50" fill="#bf3a2e" />
      <polygon points="48,38 58,50 38,50" fill="#ae3328" />
      <polygon points="48,38 38,50 33,36" fill="#c94034" />
      <polygon points="48,38 33,36 40,25" fill="#f07c70" />
      <path d="M48 38L40 25M48 38L56 25M48 38L63 36M48 38L58 50M48 38L38 50M48 38L33 36" stroke="#8f2a21" strokeWidth="0.7" />
      <polygon points="38,50 44,50 41,56" fill="#bf3a2e" />
      <polygon points="52,50 58,50 55,56" fill="#ae3328" />
      <polygon points="43,31.5 45,34 43,36.5 41,34" fill="#2a2530" />
      <polygon points="53,31.5 55,34 53,36.5 51,34" fill="#2a2530" />
    </>
  ),

  // A window: jewel panes, each a little lighter at its centre, held by thick dark lead; the sky in panes radiating from the sun.
  glass: (u) => {
    const pane = (name: string, light: string, colour: string) => (
      <radialGradient id={`${u}${name}`} cx="50%" cy="50%" r="60%">
        <stop offset="0" stopColor={light} />
        <stop offset="0.7" stopColor={colour} />
      </radialGradient>
    );
    return (
      <>
        <defs>
          {pane('A', '#ffd66b', '#f2a900')}
          {pane('B', '#6f9fe8', '#1f5fbf')}
          {pane('C', '#58c184', '#1f8a4c')}
          {pane('D', '#a47ad6', '#6a3fa0')}
          {pane('E', '#f2a3b9', '#e36a8d')}
          {pane('F', '#7dd3df', '#2aa7b8')}
          {pane('G', '#fffaf0', '#f3edd8')}
        </defs>
        <g stroke="#1c1a22" strokeWidth="2" strokeLinejoin="round">
          {/* Sky: panes radiating from the sun. */}
          <polygon points="0,0 40,0 75,17 0,26" fill={`url(#${u}F)`} opacity="0.75" />
          <polygon points="40,0 96,0 75,17" fill={`url(#${u}B)`} opacity="0.6" />
          <polygon points="96,0 96,40 75,17" fill={`url(#${u}F)`} opacity="0.6" />
          <polygon points="0,26 75,17 30,50 0,58" fill={`url(#${u}B)`} opacity="0.7" />
          <polygon points="75,17 96,40 96,58 66,50 30,50" fill={`url(#${u}D)`} opacity="0.55" />
          {/* Hill, in three panes. */}
          <path d="M-2 74V56Q14 49 30 46L36 74Z" fill={`url(#${u}C)`} />
          <path d="M30 46Q48 42 66 46L60 74H36Z" fill={`url(#${u}C)`} />
          <path d="M66 46Q82 49 98 56V74H60Z" fill={`url(#${u}C)`} />
          <circle cx="75" cy="17" r="8.5" fill={`url(#${u}A)`} />
          <polygon points={STAR} fill={`url(#${u}A)`} strokeWidth="1.6" />
          {/* Creature: a head pane and a belly pane. */}
          <path d="M35.2 40A13 13 0 0 1 60.8 40Z" fill={`url(#${u}E)`} />
          <path d="M35.2 40A13 13 0 0 0 60.8 40Z" fill={`url(#${u}D)`} />
          <circle cx="43.5" cy="34.5" r="3.2" fill={`url(#${u}G)`} strokeWidth="1.5" />
          <circle cx="53.5" cy="34.5" r="3.2" fill={`url(#${u}G)`} strokeWidth="1.5" />
          <rect x="1" y="1" width="94" height="70" fill="none" strokeWidth="2.5" />
        </g>
        <circle cx="43.5" cy="34.8" r="1.3" fill="#1c1a22" />
        <circle cx="53.5" cy="34.8" r="1.3" fill="#1c1a22" />
      </>
    );
  },
  // Realistic: no outlines, every form turned by gradients, a cast shadow, real eyes, air between near and far.
  realistic: (u) => (
    <>
      <defs>
        <linearGradient id={`${u}s`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#5f93cf" />
          <stop offset="0.7" stopColor="#bcd9ef" />
          <stop offset="1" stopColor="#f4e6cf" />
        </linearGradient>
        <radialGradient id={`${u}n`} cx="0.5" cy="0.5" r="0.5">
          <stop offset="0" stopColor="#fffbe6" />
          <stop offset="0.35" stopColor="#ffe9a3" />
          <stop offset="1" stopColor="#ffe9a3" stopOpacity="0" />
        </radialGradient>
        <linearGradient id={`${u}h`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#9fc46a" />
          <stop offset="0.5" stopColor="#5f8f45" />
          <stop offset="1" stopColor="#2f5230" />
        </linearGradient>
        <linearGradient id={`${u}f`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#a9c3c9" />
          <stop offset="1" stopColor="#c9dbd6" />
        </linearGradient>
        <radialGradient id={`${u}b`} cx="0.36" cy="0.3" r="0.78">
          <stop offset="0" stopColor="#f3c9a0" />
          <stop offset="0.4" stopColor="#c98a56" />
          <stop offset="0.8" stopColor="#8a5632" />
          <stop offset="1" stopColor="#5b3620" />
        </radialGradient>
        <radialGradient id={`${u}e`} cx="0.4" cy="0.35" r="0.7">
          <stop offset="0" stopColor="#6b4a2c" />
          <stop offset="1" stopColor="#24160c" />
        </radialGradient>
        <filter id={`${u}z`}>
          <feGaussianBlur stdDeviation="1.6" />
        </filter>
      </defs>
      <rect width="96" height="72" fill={`url(#${u}s)`} />
      <circle cx="76" cy="16" r="15" fill={`url(#${u}n)`} />
      <circle cx="76" cy="16" r="5.2" fill="#fffdf0" />
      {/* A far ridge, pale with distance. */}
      <path d="M-2 50Q18 38 36 44T70 40T98 46V60H-2Z" fill={`url(#${u}f)`} />
      <path d={HILL} fill={`url(#${u}h)`} />
      <path d="M10 60q4-5 7 0M24 54q3-5 6 0M66 53q3-5 6 0M80 59q3-5 6 0M38 50q2-4 5 0" fill="none" stroke="#cfe08f" strokeWidth="0.7" strokeLinecap="round" opacity="0.7" />
      <ellipse cx="50" cy="47" rx="13" ry="3.2" fill="#1d2a16" opacity="0.45" filter={`url(#${u}z)`} />
      <circle cx="48" cy="35" r="12" fill={`url(#${u}b)`} />
      <path d="M39 30q2-4 6-5M41 40q-2-3-2-6M52 45q4-1 6-4" fill="none" stroke="#f6dcbc" strokeWidth="0.6" strokeLinecap="round" opacity="0.55" />
      <ellipse cx="43.5" cy="33.5" rx="2.6" ry="2.9" fill="#f7f1e6" />
      <ellipse cx="53" cy="33.5" rx="2.6" ry="2.9" fill="#f7f1e6" />
      <circle cx="44" cy="34" r="1.8" fill={`url(#${u}e)`} />
      <circle cx="53.5" cy="34" r="1.8" fill={`url(#${u}e)`} />
      <circle cx="43.4" cy="33.3" r="0.55" fill="#fff" />
      <circle cx="52.9" cy="33.3" r="0.55" fill="#fff" />
      <path d="M45 40q3 1.6 6 0" fill="none" stroke="#4a2a18" strokeWidth="0.9" strokeLinecap="round" />
      <circle cx="18" cy="13" r="3.6" fill={`url(#${u}n)`} />
      <circle cx="18" cy="13" r="0.9" fill="#fff" />
    </>
  ),
  // Low poly: flat facets and nothing else, each a shade its facing earns under a light from the upper left.
  lowpoly: () => (
    <>
      <polygon points="0,0 96,0 96,26 0,22" fill="#9fd4f2" />
      <polygon points="0,22 96,26 96,46 0,44" fill="#c2e5f6" />
      <polygon points="0,44 96,46 96,72 0,72" fill="#dff2f7" />
      {/* Sun: six facets. */}
      <polygon points="76,16 76,7 84,11.5" fill="#ffe58a" />
      <polygon points="76,16 84,11.5 84,20.5" fill="#ffd24a" />
      <polygon points="76,16 84,20.5 76,25" fill="#f2b53a" />
      <polygon points="76,16 76,25 68,20.5" fill="#f5c043" />
      <polygon points="76,16 68,20.5 68,11.5" fill="#ffdc6b" />
      <polygon points="76,16 68,11.5 76,7" fill="#fff0a8" />
      {/* Star: a small gem. */}
      <polygon points="18,7 22,13 18,13" fill="#b79cf0" />
      <polygon points="18,7 18,13 14,13" fill="#cdb8f7" />
      <polygon points="14,13 22,13 18,20" fill="#8f73d6" />
      {/* Far hills, paler. */}
      <polygon points="0,50 22,36 40,50" fill="#a9d9a0" />
      <polygon points="22,36 40,50 52,40" fill="#93c98b" />
      <polygon points="52,40 74,34 96,48 40,50" fill="#9dd195" />
      {/* The hill, in facets. */}
      <polygon points="0,72 0,58 20,50 28,72" fill="#7cc67a" />
      <polygon points="20,50 48,44 44,72 28,72" fill="#6fba6f" />
      <polygon points="48,44 76,50 66,72 44,72" fill="#5fae62" />
      <polygon points="76,50 96,58 96,72 66,72" fill="#48934f" />
      <polygon points="20,50 48,44 34,47" fill="#93d68d" />
      {/* Its shadow, then the creature: a gem of orange facets. */}
      <polygon points="38,48 48,46 60,48 50,50" fill="#2f6a3a" opacity="0.5" />
      <polygon points="48,22 58,27 48,34" fill="#ffb45c" />
      <polygon points="48,22 48,34 38,27" fill="#ffd08a" />
      <polygon points="38,27 48,34 36,38" fill="#ffbf70" />
      <polygon points="58,27 60,38 48,34" fill="#f08a3c" />
      <polygon points="36,38 48,34 42,46" fill="#f5a04a" />
      <polygon points="48,34 60,38 54,46" fill="#d9742e" />
      <polygon points="48,34 54,46 42,46" fill="#e5822f" />
      <polygon points="42.2,33 44,31 45.8,33 44,35" fill="#2a2140" />
      <polygon points="50.2,33 52,31 53.8,33 52,35" fill="#2a2140" />
      <polygon points="45,39 51,39 48,41.5" fill="#8a3f1c" />
    </>
  ),
};

/** The ids of the styles that have a picture. */
export const STYLE_ART_IDS = Object.keys(PICTURES);

/** The picture of one art style (nothing for a style without one). */
export function StyleArt({ id }: { id: string }) {
  // (React's own id, without the punctuation that a `url(#…)` would trip over.)
  const unique = useId().replace(/[^a-zA-Z0-9]/g, '');
  const picture = PICTURES[id];
  if (!picture) return null;
  return (
    <svg className="style-art" viewBox="0 0 96 72" preserveAspectRatio="xMidYMid slice" aria-hidden="true" focusable="false">
      {picture(`sa${unique}${id}`)}
    </svg>
  );
}
