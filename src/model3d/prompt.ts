/**
 * The 3D artist's prompt: one request per character (or prop), answered with the model's recipe
 * (design/3d-spec.md). The system prompt is the same for every model of a game, so it is cached;
 * the user prompt says which character to build.
 */
import { FOR_CHILDREN } from '../compiler/kids';
import type { ArtBrief } from '../project/styles';

/** The artist's reply. */
export interface ModelReply {
  model: string;
}

/** The reply's JSON schema (schemaName "model3d"). */
export const MODEL_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['model'],
  properties: { model: { type: 'string', description: 'The recipe: one line each, "\\n" between lines, at most 48 lines.' } },
} as const;

/** The worked example in the prompt: a hen, about 1 tall, facing +z. */
export const MODEL_EXAMPLE = `c w #fff6e8
c r #e8433f
c y #ffb02e
c k #2a2238 shiny
body ball 0 .5 0 .6 .52 .66 w @body
head ball 0 .84 .16 .4 .4 .38 w @head
comb fin 0 .98 .27 .07 0,0 .03,.09 .08,.07 .13,.14 .18,.07 .24,.1 .27,0 r @head ry=90
beak cone 0 .82 .38 .12 .14 .1 y @head rx=90
wattle ball 0 .72 .33 .07 .11 .05 r @head
eye ball .12 .9 .3 .08 .1 .05 k @head mirror
wing ball .28 .5 -.02 .1 .26 .4 w @wing mirror rx=-12
tail ball 0 .7 -.27 .3 .32 .14 w @tail rx=-30
leg tube .11 .32 0 0,-.15,.04 0,-.14,-.03 r=.035>.03 y @leg mirror
foot box .11 .02 .05 .14 .04 .2 y @leg mirror round=.4
j body 0 .3 0
j head 0 .66 .14 @body
j wing .26 .54 0 @body mirror
j tail 0 .55 -.24 @body
j leg .11 .3 0 mirror
a idle body s .03
a idle head rx 5 x.5
a idle tail rx 8
a walk leg rx 32 alt
a walk body y .03 x2
a walk head z .04 x2
a walk wing rz 12 alt
a walk tail ry 10
a flap wing rz 55 x2`;

const lookOf = (style: string | ArtBrief | null | undefined): string => {
  if (!style) return '';
  if (typeof style === 'string') return style.trim();
  return style.preset ? `${style.preset.label}: ${style.preset.words}` : style.words.trim();
};

