import { facingSchema, type Facing } from '../project/facing';
/** JSON schemas for Structured Outputs (strict mode: every property required, no extras). */
import type { MapNote } from '../project/types';

const str = (description?: string) => ({ type: 'string', ...(description ? { description } : {}) });
const num = (description?: string) => ({ type: 'number', ...(description ? { description } : {}) });

export interface AssetRequest {
  target: string;
  kind: 'costume' | 'backdrop' | 'sound';
  name: string;
  description: string;
  width: number;
  height: number;
  reuse: boolean;
}

/** The game's map, as the author sees it: a few words per character (see MapNote). */
export const MAP_SCHEMA = {
  type: 'array',
  description: 'The map the author sees of the game: an entry for each character that is new or whose part changed, and for the world (the stage) if its part changed, named "World: <the world\'s name>" (for a quick change that changes no part: []).',
  items: {
    type: 'object',
    additionalProperties: false,
    required: ['name', 'role', 'does', 'meets'],
    properties: {
      name: str('The character\'s name.'),
      role: str('Its part, 1 to 3 words a kid would say: "you", "chases you", "the prize", "the boss" ("the world" for the world).'),
      does: { type: 'array', items: str(), description: '2 or 3 things it does, 2 to 4 words each: "arrows to walk", "faster each wave" (the world: "4 floors to climb", "new music each floor").' },
      meets: {
        type: 'array',
        description: 'What happens when it meets another character (touches, catches, eats, collects, hits it), wherever the code for it is: every meeting that matters, each told once, by the one that does it.',
        items: { type: 'object', additionalProperties: false, required: ['who', 'then'], properties: { who: str('The other\'s name.'), then: str('2 to 5 words, what happens and then its score or effect after a colon: "catches you: -1 heart", "eats it: +1", "lands on: bounce".') } },
      },
    },
  },
} as const;

/** Three ideas for the author's next change. */
export const NEXT_SCHEMA = { type: 'array', items: str(), description: 'Three ideas for the author\'s next change to this game, 2 to 5 words each, each a different kind of change: "Add a fox boss", "Make it night", "Eggs that hatch".' } as const;

/** A change to code already written: `find` (exact text in it) becomes `replace`. */
export interface CodeEdit {
  /** A piece's id ("e2") or a character's name. */
  in: string;
  find: string;
  replace: string;
}

/** The reply to a compile request: code for each piece, plus any characters and art they need. */
export interface PiecesReply {
  /** Editing (a quick change): changes to code already written. */
  edits?: CodeEdit[];
  pieces: Array<{ id: string; code: string }>;
  sprites: Array<{ name: string; description: string; x: number; y: number; size: number; direction: number; facing?: Facing; visible: boolean; code: string }>;
  assets: AssetRequest[];
  warnings: string[];
  /** Questions about words you had to guess at, each for one piece (shown on its block). */
  questions?: Array<{ piece: string; question: string }>;
  /** With the game piece: a name for the game. */
  title?: string;
  /** With the game piece: how to play, in one line. */
  howToPlay?: string;
  /** A quick change: characters the author asked to take out of the game, by name. */
  remove?: string[];
  /** A new game, or a quick change: the map's notes for the characters that are new or changed. */
  map?: MapNote[];
  /** A new game, or a quick change: ideas for the next change. */
  next?: string[];
}

