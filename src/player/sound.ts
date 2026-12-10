/**
 * The game's sound, on or off, from the editor's speaker button (a room full of games is loud).
 *
 * `soundSwitch` runs in the game's own frame, before the game: everything a game plays goes to its
 * audio context's `destination`, so each context hands out a gain of ours in its place, and the
 * button turns that gain to nothing. It works for any game, an engine game or a page the model wrote,
 * without the game knowing. It is written to stand alone (no imports, plain statements): the page
 * frame carries it as text (pageFrame.ts).
 */
export function soundSwitch(on: boolean): (on: boolean) => void {
  let sound = on;
  const outs: GainNode[] = [];
  try {
    const w = window as unknown as Record<string, { prototype: object } | undefined>;
    const Ctx = w.AudioContext || w.webkitAudioContext;
    const Base = w.BaseAudioContext || Ctx;
    const real = Base && Object.getOwnPropertyDescriptor(Base.prototype, 'destination');
    const speakersOf = real && real.get;
    if (Ctx && speakersOf) {
      const made = new WeakMap<object, GainNode>();
      Object.defineProperty(Ctx.prototype, 'destination', {
        configurable: true,
        get: function (this: AudioContext) {
          let out = made.get(this);
          if (!out) {
            const speakers = speakersOf.call(this) as AudioDestinationNode;
            out = this.createGain();
            out.gain.value = sound ? 1 : 0;
            out.connect(speakers);
            // (What a game may ask of a destination.)
            try {
              Object.defineProperty(out, 'maxChannelCount', { value: speakers.maxChannelCount });
            } catch (e) {
              /* it does without */
            }
            made.set(this, out);
            outs.push(out);
          }
          return out;
        },
      });
    }
  } catch (e) {
    /* no sound to switch */
  }
  return function (next: boolean) {
    sound = next;
    for (let i = 0; i < outs.length; i++) outs[i].gain.value = next ? 1 : 0;
  };
}

const KEY = 'amble:sound';

/** Is the games' sound on in this browser? (On, until the speaker button turns it off.) */
export function soundSetting(): boolean {
  try {
    return localStorage.getItem(KEY) !== 'off';
  } catch {
    return true;
  }
}

export function keepSoundSetting(on: boolean): void {
  try {
    if (on) localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, 'off');
  } catch {
    /* not kept: it lasts for this visit */
  }
}
