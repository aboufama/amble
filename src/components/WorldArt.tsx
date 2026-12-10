/**
 * 2D or 3D, as plainly as a picture can say it (LookQuestion.tsx): the same little scene twice, a
 * round creature, a block and a star. Flat and seen from the side for 2D; with depth for 3D (the
 * block shows three faces, the ground runs away to a horizon, things cast shadows and far ones are
 * smaller). Drawn here in SVG: nothing is loaded, and nothing in them is a particular game.
 */
export function WorldArt({ mode }: { mode: '2d' | '3d' }) {
  if (mode === '2d') {
    return (
      <svg className="world-art" viewBox="0 0 96 72" preserveAspectRatio="xMidYMid slice" aria-hidden="true" focusable="false">
        <rect width="96" height="72" fill="#cfe9ff" />
        <rect y="54" width="96" height="18" fill="#6cc070" />
        <rect y="54" width="96" height="4" fill="#8fd98a" />
        {/* A block, a creature on the ground beside it, and a star above: every shape flat, facing us. */}
        <rect x="56" y="34" width="22" height="20" fill="#f2a94e" />
        <circle cx="34" cy="42" r="12" fill="#ff7a59" />
        <circle cx="30" cy="40" r="2.6" fill="#fff" />
        <circle cx="38" cy="40" r="2.6" fill="#fff" />
        <circle cx="30.6" cy="40.4" r="1.2" fill="#2a2140" />
        <circle cx="38.6" cy="40.4" r="1.2" fill="#2a2140" />
        <path d="M30 46q4 3 8 0" fill="none" stroke="#2a2140" strokeWidth="1.4" strokeLinecap="round" />
        <path d="M67 10l2.6 6.2 6.7.5-5.1 4.4 1.6 6.5-5.8-3.5-5.8 3.5 1.6-6.5-5.1-4.4 6.7-.5z" fill="#ffd24a" />
        <circle cx="16" cy="14" r="6" fill="#fff" opacity="0.9" />
        <circle cx="23" cy="15" r="4.5" fill="#fff" opacity="0.9" />
      </svg>
    );
  }
  return (
    <svg className="world-art" viewBox="0 0 96 72" preserveAspectRatio="xMidYMid slice" aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id="world3d-sky" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#9fd0ff" />
          <stop offset="1" stopColor="#e6f4ff" />
        </linearGradient>
        <radialGradient id="world3d-ball" cx="0.36" cy="0.3" r="0.8">
          <stop offset="0" stopColor="#ffb39c" />
          <stop offset="0.55" stopColor="#ff7a59" />
          <stop offset="1" stopColor="#c94a34" />
        </radialGradient>
      </defs>
      <rect width="96" height="72" fill="url(#world3d-sky)" />
      {/* The ground runs away to the horizon: its lines meet far off. */}
      <path d="M0 30H96V72H0Z" fill="#6cc070" />
      <path d="M0 30H96" stroke="#57ab5e" strokeWidth="1" />
      <g stroke="#57ab5e" strokeWidth="0.8" fill="none" opacity="0.9">
        <path d="M48 30 4 72M48 30 26 72M48 30 48 72M48 30 70 72M48 30 92 72M48 30-30 72M48 30 126 72" />
        <path d="M0 36H96M0 44H96M0 56H96" />
      </g>
      {/* A far star, small; a block showing its top and two sides; the creature, round, with its shadow. */}
      <path d="M72 14l1.5 3.6 3.9.3-3 2.6.9 3.8-3.3-2-3.3 2 .9-3.8-3-2.6 3.9-.3z" fill="#ffd24a" />
      <ellipse cx="70" cy="61" rx="15" ry="4" fill="#2a4d2e" opacity="0.28" />
      <path d="M58 38 72 32 86 38 72 44Z" fill="#ffc978" />
      <path d="M58 38 72 44V60L58 54Z" fill="#f2a94e" />
      <path d="M86 38 72 44V60L86 54Z" fill="#c9812f" />
      <ellipse cx="30" cy="62" rx="12" ry="3.4" fill="#2a4d2e" opacity="0.3" />
      <circle cx="30" cy="48" r="13" fill="url(#world3d-ball)" />
      <circle cx="26" cy="45" r="2.8" fill="#fff" />
      <circle cx="35" cy="45" r="2.8" fill="#fff" />
      <circle cx="26.8" cy="45.5" r="1.3" fill="#2a2140" />
      <circle cx="35.8" cy="45.5" r="1.3" fill="#2a2140" />
      <path d="M26 52q4.5 3 9 0" fill="none" stroke="#2a2140" strokeWidth="1.4" strokeLinecap="round" />
      <ellipse cx="24" cy="40" rx="3.2" ry="2" fill="#fff" opacity="0.5" transform="rotate(-30 24 40)" />
    </svg>
  );
}