export const PIECES_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['pieces', 'sprites', 'assets', 'warnings', 'questions', 'title', 'howToPlay'],
  properties: {
    title: str('When you write a game piece: a short, catchy name for the game (2 to 4 words). Otherwise "".'),
    howToPlay: str('When you write a game piece: the controls and the goal in one short line, e.g. "← → to skate, space to jump. Dodge the meteors!". Otherwise "".'),
    pieces: {
      type: 'array',
      description: 'One entry per piece you were asked to write, plus any piece already written that you rewrite.',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['id', 'code'],
        properties: {
          id: str('The piece id, e.g. "p1" (or "e2" to rewrite a piece already written).'),
          code: str('JavaScript: the body of the piece method only (no signature, no braces around it).'),
        },
      },
    },
    sprites: {
      type: 'array',
      description: 'New characters your pieces need that the project does not have (usually empty).',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['name', 'description', 'x', 'y', 'size', 'direction', 'facing', 'visible', 'code'],
        properties: {
          name: str(),
          description: str('What it is and what it does.'),
          x: num(),
          y: num(),
          size: num('Percent, usually 100.'),
          direction: num('Angle in degrees, counter-clockwise (0 = facing right).'),
          facing: facingSchema,
          visible: { type: 'boolean' },
          code: str('JavaScript: its whole class, `class <Name> extends Sprite { ... }`.'),
        },
      },
    },
    assets: {
      type: 'array',
      description: 'Art and sounds your code uses that do not exist yet, plus earlier compiled ones to keep (reuse = true).',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['target', 'kind', 'name', 'description', 'width', 'height', 'reuse'],
        properties: {
          target: str('Sprite name, or "Stage" for backdrops/stage sounds.'),
          kind: { type: 'string', enum: ['costume', 'backdrop', 'sound'] },
          name: str('Name used in code.'),
          description: str('Vivid, specific description of how it looks or sounds.'),
          width: num('Pixels for images, 0 for sounds.'),
          height: num('Pixels for images, 0 for sounds.'),
          reuse: { type: 'boolean', description: 'true to keep a previously compiled asset unchanged.' },
        },
      },
    },
    warnings: { type: 'array', items: str(), description: 'Words you could not turn into code, or problems the author should know about.' },
    questions: {
      type: 'array',
      description: 'Usually empty. At most one per piece, only when its words could mean quite different games and your guess matters.',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['piece', 'question'],
        properties: {
          piece: str('The piece id, e.g. "p1".'),
          question: str('What you picked, then a short open question a child can answer in a few words, whose answer reads well added after the words (never yes or no), e.g. "I made the stars fall slowly. How fast should they fall?"'),
        },
      },
    },
  },
} as const;

export interface SvgReply {
  svg: string;
}

export const SVG_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['svg'],
  properties: { svg: str('A complete <svg> document.') },
} as const;

export interface SvgSheetReply {
  costumes: Array<{ name: string; svg: string }>;
}

/** Several costumes of one sprite, drawn together in one request (the harness's "sheet" costumes). */
export const SVG_SHEET_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['costumes'],
  properties: {
    costumes: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['name', 'svg'],
        properties: { name: str('The costume name, exactly as asked.'), svg: str('A complete <svg> document.') },
      },
    },
  },
} as const;

/** The reply to a sound request: a library sound, or a sound of the model's own design (see src/audio/custom.ts). */
export { SOUND_SCHEMA } from '../audio/soundSchema';

/** The reply to a quick change: PIECES_SCHEMA, with code already written changed by edits. */
export const EDITS_SCHEMA = {
  ...PIECES_SCHEMA,
  required: ['edits', 'remove', ...PIECES_SCHEMA.required, 'map'],
  properties: {
    edits: {
      type: 'array',
      description: 'Changes to code already written, in the order to make them.',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['in', 'find', 'replace'],
        properties: {
          in: str('The piece id ("e2") or the character\'s name.'),
          find: str('Exact text from that code, long enough to appear only once in it.'),
          replace: str('Its new text.'),
        },
      },
    },
    remove: { type: 'array', items: str(), description: 'Characters to take out of the game entirely, by name (when the author asks to remove one): its class, art and sounds go. [] almost always.' },
    ...PIECES_SCHEMA.properties,
    map: MAP_SCHEMA,
  },
} as const;

/** A quick change that may add art: its "assets" come first, so their drawings start while the edits are written. */
export const EDITS_STREAM_SCHEMA = (() => {
  const { assets, edits, ...rest } = EDITS_SCHEMA.properties;
  return { ...EDITS_SCHEMA, required: ['assets', ...EDITS_SCHEMA.required.filter((k) => k !== 'assets')], properties: { assets, edits, ...rest } };
})();
