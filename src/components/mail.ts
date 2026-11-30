/**
 * Sending a change mails it to the game engine: the words lift off the field on a paper slip, fold
 * into a little envelope (its flap closes), and it flies in an arc into the engine's hopper on the
 * stage, which gulps it down. Only transform and opacity animate; under reduced motion nothing flies.
 */

const reduceMotion = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches || document.documentElement.dataset.motion === 'reduce';

/** The words as the computer keeps them: bytes in binary ("01101000 01101001"). */
export function toBinary(text: string): string {
  return [...new TextEncoder().encode(text)].map((b) => b.toString(2).padStart(8, '0')).join(' ');
}

/** Where the letter goes in: the engine's hopper if it's showing, else the top of the stage. */
function hopper(stage: Element): { x: number; y: number } {
  const engine = document.querySelector('.engine-art');
  const r = engine?.getBoundingClientRect();
  if (r && r.width) return { x: r.left + r.width * 0.5, y: r.top + r.height * 0.2 };
  const s = stage.getBoundingClientRect();
  return { x: s.left + s.width / 2, y: s.top + 24 };
}

export function mailLetter(words: string, from: HTMLElement | null, stage: Element | null): void {
  const text = words.trim();
  if (!from || !stage || reduceMotion() || !text) return;
  const a = from.getBoundingClientRect();
  if (!a.width) return;

  // 1. The words lift off the field on a paper slip.
  const slip = document.createElement('div');
  slip.className = 'mail-slip';
  slip.setAttribute('aria-hidden', 'true');
  slip.textContent = text;
  Object.assign(slip.style, { left: `${a.left}px`, top: `${a.top}px`, width: `${a.width}px`, height: `${a.height}px` });
  document.body.append(slip);

  // 2. ...and fold into a little envelope.
  const W = 112;
  const H = 72;
  const at = { x: a.left + Math.min(a.width / 2, 220) - W / 2, y: a.top - H - 10 };
  const scale = W / a.width;
  slip.animate(
    [
      { transform: 'translateY(0)', opacity: 1, offset: 0 },
      { transform: 'translateY(-6px)', opacity: 1, offset: 0.4 },
      { transform: `translate(${at.x - a.left}px, ${at.y - a.top + (H - a.height * scale) / 2}px) scale(${scale})`, opacity: 0, offset: 1 },
    ],
    { duration: 520, easing: 'cubic-bezier(0.4, 0, 0.2, 1)', fill: 'forwards' },
  ).onfinish = () => slip.remove();

  const envelope = document.createElement('div');
  envelope.className = 'mail-envelope';
  envelope.setAttribute('aria-hidden', 'true');
  const note = document.createElement('div');
  note.className = 'mail-note';
  note.textContent = text;
  const flap = document.createElement('div');
  flap.className = 'mail-flap';
  envelope.append(note, flap);
  Object.assign(envelope.style, { left: `${at.x}px`, top: `${at.y}px`, width: `${W}px`, height: `${H}px` });

  window.setTimeout(() => {
    document.body.append(envelope);
    // The flap closes over the words.
    flap.animate([{ transform: 'rotateX(180deg)' }, { transform: 'rotateX(0deg)' }], { duration: 260, delay: 60, easing: 'cubic-bezier(0.3, 0, 0.2, 1)', fill: 'both' });
    note.animate([{ opacity: 1 }, { opacity: 0.25 }], { duration: 200, delay: 160, fill: 'both' });

    // 3. It flies in an arc to the engine, 4. and drops into the hopper.
    const to = hopper(stage);
    const end = { x: to.x - W / 2 - at.x, y: to.y - H / 2 - at.y };
    const lift = Math.min(0, end.y) - 110;
    const arc = (t: number) => ({ x: end.x * t, y: lift * 2 * (1 - t) * t + end.y * t * t });
    const frames: Keyframe[] = [
      { transform: 'translate(0, 4px) scale(0.92)', opacity: 0, offset: 0 },
      { transform: 'translate(0, 0) scale(1)', opacity: 1, offset: 0.08 },
      { transform: 'translate(0, 0) scale(1) rotate(-3deg)', opacity: 1, offset: 0.3 },
    ];
    for (let i = 1; i <= 10; i++) {
      const t = i / 10;
      const p = arc(t);
      frames.push({ transform: `translate(${p.x}px, ${p.y}px) scale(${1 - 0.3 * t}) rotate(${-3 + 10 * t}deg)`, opacity: 1, offset: 0.3 + 0.56 * t });
    }
    frames.push({ transform: `translate(${end.x}px, ${end.y + 22}px) scale(0.45) rotate(4deg)`, opacity: 0, offset: 1 });
    envelope.animate(frames, { duration: 1250, easing: 'cubic-bezier(0.45, 0, 0.25, 1)', fill: 'forwards' }).onfinish = () => {
      envelope.remove();
      // The engine gulps it down (EngineAnimation listens).
      window.dispatchEvent(new Event('amble:mail'));
    };
  }, 300);
}
