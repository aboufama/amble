/**
 * A 2D character drawn so it can move. The artist draws every part that moves as a group of its own,
 * with an id and the point it turns about (`<g id="leg-front" data-pivot="41 62">`), nested the way
 * the parts are attached (prompt.ts, svgPrompt). A character's other costumes are then made by
 * turning those parts, not by drawing it again: one short request says how far each part turns for
 * the new costume, and the drawing is posed here. So the frames of an animation are the same
 * character to the pixel, and they cost a fraction of a drawing. (A costume that turning parts
 * can't make is drawn, as before.)
 */

export interface RigPart {
  id: string;
  /** The point it turns about, in the picture's own units. */
  pivot: [number, number];
}

export interface Turn {
  part: string;
  /** Clockwise on the screen when positive. */
  degrees: number;
}

const GROUP = /<g\b([^>]*)>/gi;
const attr = (attrs: string, name: string): string | null => new RegExp(`(?:^|\\s)${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, 'i').exec(attrs)?.slice(1).find((v) => v !== undefined) ?? null;

function pivotOf(attrs: string): [number, number] | null {
  const xy = (attr(attrs, 'data-pivot') ?? '').trim().split(/[\s,]+/).map(Number);
  return xy.length === 2 && xy.every(Number.isFinite) ? [xy[0], xy[1]] : null;
}

/** The parts of a drawing that can be turned: its groups with an id and a pivot, in the order they are drawn (each id once). */
export function partsOf(svg: string): RigPart[] {
  const parts: RigPart[] = [];
  for (const m of svg.matchAll(GROUP)) {
    const id = attr(m[1], 'id')?.trim();
    const pivot = pivotOf(m[1]);
    if (id && pivot && !parts.some((p) => p.id === id)) parts.push({ id, pivot });
  }
  return parts;
}

/** A turn can be this far either way. */
const MOST = 180;

/** The drawing with those parts turned about their pivots. Parts it doesn't have are passed over; a part inside a turned part turns with it. */
export function poseSvg(svg: string, turns: Turn[]): string {
  const by = new Map<string, number>();
  for (const t of turns) {
    const d = Number(t?.degrees);
    if (typeof t?.part === 'string' && Number.isFinite(d) && d) by.set(t.part.trim(), Math.max(-MOST, Math.min(MOST, Math.round(d * 10) / 10)));
  }
  if (!by.size) return svg;
  const seen = new Set<string>();
  return svg.replace(GROUP, (tag, attrs: string) => {
    const id = attr(attrs, 'id')?.trim();
    const pivot = pivotOf(attrs);
    if (!id || !pivot || seen.has(id) || !by.has(id)) return tag;
    seen.add(id);
    const turn = `rotate(${by.get(id)} ${pivot[0]} ${pivot[1]})`;
    // (Before any transform the group has: the pivot is in the picture's units, outside the group's own.)
    const had = attr(attrs, 'transform');
    const rest = had === null ? attrs : attrs.replace(/\s+transform\s*=\s*(?:"[^"]*"|'[^']*')/i, '');
    return `<g${rest} transform="${had ? `${turn} ${had}` : turn}">`;
  });
}

export const POSE_SYSTEM = `You pose a character of a 2D game made in Amble. Its drawing is made of parts: groups that each turn about a pivot. You are given the drawing and the new costume that is wanted, and you say how far each part turns; the game turns them. Nothing is drawn again, so the new costume is the same character to the pixel.

Reply with JSON: { "redraw": false, "turns": [{ "part": its id, "degrees": a number }] }
- A turn is about the part's pivot, clockwise on the screen when positive. For a part that hangs down from its pivot (a leg, an arm at rest), a negative turn swings its end to the right and a positive one to the left. A part inside another turns with it, and can turn on its own as well.
- The character faces right unless its drawing shows otherwise: forward is the way it faces.
- Turn only what the new costume changes. A step: the two legs in opposite directions, 15 to 35 degrees, and the arms opposite the legs. A head or a tail: 5 to 15. A wing up or down: 20 to 45. A wheel: any angle. A swing of a sword arm: up to 80.
- "redraw": true, with no turns, when turning parts can't make the costume: it shows something else (an explosion, a broken or squashed version, another thing), or it needs what the drawing doesn't have (closed eyes, an open mouth without a jaw, something new in its hand).`;

export const POSE_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['redraw', 'turns'],
  properties: {
    redraw: { type: 'boolean' },
    turns: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['part', 'degrees'], properties: { part: { type: 'string' }, degrees: { type: 'number' } } } },
  },
} as const;

/** The message for a pose: the costume the sprite has, its parts, and the costume wanted. */
export function poseUser(o: { spriteName: string; from: { name: string; description: string; svg: string }; name: string; description: string }): string {
  const parts = partsOf(o.from.svg);
  return [
    `Sprite: ${o.spriteName}`,
    `It has the costume "${o.from.name}" (${o.from.description}):`,
    o.from.svg,
    `Its parts: ${parts.map((p) => `${p.id} (pivot ${p.pivot[0]} ${p.pivot[1]})`).join(', ')}.`,
    `The new costume, "${o.name}": ${o.description}`,
  ].join('\n');
}
