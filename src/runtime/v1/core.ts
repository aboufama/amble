/** The host owns RAF and pause/resume. The game owns time in seconds. This
 * adapter works with either RAF or setAnimationLoop and never starts a second loop. */
export function fixed(step: (dt: number) => void, draw: (alpha: number) => void, hz = 60, maxSteps = 8) {
  if (!Number.isFinite(hz) || hz <= 0 || !Number.isInteger(maxSteps) || maxSteps < 1) throw new RangeError('Invalid fixed step');
  const dt = 1 / hz;
  let previous: number | undefined, carry = 0, dropped = 0, ticks = 0;
  const reset = () => { previous = undefined; carry = dropped = ticks = 0; };
  function frame(nowMs: number) {
    if (!Number.isFinite(nowMs)) throw new RangeError('Pass the animation timestamp in milliseconds');
    if (previous !== undefined) carry += Math.max(0, nowMs - previous) / 1000;
    previous = nowMs;
    // A background tab must not fast-forward through the level on resume.
    const due = Math.floor(carry * hz + 1e-8);
    carry = Math.max(0, carry - due * dt);
    dropped += Math.max(0, due - maxSteps);
    for (let i = 0; i < Math.min(due, maxSteps); i++) {
      step(dt);
      ticks++;
      if (previous === undefined) break; // reset during step
    }
    draw(carry * hz);
  }
  return { frame, reset, get ticks() { return ticks; }, get dropped() { return dropped; } };
}

/** Physical codes map to actions. A quick tap survives a render with no
 * simulation step. Two bindings for one action can be held independently. */
export function controls(map: Record<string, string[]>, target: Window = window) {
  const bindings = new Map<string, string[]>();
  for (const [action, keys] of Object.entries(map)) {
    for (const key of keys) bindings.set(key, [...(bindings.get(key) ?? []), action]);
  }
  const held = new Set<string>(), pending = new Set<string>();
  const down = (action: string) => map[action]?.some(key => held.has(key)) ?? false;
  function press(e: KeyboardEvent) {
    const actions = bindings.get(e.code);
    if (!actions || e.ctrlKey || e.metaKey || e.altKey) return;
    e.preventDefault();
    if (e.repeat || held.has(e.code)) return;
    for (const a of actions) if (!down(a)) pending.add(a);
    held.add(e.code);
  }
  const release = (e: KeyboardEvent) => { held.delete(e.code); };
  const clear = () => { held.clear(); pending.clear(); };
  target.addEventListener('keydown', press);
  target.addEventListener('keyup', release);
  target.addEventListener('blur', clear);
  return {
    down, take: (action: string) => pending.delete(action), clear,
    axis: (negative: string, positive: string) => Number(down(positive)) - Number(down(negative)),
    dispose() {
      clear();
      target.removeEventListener('keydown', press);
      target.removeEventListener('keyup', release);
      target.removeEventListener('blur', clear);
    },
  };
}

/** Keep layout, simulation, and decorative randomness on separate streams. */
export function random(seed: number) {
  let state = seed >>> 0;
  return () => (state = (Math.imul(1664525, state) + 1013904223) >>> 0) / 4294967296;
}
