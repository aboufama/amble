import type { Facing } from '../project/facing';
/**
 * Types shared by the editor and the sandboxed game player (iframe).
 * Everything here must be structured-clone friendly (it goes through postMessage).
 */

export type WorldMode = '2d' | '3d';

export type RotationStyleName = 'all around' | 'left-right' | "don't rotate";

/** A costume: a picture (2D), or a 3D model (3D games: characters' looks and the stage's props). */
export type RunCostume = RunImageCostume | RunModelCostume;

export interface RunImageCostume {
  name: string;
  /** A bitmap or SVG image. */
  kind: 'image';
  /** Data URL of the image. */
  url: string;
  isVector: boolean;
  /** Image pixels per stage unit (Scratch stores bitmaps at 2). */
  resolution: number;
  /** Rotation center in image pixels. */
  centerX: number;
  centerY: number;
  width: number;
  height: number;
}

/**
 * A 3D model (see design/3d-spec.md): a character's look, or (on the stage) a prop that the world
 * code places by name. `width` and `height` are its natural size in meters (a character's height
 * comes from its target's `height` first).
 */
export interface RunModelCostume {
  name: string;
  kind: 'model';
  /** The model recipe, as text. */
  model: string;
  width: number;
  height: number;
}

export interface RunSound {
  name: string;
  url: string;
}

export interface RunTarget {
  kind: 'stage' | 'sprite';
  name: string;
  /** Name of the class declared by `code`, or null when this target has no compiled code. */
  className: string | null;
  /** Compiled (and instrumented) JavaScript for this target. */
  code: string | null;
  /** Hidden motion trial only. A scripted surface offset to check against loaded art. */
  trialSupportOffset?: number;
  costumes: RunCostume[];
  sounds: RunSound[];
  /** 1-based, like Scratch. */
  costumeNumber: number;
  x: number;
  /** 2D: up the stage. Not used in 3D. */
  y: number;
  /** 3D: where it starts along z, in meters (x is across). 0 in 2D. */
  z: number;
  /** 3D: how tall the character is, in meters (missing: its model's own size). */
  height?: number;
  size: number;
  direction: number;
  facing?: Facing;
  visible: boolean;
  rotationStyle: RotationStyleName;
  layerOrder: number;
}

export interface RunPackage {
  runtime?: 'canvas';
  artStyle?: import('../project/styles').ArtStyle;
  mode: WorldMode;
  title: string;
  targets: RunTarget[];
  /** A page game (src/compiler/page.ts): the whole game as one HTML document. It runs as it is, with no targets. */
  page?: string;
}

export const STAGE_WIDTH = 480;
export const STAGE_HEIGHT = 360;

/** Messages the editor sends to the player. */
export type ToPlayer =
  | { type: 'load'; pkg: RunPackage; start: boolean; trialSeconds?: number }
  | { type: 'greenFlag' }
  | { type: 'stop' }
  | { type: 'key'; phase: 'down' | 'up'; key: string; code: string }
  | { type: 'releaseKeys' }
  /** The mouse button went up in the editor (it may not reach the player while it drags a sprite). */
  | { type: 'pointerUp' }
  /** The speaker button: the game's sound on or off (src/player/sound.ts). */
  | { type: 'sound'; on: boolean }
  /** A picture of the stage as it is now (for the hub's card), answered with `snapshot`. */
  | { type: 'snapshot'; id: number };

export interface PlayerError {
  message: string;
  target?: string;
  script?: string;
  /** 1-based line in the target's compiled code, when known. */
  line?: number;
  phase: 'load' | 'run';
}

/** Messages the player sends to the editor. */
export type FromPlayer =
  | { type: 'hello' }
  /** Escape was pressed in the game (the page never hears keys pressed in the frame). */
  | { type: 'escape' }
  | { type: 'input'; pointer: boolean }
  | { type: 'mouseLock'; locked?: boolean; denied?: boolean }
  | { type: 'loaded' }
  | { type: 'status'; state: 'idle' | 'running' | 'paused' | 'stopped' }
  | ({ type: 'error' } & PlayerError)
  | { type: 'log'; level: 'log' | 'warn' | 'error'; message: string }
  /** A sprite was dragged to a new place on the stopped stage (editor only, 2D). */
  | { type: 'spriteMoved'; name: string; x: number; y: number }
  /** The stage as a JPEG data URL, or null if it can't be drawn. */
  | { type: 'snapshot'; id: number; dataUrl: string | null }
  /** A page game's characters, each one's own 3D model drawn alone (PNG data URLs by name; none when the page names no models). */
  | { type: 'models'; pictures: Record<string, string> };

export const CHANNEL = 'amble-player';
