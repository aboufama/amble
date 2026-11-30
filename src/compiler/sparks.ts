/**
 * A creative seed for every new game: a number and three "sparks" (a material, a mood, a twist)
 * drawn at random, so two games from the same idea come out different. They steer only what the
 * author's idea and answers leave open: the author's own ideas always win.
 */

const MATERIALS = [
  'paper cut-outs', 'clockwork brass', 'stained glass', 'knitted wool', 'polished marble', 'bubbling slime', 'origami folds', 'neon tubes', 'old maps', 'candy glass',
  'moss and bark', 'chalk on slate', 'porcelain', 'rusty tin', 'cloud fluff', 'crystal shards', 'patchwork quilts', 'lava rock', 'soap bubbles', 'tree rings',
  'circuit boards', 'pressed flowers', 'beach glass', 'woven baskets', 'ink splats', 'jelly', 'mirror tiles', 'velvet', 'bamboo', 'snow globes',
];
const MOODS = [
  'a sleepy lullaby', 'a carnival at night', 'a stormy sea', 'a quiet library', 'a birthday party', 'a haunted greenhouse', 'a sunrise picnic', 'a busy kitchen', 'a secret garden', 'a space parade',
  'a rainy city', 'a desert mirage', 'a winter market', 'a jungle chorus', 'a museum after hours', 'a toy shop at midnight', 'a deep-sea glow', 'a pirate radio', 'an autumn fair', 'a robot disco',
];
const TWISTS = [
  'gravity flips for a moment', 'the floor slowly rises', 'the hunter becomes the hunted', 'everything shrinks over time', 'colors swap halfway', 'echoes copy your moves', 'the map rotates',
  'enemies change sides', 'time slows near danger', 'a shadow follows you', 'weather changes the rules', 'collectables run away', 'the music sets the speed', 'things grow when fed',
  'a friendly rival appears', 'doors lead somewhere new each time', 'the screen wraps around', 'a giant wakes up', 'your trail becomes a wall', 'night falls and lights matter',
];

export interface CreativeSeed {
  seed: number;
  sparks: [string, string, string];
}

export function creativeSeed(rand: () => number = Math.random): CreativeSeed {
  const pick = <T>(list: readonly T[]) => list[Math.floor(rand() * list.length)];
  return { seed: Math.floor(rand() * 90000) + 10000, sparks: [pick(MATERIALS), pick(MOODS), pick(TWISTS)] };
}

/** For the code writer of a new game. */
export function sparksGuide(c: CreativeSeed): string {
  return `## Creative seed ${c.seed}
Three sparks drawn at random for this game: ${c.sparks[0]} (a material or texture), ${c.sparks[1]} (a mood), ${c.sparks[2]} (a twist). Where the author's idea and answers leave room, let them push you to choices nobody would guess: how things look and are made (say so in the cast's descriptions and the backdrops, so the art shows it), the music, a mechanic. Use the ones that make this game more fun and leave the rest; never change what the author said.`;
}
