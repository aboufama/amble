import type { WorldMode } from './types';
import { dialOf, type Dial, type Freedom } from '../blocks/spec';
import { block, newProject, workspace } from './defaults';
import type { Project } from './types';

/** The name new projects start with (the compiler's name for the game replaces it). */
export const UNTITLED = 'Untitled game';

/**
 * A game as an idea: a sentence or two on the stage, the dial (how much of the game Amble makes
 * from it: a stop 0 to 4, or its level's name), and maybe a look. No sprites and no scripts: the
 * compiler makes the cast and the game (see the game piece in src/compiler/codegen.ts). Sprites
 * the author adds later join the cast.
 */
/**
 * 2D or 3D, guessed from the idea's words until the author picks: 3D for ideas about exploring a
 * space, racing, first person, or worlds that are naturally 3D; 2D otherwise.
 */
export function guessMode(words: string): WorldMode {
  const w = words.toLowerCase();
  if (/\b2d\b|\bpixel|platformer|side[- ]?scroll|top[- ]?down|arcade|flappy|puzzle|card game/.test(w)) return '2d';
  if (/\b3d\b|three[- ]?d|first[- ]?person|\bfps\b|third[- ]?person|open world|explore|exploring|kart|racing|race car|minecraft|voxel|maze runner|flight sim|fly a plane|planet to explore|island to explore/.test(w)) return '3d';
  return '2d';
}

/**
 * Does a change ask for the other kind of world? Only when it says so in so many words ("make it 3D",
 * "turn this into a 2D game", "first person"): the game is then made again, so the author is asked first.
 */
export function worldAsked(words: string, mode: WorldMode): WorldMode | null {
  const w = words.toLowerCase();
  const three = /(^|[^a-z0-9])(3[- ]?d|three[- ]?d(imensional)?|first[- ]?person|third[- ]?person)([^a-z0-9]|$)/.test(w);
  const two = /(^|[^a-z0-9])(2[- ]?d|two[- ]?d(imensional)?|side[- ]?scroll(er|ing)?)([^a-z0-9]|$)/.test(w);
  if (mode !== '3d' && three && !two) return '3d';
  if (mode === '3d' && two && !three) return '2d';
  return null;
}

export function ideaProject(idea: string, dial: Dial | Freedom = 'go wild', style = '', mode: WorldMode = '2d'): Project {
  const p = newProject();
  if (mode === '3d') {
    p.mode = '3d';
    p.engine3d = 1;
  }
  p.title = UNTITLED;
  p.sprites = [];
  p.variables = [];
  p.dial = typeof dial === 'number' ? dial : dialOf(dial);
  const blocks = [block('br_game', { WHAT: idea.trim() })];
  if (style.trim()) blocks.push(block('br_style', { STYLE: style.trim() }));
  p.stage.blocks = workspace(...blocks);
  return p;
}
