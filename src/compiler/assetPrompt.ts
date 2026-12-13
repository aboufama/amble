import { FOR_CHILDREN } from './kids';
import { artBrief, pixelGrid, type ArtBrief } from '../project/styles';
import type { WorldMode } from '../project/types';

// -----------------------------------------------------------------------------
// Asset prompts
// -----------------------------------------------------------------------------

/** A costume a sprite already has, for its other costumes to be drawn from. */
export interface ArtReference {
  name: string;
  description: string;
  width: number;
  height: number;
  /** Its drawing (an image model's costume has none: only its description is passed on). */
  svg?: string;
}

/**
 * A sprite's costumes are animation frames, each drawn in its own request: the later ones are given
 * the first one's drawing, to copy and change only where their description says.
 */
function referenceNote(opts: { spriteName: string; width: number; height: number }, ref: ArtReference): string {
  const resized = ref.width !== opts.width || ref.height !== opts.height;
  return `
"${opts.spriteName}" already has the costume "${ref.name}" (${ref.width} x ${ref.height} px: ${ref.description}), drawn below. The game swaps a sprite's costumes in place, as animation frames, so anything that differs between them without a reason makes the character flicker. Draw the new costume by copying that drawing and editing it:
- Keep the same character exactly: the same shapes, proportions, colours, gradients and line weight, at the same size and in the same position on the canvas. Copy the parts that don't change as they are, element for element, with the same numbers.
- Change only what the new costume's description asks for (a leg forward, wings down, eyes closed, a mouth open), by moving or redrawing those parts alone.
- If the new costume is not the same character or thing at all (an explosion, a broken version, another item), draw what is asked instead, in the same style, palette and line weight, at a matching size.${
    resized ? `\n- This canvas is ${opts.width} x ${opts.height} px, not ${ref.width} x ${ref.height}: keep the character the size it is there if it fits, centred the same way, and otherwise scale it down just enough to fit.` : ''
  }
Costume "${ref.name}":
${ref.svg}`;
}

/**
 * How a costume is drawn (not a backdrop, and not pixel art): in parts that can move, and with a
 * studio artist's care. Found over rounds of the asset gauntlet (bench/assets): each rule here is
 * one that visibly improved the same four subjects.
 */
const COSTUME_CRAFT = `

# Parts: it is drawn so it can move
- Every part that can move is a <g> of its own with an id and data-pivot="x y": the point it turns about, where it is attached (the shoulder, the hip, the neck, the base of the tail, the hub of a wheel), in the picture's own units. Turning the group about that point swings the part the way the real thing moves.
- Ids, where they exist: body, head, jaw, ear, arm-front, arm-back, leg-front, leg-back, tail, wing-front, wing-back, wheel-front, wheel-back, and anything held by its own name (sword, shield, board).
- Groups nest the way the parts are attached, and the order inside a group is the order they are painted: inside <g id="body">, first what is behind the body (arm-back, leg-back, tail, wing-back), then the body's own shapes, then what is in front (head, leg-front, arm-front). What a hand holds is inside that arm's group. No transform on these groups.
- Parts overlap where they join: a limb starts well inside the body, with a rounded end, so no gap opens when it turns 30 degrees either way.
- Only what really moves on such a thing is a part: a creature's limbs, head, jaw, tail and wings; a machine's wheels, flaps, turret, hatch or propeller, and what it carries (a missile, a bomb). A plane's wings and a car's body are not parts. A thing that doesn't move at all (a coin, a rock) has no parts.

# Craft
- Draw it the way a game studio's artist would. A strong silhouette that says what it is at a glance, with a line of action: a living thing leans, crouches or strides, its weight on its feet; a machine is shown doing what it does (a jet in flight, wheels up).
- Shapes are smooth paths with curves, never a pile of circles and rectangles. Proportions are believable and a little pushed. Living things have expressive eyes with a glint and a mouth; machines have no face: glass, intakes, lights and markings.
- Light comes from the top left: every large shape has a shade shape on its lower right and a highlight on its upper left, in the style's colours; what is behind is a darker value than what is in front (the back arm, the back leg, the far wing).
- Small details say what it is and stop it looking plain: straps, rivets, fur tufts, claws, panel lines, a stripe, a decal.
- Every shape sits inside the outline of the part it belongs to: nothing pokes out, no stray lines, and the stroke is the same weight everywhere.
- 35 to 70 shapes for a character or a vehicle (a simple thing, like a coin, needs far fewer). The picture fills its canvas.`;

const COSTUME_ONLY = 'Draw only the physical sprite, isolated in the requested pose. Omit all particles, exhaust, wakes, dust, speed lines, trails, external glow, shadows on the ground and other transient effects, even in references or action poses. The engine adds these separately. Keep attached parts, markings, highlights and internal shading. Directional art points RIGHT (+X), including top views and every animation frame. The engine turns it in play. Keep directionless objects neutral.';

