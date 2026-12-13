import type { Facing } from '../project/facing';
import type { Dial } from '../blocks/spec';
import type { RotationStyleName, WorldMode } from '../player/protocol';

export type { Dial, RotationStyleName, WorldMode };

/** A bitmap or SVG image (costume or backdrop). */
export interface ImageAsset {
  id: string;
  name: string;
  kind: 'image';
  dataUrl: string;
  mime: string;
  /** Natural size in pixels. */
  width: number;
  height: number;
  /** Image pixels per stage unit (2 for crisp bitmaps, 1 for SVG). */
  resolution: number;
  /** Rotation center in image pixels. */
  centerX: number;
  centerY: number;
  description?: string;
  /** A 3D game's model (its recipe, see design/3d-spec.md); the image is a flat sketch of it. */
  model?: string;
  /** How tall the model stands in the game, in meters (a prop's size; a character's comes from its sprite). */
  meters?: number;
}

/** A costume or backdrop. (Projects from when Amble also made 3D games had 3D models too; they open without them, see migrate.ts.) */
export type CostumeAsset = ImageAsset;

export interface SoundAsset {
  id: string;
  name: string;
  kind: 'sound';
  dataUrl: string;
  mime: string;
  /** Seconds. */
  duration: number;
  description?: string;
}

export type Asset = CostumeAsset | SoundAsset;

/** Blockly's JSON workspace serialization. */
export type BlocksState = Record<string, unknown>;

interface TargetBase {
  id: string;
  name: string;
  /** What this sprite is / what it's for, in the author's words. */
  description: string;
  costumes: CostumeAsset[];
  sounds: SoundAsset[];
  /** Index of the current costume/backdrop. */
  currentCostume: number;
  blocks: BlocksState | null;
}

export interface StageTarget extends TargetBase {
  kind: 'stage';
}

export interface SpriteTarget extends TargetBase {
  kind: 'sprite';
  /** Variables "for this sprite only" (Make a Variable). */
  variables?: string[];
  x: number;
  y: number;
  /** Depth in projects saved as 3D, which open as 2D (see migrate.ts); 0 otherwise. */
  z: number;
  size: number;
  /** Angle in degrees counter-clockwise (0 = right). */
  direction: number;
  facing?: Facing;
  visible: boolean;
  rotationStyle: RotationStyleName;
}

export type Target = StageTarget | SpriteTarget;

/** An asset the compiler (AI) made because the game needed it. */
export type CompiledAsset = (ImageAsset | SoundAsset) & {
  /** Owner: a user sprite/stage id, or a compiled sprite id. */
  targetId: string;
  /** Owner name at compile time. */
  targetName: string;
  /** What the compiler asked for (used to reuse the asset in later compiles). */
  request: string;
};

/** A sprite the compiler added (e.g. enemies or bullets nobody drew). */
export interface CompiledSprite {
  id: string;
  name: string;
  description: string;
  x: number;
  y: number;
  size: number;
  direction: number;
  facing?: Facing;
  visible: boolean;
  rotationStyle: RotationStyleName;
  /** 3D games: where it starts along z (x is across; meters), and how tall it is (meters). */
  z?: number;
  height?: number;
}

export interface CompiledCode {
  /** Target id (user sprite, stage, or compiled sprite). */
  targetId: string;
  targetName: string;
  className: string;
  /** Code as the AI wrote it (shown to the user). */
  source: string;
  /** Code after safety instrumentation (what actually runs). */
  runSource: string;
}

/** Code the compiler wrote for words in a block. It is kept, by content, until those words change. */
export interface CompiledPiece {
  /** Content hash of the words and where they are (see src/compiler/codegen.ts). */
  key: string;
  kind: string;
  target: string;
  /** The block, as text. */
  block: string;
  code: string;
}

/** A question the compiler asked about words it had to guess at. It shows on their block until they change. */
export interface CompiledQuestion {
  /** The sprite (or the stage) and the piece the words became. */
  targetId: string;
  pieceKey: string;
  text: string;
}

/** Something in the blocks that doesn't work as placed, found while compiling. It shows on the block. */
export interface CompiledIssue {
  targetId: string;
  blockId: string;
  text: string;
}

/** A character on the game's map: its part, what it does, and what happens when it meets the others (all in a few words). */
export interface MapNote {
  name: string;
  role: string;
  does: string[];
  meets: Array<{ who: string; then: string }>;
}

export interface CompiledGame {
  runtime?: 'canvas';
  createdAt: number;
  model: string;
  /** '2d' (games built for 3D are built again, see migrate.ts). */
  mode: WorldMode;
  /** Hash of everything the compiler saw; differs when blocks/assets change. */
  inputHash: string;
  summary: string;
  howToPlay: string;
  warnings: string[];
  code: CompiledCode[];
  sprites: CompiledSprite[];
  assets: CompiledAsset[];
  /** The compiled words, reused by later compiles (missing in games compiled before them). */
  pieces?: CompiledPiece[];
  /** The brief the words were last written to fit (a new one sends them to be looked at again). */
  brief?: string;
  /** The art style the compiled art was made in (a new one makes it again). */
  style?: string;
  /** Words written before that this compile rewrote to fit the change ("Sprite: block"). */
  revised?: string[];
  /** Questions about words the compiler had to guess at (missing in older games). */
  questions?: CompiledQuestion[];
  /** Blocks that don't work as placed (missing in older games). */
  issues?: CompiledIssue[];
  /** The name the compiler gave a game it made from the game: line (used while the project is untitled). */
  title?: string;
  /** Compiled art and sounds deleted since this build: the next build with an account makes them again. */
  remake?: CompiledRemake[];
  /** The game's map, a note per character (missing in older games: the map reads the code instead). */
  map?: MapNote[];
  /** A page game (3D): the whole game as one HTML document the model wrote (src/compiler/page.ts). Its characters' portraits are `assets`; it has no `code`. */
  page?: string;
  /** Three ideas for what to change next, a few words each. */
  next?: string[];
}

export interface CompiledRemake {
  targetId: string;
  kind: 'costume' | 'backdrop' | 'sound';
  name: string;
  /** What it was made from. */
  description: string;
  width: number;
  height: number;
}

export interface Project {
  format: 'amble';
  version: 1;
  id: string;
  title: string;
  /** Public source of a remix. Never a publication credential. */
  remixOf?: string;
  /** Overall description of the game in the author's words. */
  notes: string;
  /** 2D or 3D, chosen when the game is made. (Projects from the old Babylon 3D, without engine3d, open as 2D: see migrate.ts.) */
  mode: WorldMode;
  /** Set on 3D games made with the Three.js engine (old Babylon-era 3D projects don't have it). */
  engine3d?: 1;
  /** The author's written answers to the questions asked before the game was made (and the idea they were about): making it again uses them, without asking again. */
  asked?: { idea: string; answers: string };
  stage: StageTarget;
  sprites: SpriteTarget[];
  /**
   * Variables "for all sprites" (Make a Variable). Missing in projects saved before
   * variables were declared; their names then come from the blocks that use them.
   */
  variables?: string[];
  /**
   * The dial in the top bar: how much of the game Amble makes from the stage's `game:` line, from 0
   * (nothing: the blocks are the game) to 4 (a grand game). See FREEDOM_LEVELS in src/blocks/spec.ts.
   * Missing in projects from before the dial: their `imagination:` block says it, if they have one.
   */
  dial?: Dial;
  compiled: CompiledGame | null;
}
