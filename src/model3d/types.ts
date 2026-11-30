/**
 * Amble's 3D models: a compact recipe the model writes (one line per colour, joint, part or motion;
 * see design/3d-spec.md), parsed into this shape. The engine builds meshes from it, and the editor
 * draws a flat sketch of it (for the map, the cast and the machine). Coordinates are model space:
 * feet at y = 0, facing +z, about 1 unit tall; the engine scales a model to its character's height.
 */

export type Finish = 'matte' | 'shiny' | 'glow';

export type Vec3 = [number, number, number];

export interface ModelColor {
  id: string;
  hex: string;
  finish: Finish;
}

export interface ModelJoint {
  name: string;
  /** Pivot, in model coordinates. */
  at: Vec3;
  parent?: string;
  /** Also a copy at -x (its parts mirrored with it), named `<name>~`. */
  mirror: boolean;
}

export type Shape = 'ball' | 'box' | 'cyl' | 'cone' | 'cap' | 'lathe' | 'tube' | 'fin';

export interface ModelPart {
  name: string;
  shape: Shape;
  /** Centre (ball, box, cyl, cone, cap), base (lathe), start (tube) or origin (fin), in model coordinates. */
  at: Vec3;
  /** Width, height, depth (ball, box, cyl, cone, cap). */
  size?: Vec3;
  color: string;
  joint?: string;
  mirror: boolean;
  /** Degrees about x, y, z. */
  rot?: Vec3;
  /** Box corner rounding, 0 to 0.5 of the smallest side. */
  round?: number;
  /** lathe: (radius, height) points from the bottom up, turned about the y axis. */
  profile?: Array<[number, number]>;
  /** tube: steps (dx, dy, dz) from `at`, and its radius at the start and the end. */
  path?: Vec3[];
  radius?: [number, number];
  /** fin: a flat outline (u, v) in the x/y plane, extruded `thick` along z. */
  outline?: Array<[number, number]>;
  thick?: number;
}

export type Channel = 'rx' | 'ry' | 'rz' | 'x' | 'y' | 'z' | 's';

export interface ModelMotion {
  joint: string;
  channel: Channel;
  /** Degrees for rotations, units for moves, a fraction for scale (s). */
  amp: number;
  /** The mirrored copy of the joint moves the opposite way (legs, arms). */
  alt: boolean;
  /** Times faster than the clip's beat (1 = one swing per beat). */
  freq: number;
}

export interface ModelClip {
  /** idle, walk, run, jump, attack, hurt, flap... the game plays them by name. */
  name: string;
  motions: ModelMotion[];
}

export interface ModelRecipe {
  colors: ModelColor[];
  joints: ModelJoint[];
  parts: ModelPart[];
  clips: ModelClip[];
}

/** Limits the parser keeps every recipe within (so no model is huge or slow). */
export const MODEL_LIMITS = {
  lines: 48,
  colors: 8,
  parts: 36,
  coordinate: 4,
  profilePoints: 12,
  pathSteps: 8,
  outlinePoints: 12,
} as const;