export function svgPrompt(opts: {
  kind: 'costume' | 'backdrop';
  mode: WorldMode;
  width: number;
  height: number;
  description: string;
  spriteName: string;
  gameTitle: string;
  /** The game's art brief, the same for every picture (Amble's own look when left out). */
  style?: ArtBrief;
  /** A costume this sprite already has: the new one is drawn from it. */
  reference?: ArtReference;
}): { system: string; user: string } {
  const style = opts.style ?? artBrief('');
  const heading = style.preset ? `: ${style.preset.label} (${style.preset.words})` : '';
  // The brief comes first and is the same in every request of a game; the rules for this kind of picture follow.
  const system = `You are the artist of a 2D game made in Amble, a game maker for kids: you draw the game's pictures as SVG code, one picture per request. Reply with JSON: { "svg": "<svg ...>...</svg>" }.

# The game's art style${heading}
${style.svg}
Every picture of the game is drawn in its own request, by an artist who cannot see the other pictures, and together they must look like one artist's work. So keep to this brief in every picture: the same colours for the same things, the same outlines, the same shading and the same amount of detail.

# Rules
- The root <svg> must have xmlns="http://www.w3.org/2000/svg", width, height and viewBox="0 0 W H" exactly as requested.
- ${opts.kind === 'backdrop' ? 'Fill the whole canvas (it is a background), in the same style as the sprites. Keep it simple enough that sprites stand out in front of it.' : 'Transparent background: do not draw a background rectangle. The subject should fill most of the canvas with about 4 px margin.'}
- ${opts.kind === 'costume' ? COSTUME_ONLY : 'No characters in the foreground.'}
- You may draw with these, unless the art style rules some of them out: path, rect, circle, ellipse, polygon, polyline, line and g; linearGradient, radialGradient, pattern, clipPath, mask and use (pointing at an id in the same picture); and, only where the style calls for them, filters made of feGaussianBlur, feDropShadow, feOffset, feMerge, feFlood, feComposite, feColorMatrix, feTurbulence and feDisplacementMap. Give colours and strokes as attributes (fill="#ffcc00" stroke-width="3"), not with <style> or class.
- No <image>, <foreignObject>, <script>, animation, links, event handlers, external references, CSS files or fonts: they are removed. No text unless asked.
- Keep it under 12 KB.
- ${FOR_CHILDREN}${opts.kind === 'costume' && !style.pixel ? COSTUME_CRAFT : ''}`;
  const lines = [`Game: ${opts.gameTitle}`, `Sprite: ${opts.spriteName}`, `Draw a ${opts.kind} of ${opts.width} x ${opts.height} px${style.words ? `, in the game's art style (${style.name})` : ''}: ${opts.description}`];
  if (style.pixel) {
    const grid = pixelGrid(opts.width, opts.height, opts.kind === 'backdrop');
    lines.push(`Pixel grid: one pixel is ${grid.size} x ${grid.size} units, so this picture is ${grid.columns} x ${grid.rows} pixels; every x, y, width and height is a multiple of ${grid.size}.`);
  }
  if (opts.kind === 'costume' && /\b(?:separate(?:ly)?|detached|independent(?:ly)?|open sockets?|empty sockets?)\b/i.test(opts.description)) {
    lines.push('A part supplied separately is drawn by the game. Leave its attachment point open and omit that part entirely, including its outline and shadow.');
  }
  if (opts.kind === 'costume' && opts.reference?.svg) lines.push(referenceNote(opts, opts.reference));
  return { system, user: lines.join('\n') };
}

export function imagePrompt(opts: {
  kind: 'costume' | 'backdrop';
  mode: WorldMode;
  description: string;
  gameTitle: string;
  /** The game's art brief (Amble's own look when left out). */
  style?: ArtBrief;
  /** A costume this sprite already has (an image model is only told what it shows). */
  reference?: Pick<ArtReference, 'name' | 'description'>;
}): string {
  const look = opts.style?.image ?? '';
  if (opts.kind === 'backdrop') {
    return look
      ? `A 2D video game background for "${opts.gameTitle}": ${opts.description}. Art style: ${look}. Every picture of the game is in this style. No text, no characters in the foreground.`
      : `A colorful 2D video game background for "${opts.gameTitle}": ${opts.description}. Flat, friendly cartoon style like Scratch, clean shapes, no text, no characters in the foreground.`;
  }
  const same = opts.reference
    ? ` It is another costume of a sprite that already has the costume "${opts.reference.name}", which shows: ${opts.reference.description}. Where this one shows the same character or thing, keep its colours, proportions and details the same, and change only what this costume asks for.`
    : '';
  return `A single game sprite for "${opts.gameTitle}": ${opts.description}. ${
    look ? `Art style: ${look}. Every picture of the game is in this style. Centered` : 'Flat cartoon style like Scratch costumes, bold clean outlines, bright colors, centered'
  }, isolated on a transparent background, no text.${same} ${COSTUME_ONLY}`;
}

/**
 * The request for one sound a game asked for. `candidates` are the closest library sounds, best
 * first ("id | name | what it is"); `styles` are the styles the composer knows ("id: what it
 * sounds like"); `music` asks for a loop to play under the game rather than an effect.
 */
export function soundPrompt(req: { name: string; description: string; gameTitle?: string; music: boolean; candidates: string[]; styles: string[] }): { system: string; user: string } {
  const intro = `You choose one sound for a kid's 2D game. You are told what the game asked for, and shown the closest sounds in Amble's sound library (id | name | what it is). Reply with JSON: { "use", "libraryId", "effect", "music" }.

Use the library when you can: its sounds are designed and tested. If a listed sound is the right kind of thing, with about the right length and mood, reply { "use": "library", "libraryId": "<the id, exactly as listed>", "effect": null, "music": null }. Choose by what the game asked for, not only by name. Only when none of them fits, design the sound yourself.`;
  const effect = `# Designing your own effect
Reply { "use": "effect", "libraryId": "", "effect": { "layers": [...], "reverb", "echo", "echoTime", "chorus", "drive", "crush" }, "music": null }.
"layers" are 1 to 8 voices mixed together. A convincing sound usually has 2 to 4: a body, a transient (a click or burst of noise) and some air or ring. reverb, echo, chorus, drive and crush (8-bit crunch) are 0..1, 0 = off.
Each layer:
- source: "sine", "triangle", "saw", "square" (tones); "noise" (hiss) or "rumble" (low noise); "pluck" (a plucked string); or a ready-made "bell", "kick", "snare", "hat", "clap", "tom", "cymbal" (for these only start, duration (how long it rings), freq (its pitch), volume and notes matter).
- start and duration in seconds; freq -> freqEnd in Hz (the pitch glides: up for a jump or power-up, down for a laser, a fall, getting hurt).
- attack, decay, sustain, release: struck or plucked = attack 0.001, decay = duration, sustain 0; held = attack 0.01, sustain 0.8; a swell = a long attack.
- vibratoRate / vibratoDepth (Hz / semitones) and tremoloRate / tremoloDepth (Hz / 0..1): slow = wobble, 25 Hz and up = rough, buzzing, growling.
- detune (cents; three copies, for a thick sound), pulseWidth (square: 0.5 square, 0.1 thin), fmRatio / fmAmount (sine: 3.5 / 2 = bell, 1.4 / 5 = clang, 1 / 3 = growl).
- filter: "lowpass", "highpass", "bandpass" or "none"; cutoff -> cutoffEnd in Hz (a sweep); resonance 0..1. Noise through a band-pass sweeping up = whoosh; through a low-pass falling from 5000 to 200 = explosion; through a high-pass at 5000 = hiss, sizzle, rain.
- notes: a run in semitones above freq ([0, 4, 7, 12] = a rising arpeggio), one every noteStep seconds; [] = one note.
Write every field (0 for numbers you don't use, "none", []). Keep an effect under 2 seconds unless it is asked to be long.
Examples (only the fields that matter):
- coin: square 988 Hz for 0.07 s (sustain 0.8); then at start 0.07 a square 1319 Hz, decay 0.3, sustain 0; reverb 0.15.
- jump: square 270 -> 650 Hz, duration 0.16, decay 0.16, sustain 0.
- explosion: noise 0.9 s through lowpass 5500 -> 150, decay 0.9, sustain 0; rumble 1.1 s through lowpass 1000 -> 90; sine 150 -> 60 Hz for 0.4 s; drive 0.3.
- sparkle: bell at 1568 Hz, notes [0, 4, 7, 12, 16], noteStep 0.06, duration 0.3; reverb 0.4, echo 0.3, echoTime 0.12.
- growl: saw 80 -> 65 Hz for 0.8 s, tremolo 27 Hz depth 0.8, bandpass 500, resonance 0.4; drive 0.5.`;
  const music = `# Asking for your own music
Reply { "use": "music", "libraryId": "", "effect": null, "music": { "style", "tempo", "key", "mood", "energy", "seed", "chords", "melody" } }.
A composer then writes a seamless loop (drums, bass, chords and a lead melody) from:
- style: one of the styles below.
- tempo in beats per minute (0 = the style's own); key ("" = any); mood; energy 0 (sparse, gentle) .. 1 (busy, driving).
- seed: any whole number; a different seed writes a different tune.
- chords: one per bar in roman numerals, e.g. ["I", "V", "vi", "IV"] or ["i", "bVII", "bVI", "V"]; [] = the style's own.
- melody: [] to have it composed (usually best); or your own tune on an eighth-note grid, as scale steps 1..15 (1 = the key note, 8 = an octave up), 0 = rest, -1 = hold the last note.
Styles:
${req.styles.map((s) => `- ${s}`).join('\n')}`;
  const system = `${intro}\n\n${req.music ? music : effect}`;
  const game = req.gameTitle?.trim() ? `The game "${req.gameTitle.trim()}"` : 'The game';
  const what = req.music ? 'music' : 'sound';
  const list = req.candidates.length ? req.candidates.map((c, i) => `${i + 1}. ${c}`).join('\n') : '(nothing close)';
  const user = `${game} asks for the ${what} "${req.name}": ${req.description}\n\nClosest library sounds, best match first:\n${list}`;
  return { system, user };
}