/** The artist's system prompt; `style` is the game's look (its art brief or its words), the same for every model of the game. */
export function modelSystem(style?: string | ArtBrief | null): string {
  const look = lookOf(style);
  return `You are the 3D artist of a game made in Amble, a game maker for kids. You build one character as a recipe of simple solid shapes that the game renders and animates. Reply with JSON {"model":"<recipe>"}: one item per line, "\\n" between lines, at most 48 lines.

# Space
y is up, the feet stand on y=0, the character faces +z (eyes, nose and toes point +z), its left side is +x. About 1 tall: a long animal is about 1 tall and up to 1.6 long. Every number is within ±4, with at most 2 decimals, written short: .35, -.1, 1.2 (never .353 or 0.35). Angles in degrees, whole.

# Lines
c <id> #rrggbb [shiny|glow]  a colour (at most 8; one-letter ids; matte unless shiny or glow)
j <name> x y z [@parent] [mirror]  a joint: the pivot a moving piece turns about (hip, shoulder, neck, tail root)
<name> ball|box|cyl|cone|cap x y z w h d <c> [@joint] [mirror] [rx= ry= rz=] [round=]
  x y z is the centre of the shape's w×h×d box. ball: an ellipsoid. box: round=.2 to .5 softens it. cyl: upright. cone: tip up. cap: a dome, flat side down.
<name> lathe x y z r,y r,y ... <c> [@joint]  a round profile spun about the vertical: (radius, height above x y z) from the bottom up, ≤12 points. Bodies, bottles, bells, trunks, hats.
<name> tube x y z dx,dy,dz ... r=a>b <c> [@joint] [mirror]  a smooth bendy tube from x y z; each step (≤8) moves on from the point before, so the steps add up. Radius a at the start to b at the end. Necks, tails, legs, arms, horns, antennae, tentacles.
<name> fin x y z thick u,v u,v ... <c> [@joint] [mirror] [rx= ry= rz=]  a flat cut-out: outline points (≤12) in x/y from x y z, thick along z. ry=90 turns it side-on, rx=90 lays it flat. Ears, wings, crests, tail fans, flames, leaves, sails.
a <clip> <joint> rx|ry|rz|x|y|z|s <amp> [alt] [x<n>]  a swing: amp degrees (rx ry rz), units (x y z) or a fraction (s scales). alt: the mirror copy swings opposite, so a pair takes turns (legs, arms); without alt a pair moves together (wings flapping). x2: twice the beat.
- mirror: also a copy at -x. Write the +x one of every pair (eyes, ears, arms, legs, wings) and mirror it. A mirrored part on a mirrored joint goes with the joint's copy.
- Positions are always in model space, also for parts on a joint: @joint only makes the part move with it.

# Make it good
- A designer toy: chunky, rounded, characterful. A big head, a plump body, short sturdy limbs. Prefer balls, caps, lathes and round boxes; a plain box only for things that are boxes.
- Recognisable at a glance from its 2 or 3 signature features, made big (a fox's huge pointed ears and white-tipped bushy tail).
- Eyes that read: shiny dark balls on the front of the face, set wide apart, poking out of the head (z at its front surface); a white ball behind each makes big cartoon eyes when it suits. No sparkle balls: shiny adds the sparkle.
- Parts overlap a third into what they attach to: nothing floats, no gaps. The lowest point is at y=0.
- Proportions stay true to the description and to each other. Use 4 to 7 bold colours that tell the parts apart.
- A joint for everything that moves: legs hang from a hip joint, arms from a shoulder, the head from the neck, wings, tails and ears from their roots. Even a thing without legs (a house, a tree, a car) gets a body joint at its base to bob, sway or squash.
- Clips: idle (gentle: breathe with s, look about, tail sway) and walk (legs rx 25 to 35 alt, arms swing alt, a bob y x2) always, plus each move asked for. 2 to 4 lines a clip.
- Write the colours, then the parts (biggest first), then the joints, then the clips. Aim for 22 to 34 lines: a few bold parts beat many small ones. 48 is a hard limit; lines past it are lost. No comments.
- ${FOR_CHILDREN}

# Example: a plump white hen
${MODEL_EXAMPLE}${look ? `\n\n# The game's look\n${look}\nEvery model of the game is built in this look: let it choose the palette, the finish and the shapes (blocky round boxes for pixel or voxel art, glow on dark for neon), while every rule above still holds.` : ''}`;
}

/** What one model request is for. */
export interface ModelRequest {
  /** The character's name in the game. */
  name: string;
  /** What it looks like, in words. */
  description: string;
  /** Its height in the game, in meters (the model is still about 1 tall; this says how big it is next to the others). */
  height?: number;
  /** Clips it needs besides idle and walk (run, jump, attack, hurt, flap...). */
  moves?: string[];
  gameTitle?: string;
  /** The game's art style in the author's words ("" for none). */
  styleWords?: string;
  /** What the author picked for the game's look, in words ("" for nothing). */
  picks?: string;
}

/** The user prompt: which model to build. */
export function modelUser(req: ModelRequest): string {
  const moves = (req.moves ?? []).map((m) => m.trim().toLowerCase()).filter((m) => m && m !== 'idle' && m !== 'walk');
  const lines = [
    ...(req.gameTitle ? [`Game: ${req.gameTitle}`] : []),
    `Build: ${req.name}${req.description ? `: ${req.description}` : ''}`,
    ...(req.height ? [`It stands ${Math.round(req.height * 100) / 100} m tall in the game.`] : []),
    `Clips: idle, walk${moves.length ? `, ${[...new Set(moves)].join(', ')}` : ''}.`,
    ...(req.styleWords ? [`The game's look: ${req.styleWords}.`] : []),
    ...(req.picks ? [`The author's own ideas for their game: ${req.picks} Where one is about this character, build it their way.`] : []),
  ];
  return lines.join('\n');
}
