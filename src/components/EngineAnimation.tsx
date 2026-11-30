import { useEffect, useMemo, useRef, useState } from 'react';

/**
 * What people picture when they hear "game engine": a little machine drawn in pen on paper. It
 * reacts to what happens in the build instead of looping: mail dropped in its hopper makes it gulp,
 * its gears and piston speed up, its lights chase and it lets off steam; its dial follows the build's
 * progress; and every drawing that is finished drops out of its slot onto the conveyor, rides it to
 * the end, and hops off. Its lights and steam take the colours of the drawings it makes.
 */

/** A gear's outline: `teeth` square-ish teeth around a circle of radius r. */
function gear(cx: number, cy: number, r: number, teeth: number): string {
  const pts: string[] = [];
  const outer = r + 3.2;
  const step = (Math.PI * 2) / teeth;
  const at = (a: number, rr: number) => `${(cx + Math.cos(a) * rr).toFixed(2)},${(cy + Math.sin(a) * rr).toFixed(2)}`;
  for (let i = 0; i < teeth; i++) {
    const a0 = i * step;
    pts.push(at(a0, r), at(a0 + step * 0.18, outer), at(a0 + step * 0.48, outer), at(a0 + step * 0.66, r));
  }
  return `M${pts.join(' L')} Z`;
}

/** A drawing the engine has finished: it comes out of the machine. */
export interface EnginePop {
  key: string;
  url: string;
  /** The drawing's SVG, to take its colours. */
  svg?: string;
}

