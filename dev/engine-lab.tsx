// The game engine's animation on its own, large, flat and solid: for looking at it closely.
// http://localhost:5199/dev/engine-lab.html (?p=0.4 holds the build at 40%; ?still stops the pops)
import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource-variable/inter';
import '../src/theme.css';
import '../src/styles.css';
import '../src/editor.css';
import { EngineAnimation, type EnginePop } from '../src/components/EngineAnimation';

const art = (fill: string, shape: string) => `<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 64 64">${shape.replace(/FILL/g, fill)}</svg>`;
const ARTS = [
  art('#f07a2b', '<path d="M10 40 q-6 -16 10 -20 l6 14z M20 44 a16 10 0 1 0 32 0 a16 10 0 1 0 -32 0 M44 22 l5 -10 l5 10 l5 -8 l1 14 q-2 10 -12 8z" fill="FILL" stroke="#3a2c22" stroke-width="3"/>'),
  art('#fff1d6', '<path d="M32 8 q18 16 18 30 a18 18 0 0 1 -36 0 q0 -14 18 -30z" fill="FILL" stroke="#3a2c22" stroke-width="3"/><circle cx="26" cy="36" r="4" fill="#f4c06b"/>'),
  art('#58c66a', '<circle cx="32" cy="34" r="20" fill="FILL" stroke="#3a2c22" stroke-width="3"/><circle cx="25" cy="30" r="3" fill="#2a2238"/><circle cx="39" cy="30" r="3" fill="#2a2238"/>'),
  art('#5a8dee', '<rect x="14" y="18" width="36" height="32" rx="8" fill="FILL" stroke="#3a2c22" stroke-width="3"/><path d="M24 34 h16" stroke="#3a2c22" stroke-width="3" stroke-linecap="round"/>'),
];
const url = (svg: string) => `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;

function Lab() {
  const q = new URLSearchParams(location.search);
  const held = q.has('p') ? Number(q.get('p')) : null;
  const [t, setT] = useState(0);
  const [pops, setPops] = useState<EnginePop[]>([]);
  useEffect(() => {
    const start = performance.now();
    const timer = window.setInterval(() => setT(((performance.now() - start) / 1000) % 16), 200);
    return () => window.clearInterval(timer);
  }, []);
  useEffect(() => {
    if (q.has('still')) return;
    // A drawing is finished every few seconds; now and then two at once.
    let n = 0;
    const timer = window.setInterval(() => {
      const add = n % 4 === 3 ? 2 : 1;
      setPops((all) => [...all, ...Array.from({ length: add }, (_, i) => ({ key: `p${all.length + i}`, url: url(ARTS[(all.length + i) % ARTS.length]), svg: ARTS[(all.length + i) % ARTS.length] }))]);
      n++;
    }, 3200);
    return () => window.clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const progress = held ?? Math.min(1, t / 14);
  const scale = Number(q.get('scale') ?? 2);
  return (
    <div style={{ display: 'flex', gap: 80, padding: '120px 80px', background: 'var(--surface-raised)', minHeight: '100vh', alignItems: 'flex-start', flexWrap: 'wrap' }}>
      {[false, true].map((depth) => (
        <div key={String(depth)} style={{ width: 200 * scale, height: 170 * scale }}>
          <div style={{ transform: `scale(${scale})`, transformOrigin: '0 0' }}>
            <EngineAnimation pops={pops} progress={progress} depth={depth} />
          </div>
        </div>
      ))}
    </div>
  );
}

createRoot(document.getElementById('root')!).render(<Lab />);