/** The colours a drawing uses most (from its SVG's fills), most used first. */
export function svgColors(svg: string, max = 3): string[] {
  const counts = new Map<string, number>();
  for (const m of svg.matchAll(/(?:fill|stop-color)\s*[:=]\s*["']?\s*(#[0-9a-fA-F]{6}|#[0-9a-fA-F]{3})\b/g)) {
    let c = m[1].toLowerCase();
    if (c.length === 4) c = `#${c[1]}${c[1]}${c[2]}${c[2]}${c[3]}${c[3]}`;
    // Near-white and near-black outlines aren't the drawing's colours.
    const n = parseInt(c.slice(1), 16);
    const r = n >> 16;
    const g = (n >> 8) & 255;
    const b = n & 255;
    const light = (Math.max(r, g, b) + Math.min(r, g, b)) / 2;
    if (light > 238 || light < 22) continue;
    counts.set(c, (counts.get(c) ?? 0) + 1);
  }
  return [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, max).map(([c]) => c);
}

const reduceMotion = () => typeof window !== 'undefined' && (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches || document.documentElement.dataset.motion === 'reduce');

export function EngineAnimation({ label, pops = [], progress = 0 }: { label?: string; pops?: EnginePop[]; progress?: number }) {
  const gearBig = useRef<SVGGElement>(null);
  const gearSmall = useRef<SVGGElement>(null);
  const piston = useRef<SVGGElement>(null);
  const hopper = useRef<SVGGElement>(null);
  const belt = useRef<SVGPathElement>(null);
  const puffs = useRef<SVGGElement>(null);
  const loops = useRef<Animation[]>([]);
  const [chase, setChase] = useState(0);
  // Drawings out of the machine so far (each comes out once).
  const [out, setOut] = useState<EnginePop[]>([]);
  const seen = useRef(new Set<string>());
  const colors = useMemo(() => {
    const all = pops.flatMap((p) => (p.svg ? svgColors(p.svg, 2) : []));
    return all.length ? [...new Set(all)].slice(-3) : ['var(--ink-3)', 'var(--ink-3)', 'var(--ink-3)'];
  }, [pops]);

  // The machine's moving parts run steadily and slowly; events speed them up for a moment.
  useEffect(() => {
    if (reduceMotion()) return;
    const spin = (el: Element | null, ms: number, dir = 1) =>
      el?.animate([{ transform: 'rotate(0deg)' }, { transform: `rotate(${360 * dir}deg)` }], { duration: ms, iterations: Infinity });
    const pump = (el: Element | null) =>
      el?.animate([{ transform: 'translateY(0)' }, { transform: 'translateY(13px)' }], { duration: 900, iterations: Infinity, direction: 'alternate', easing: 'ease-in-out' });
    loops.current = [spin(gearBig.current, 5200), spin(gearSmall.current, 3400, -1), pump(piston.current)].filter(Boolean) as Animation[];
    return () => loops.current.forEach((a) => a.cancel());
  }, []);

  /** Something happened: the machine works harder for a moment (smoothly), chases its lights and lets off steam. */
  const busy = useRef<number | null>(null);
  const kick = (ms = 1600) => {
    if (reduceMotion()) return;
    for (const a of loops.current) a.updatePlaybackRate(3.2);
    setChase((c) => c + 1);
    puffs.current?.querySelectorAll('circle').forEach((c, i) =>
      c.animate(
        [
          { opacity: 0, transform: 'translate(0, 0) scale(0.5)' },
          { opacity: 0.95, transform: 'translate(2px, -6px) scale(1)', offset: 0.2 },
          { opacity: 0, transform: `translate(${8 + i * 4}px, -30px) scale(1.8)` },
        ],
        { duration: 1300, delay: i * 140, easing: 'cubic-bezier(0.2, 0.6, 0.3, 1)' },
      ),
    );
    if (busy.current) window.clearTimeout(busy.current);
    busy.current = window.setTimeout(() => loops.current.forEach((a) => a.updatePlaybackRate(1)), ms);
  };

  // Mail dropped in: it gulps.
  useEffect(() => {
    const got = () => {
      hopper.current?.animate([{ transform: 'scale(1, 1)' }, { transform: 'scale(1.08, 0.86)', offset: 0.3 }, { transform: 'scale(0.97, 1.05)', offset: 0.65 }, { transform: 'scale(1, 1)' }], { duration: 420, easing: 'ease-out' });
      kick(2200);
    };
    window.addEventListener('amble:mail', got);
    return () => window.removeEventListener('amble:mail', got);
  });

  // A drawing is finished: it comes out of the slot onto the conveyor.
  useEffect(() => {
    const fresh = pops.filter((p) => !seen.current.has(p.key));
    if (!fresh.length) return;
    for (const p of fresh) seen.current.add(p.key);
    setOut((o) => [...o, ...fresh].slice(-6));
    kick();
    belt.current?.animate([{ strokeDashoffset: 0 }, { strokeDashoffset: -24 }], { duration: 700, iterations: 2 });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pops]);

  const needle = -60 + 120 * Math.max(0, Math.min(1, progress));

  return (
    <div className="engine" role="img" aria-label={label ?? 'The game engine is building your change'}>
      <svg className="engine-art" viewBox="0 0 220 150" width="220" height="150" aria-hidden="true">
        {/* Steam from the chimney (only when it works hard) */}
        <g ref={puffs} className="engine-steam">
          {colors.map((c, i) => (
            <circle key={i} className="puff" cx="160" cy="20" r={5 - i * 0.6} style={{ fill: `color-mix(in srgb, ${c} 22%, var(--surface-raised))` }} />
          ))}
        </g>
        <path className="engine-ink engine-paper" d="M153.5 48.5 L154 25.5 Q154 23.6 156 23.6 L164.4 23.4 Q166.3 23.5 166.4 25.4 L166.6 48.6" />
        {/* The hopper, where letters go in */}
        <g ref={hopper} className="engine-hopper">
          <path className="engine-ink engine-paper" d="M82 49.6 L74.5 27.4 Q74 25.8 75.7 25.7 L144.2 25.5 Q145.9 25.6 145.4 27.2 L137.6 49.4" />
          <path className="engine-ink thin" d="M84 33 L136 32.6" />
        </g>
        {/* The body */}
        <path className="engine-ink engine-paper" d="M44.4 49.8 L175.4 49.2 Q181.6 49.3 181.5 55.6 L181.8 113.6 Q181.7 119.6 175.6 119.7 L44.6 120.2 Q38.4 120.1 38.6 113.8 L38.3 56 Q38.4 49.9 44.4 49.8 Z" />
        {/* Lights, in the colours of what it's making */}
        {colors.map((c, i) => (
          <circle key={`${chase}-${i}`} className={`engine-light ${chase ? 'chase' : ''}`} cx={52 + i * 11} cy="61" r="3.6" style={{ ['--lit' as string]: c, animationDelay: `${i * 110}ms` }} />
        ))}
        {/* Gears */}
        <g ref={gearBig} className="engine-gear">
          <path className="engine-ink engine-paper" d={gear(98, 89, 16, 10)} />
          <circle className="engine-ink" cx="98" cy="89" r="4.5" />
        </g>
        <g ref={gearSmall} className="engine-gear">
          <path className="engine-ink engine-paper" d={gear(124.6, 99, 10.2, 8)} />
          <circle className="engine-ink" cx="124.6" cy="99" r="3" />
        </g>
        {/* A piston */}
        <path className="engine-ink thin" d="M153 72 L169 72 L169 108 L153 108 Z" />
        <g ref={piston}>
          <path className="engine-ink engine-paper" d="M155.5 76 L166.5 76 L166.5 86 L155.5 86 Z" />
          <path className="engine-ink thin" d="M161 86 L161 104" />
        </g>
        {/* The dial follows the build */}
        <circle className="engine-ink engine-paper" cx="58" cy="94" r="11" />
        <path className="engine-needle" d="M58 94 L58 86" style={{ transform: `rotate(${needle}deg)` }} />
        {/* The slot drawings come out of, and the conveyor */}
        <path className="engine-ink" d="M96 120 L96 125 L124 125 L124 120" />
        <path ref={belt} className="engine-ink engine-belt-line" d="M14 133.5 L206 133" />
        <path className="engine-ink thin" d="M14 140.5 L206 140" />
        <circle className="engine-ink thin" cx="22" cy="137" r="3.4" />
        <circle className="engine-ink thin" cx="198" cy="136.8" r="3.4" />
      </svg>
      {/* What it has made: out of the slot, along the belt, and off the end */}
      <div className="engine-out" aria-hidden="true">
        {out.map((p) => (
          <img key={p.key} className="engine-made" src={p.url} alt="" draggable={false} />
        ))}
      </div>
    </div>
  );
}
