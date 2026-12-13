import { UI_LAYOUT, UI_WRITING } from './gameUI';
import { styleDirection } from '../project/styles';
import { projectStyle } from '../project/controls';
import { serializeBlocks } from './serialize';
import { FOR_CHILDREN } from './kids';
import { projectVariables, type PieceRequest, type TargetPlan } from './codegen';
import type { Freedom } from '../blocks/spec';
import type { CompiledGame, CompiledPiece, CostumeAsset, Project, SoundAsset, SpriteTarget, Target, WorldMode } from '../project/types';
import { COMMON_API } from './phaserPrompt';
import { API_3D, OUTPUT_RULES_3D, DIRECTOR_3D } from './legacyPrompt';
export { svgPrompt, imagePrompt, soundPrompt, type ArtReference } from './assetPrompt';

// -----------------------------------------------------------------------------
// System prompt: writing the pieces (the parts of blocks written in the author's own words)
// -----------------------------------------------------------------------------

const INTRO = `You are the compiler inside Amble, a block-based game maker for kids. Amble compiles most blocks itself. Some blocks hold the author's own words: do [...], do [...] for (1) seconds, rule: [...], always: [...], never: [...], physics: [...], camera: [...], particles: [...], art style: [...], a condition or a value written in words, and the text of win the game / game over. You turn each of those into a small piece of JavaScript: the body of one method on the sprite's class, which Amble calls from the compiled scripts.

# Reading the program
- The project has a Stage and sprites (characters). Each has scripts: a trigger ("when ⚑ clicked", "when [space ▾] key pressed", "when I touch (Star)"...) and the blocks under it, run in order. Indented blocks are inside a loop or an if.
- Notation: [words] are the author's own words; "text" is exact text typed into a slot; (10) is a number; [name ▾] is a menu choice (an exact name); (Fox) is a character; <...> is a condition.
- Standalone lines hold for the whole game: the brief (game, made for, art style, you win when, you lose when), rules and checks.
- The pieces to write are marked like ⟨p3⟩ after their block; pieces already written are marked like ⟨e2⟩ and their code is shown. Amble compiles every other block itself: read them to know what already happens (movement, gravity, scores...) and don't do it twice.
- Read the words like a thoughtful game designer: pick concrete numbers that feel good, stay faithful to what the author wrote, and fit the brief (who it's made for, the art style). When something is ambiguous, choose the most fun reading. If the words could mean quite different games and your guess matters, also ask about it in "questions": one per piece at most, saying what you picked, in a few words a child understands. The author's answer is added after their words, so ask an open question whose answer reads well there, never a yes-or-no one ("How fast should the stars fall?", not "Should they fall faster?"). Most pieces need no question.
- ${FOR_CHILDREN}

# Pieces
Reply with the BODY of each piece's method only (no signature, no braces around it):
- action: body of \`*piece()\`. Runs where its block is; the script goes on when it returns. Use yield* this.wait(s), yield* this.tween(...), yield* this.glideTo(...) for anything that takes time. When "repeats" is yes, it runs again every frame: do one frame's worth of work (e.g. move by speed * this.game.dt) and return; never loop or wait long.
- timed: body of \`*piece(seconds)\`. Like an action, but it takes \`seconds\` of game time (the author picks the number; it can change without compiling again).
- condition: body of \`piece()\` that returns true or false. It's checked often (every frame): keep it quick, with no side effects.
- value: body of \`piece()\` that returns a number or text.
- message: body of \`piece()\` that returns the text for the end-of-game banner ("" for none).
- behavior: body of \`*piece()\`, started for the sprite and for each copy of it when the game starts. It runs in the background all game, usually \`for (;;) { ...; yield; }\`.
- rule: body of \`*piece()\`, started once when the game starts. Make the rule true for the whole game: set things up, then watch in a \`for (;;) { ...; yield; }\` loop if needed.
- game: body of \`*piece()\` on the stage, started once when the game starts. It is the whole game, made from the author's game: line (see "Directing a game").
- art style: a rule for the look of the whole game, in that style: set it up when the game starts with Phaser (see below): the background behind the sprites (gradients, layered hills or skylines, decorations, moving particles like stars, snow or fireflies) and a mood for the whole picture (camera effects like a soft glow or vignette). Keep the author's own costumes and backdrops as they are; new art is made in this style anyway.
Pieces of one sprite share its fields (this.something). Reuse the names in the code already written for that sprite. Give any field you add a starting value before using it (e.g. \`this.speed ??= 200\`).
Only the engine API below: no imports, DOM, network, timers or async.

# Words reach the whole game
A piece is a method of the sprite (or the stage) whose block holds it, but words can be about anything in the game: do what they mean wherever it applies. this.game.find("Name"), findAll("Name") and sprites give you any character (its position, looks, physics, fields and methods), this.game.stage the stage, and this.game.world, camera, physics, input and vars the rest. A rule about how the player moves changes the player, even when the rule sits on another sprite. When words disagree with blocks elsewhere, the words are the author's latest wish: make them win while the game runs (e.g. \`const p = this.game.find("Amble"); p.walkWith("WASD", 250);\`).
The pieces already written can change too. When what you write (or a new brief) means one of them must work differently, rewrite it: put it in "pieces" with its id (e.g. "e2") and its whole new body. Leave out the ones that stay the same (don't copy them back).`;

const OUTPUT_RULES = `# Characters, art and sound
- Use costume, backdrop and sound names exactly as listed. Only use names that exist or that you add to assets.
- If a piece needs a character that doesn't exist (enemies, coins, bullets...), add it to "sprites" with its whole class (\`class <Name> extends Sprite { ... }\`, same API, hooks like start() and update(dt)) and give it a costume in "assets" with the new sprite's name as the target.
- Kinds of one character (a faster hen, a giant hen, the boss hen) build on its class: \`class Sprinter extends Hen { start() { super.start(); this.speed = 300; } }\` runs Hen's code with only what you change. Every sprite's class is in scope in every class (extend it, or use its static fields), so never copy a class's code into another or borrow it with .call. A sprite that extends another needs the costume names its base's code uses (give it its own drawings under those names).
- assets: art and sounds your code uses that don't exist yet. They are made from your description, in the game's art style.
  - costume: an image; width/height in pixels (16..400). backdrop: 480 x 360. sound: width = height = 0.
  - Describe colors, shapes, style and pose specifically (e.g. "a round red apple with a green leaf, side view").
  - Sounds are matched from a library of thousands of effects, jingles and music loops, or synthesized to order when nothing fits. An effect: say what makes the sound, how it feels and how long ("a short springy cartoon jump, rising", "a heavy stone door slamming, with an echo"). Music for \`this.game.music(name)\`: start the description with "music:" and give a style, mood and speed ("music: funky disco, upbeat and fast"). Styles: chiptune, disco, synthwave, funk, rock, lullaby, spooky, adventure, jazz, latin, space, boss battle, circus, underwater, western, techno, island, lo-fi, medieval, desert, ninja, march, puzzle, sneaky, happy, winter, pirate, racing, sad, party. A short tune for a win, a loss or a level-up: start with "jingle:".
  - Earlier compiled assets are kept; list one again only to replace it.`;

/**
 * Directing: the game piece. The author gave a sentence or two (and maybe a cast, a look and some
 * rules) and the compiler makes the whole game. The structure they gave is kept; what it leaves
 * open is the compiler's to invent, as far as the dial says (see FREEDOM below).
 */
const director = (ui: boolean) => `# Directing a game (the "game" piece)
The author gave you the idea and trusts you to make the game. Their game: line, the rest of the brief (art style, made for, rules, you win when...) and their sprites are the script you were handed; everything they left open is yours to decide. Make a complete, polished game that someone plays for a few minutes and then shows a friend.

## What you write
- The game piece runs once at the start, on the stage: set up the state (this.game.vars), build the world, start the systems (spawners, waves, timers, the HUD, music) and run the game's arc. Keep it readable: small helpers and a few \`this.run(function* () { ... })\` loops rather than one giant loop.
- The characters go in "sprites": each with its whole class, and its art in "assets". A character's own behavior lives in its class (start(), onSpawn(), update(dt)), not in the game piece. Templates that get cloned start hidden (\`start() { this.hide(); }\`) and their clones do the work.
- The author's own sprites are the cast: use them by name for what they plainly are (the player, the enemy, the thing to collect), with their costumes and sounds, and steer them from the game piece or with \`this.game.find("Name")\`. If one of them has scripts, those already run: build around them and never do the same thing twice. If the author made no sprites, the whole cast is yours.
- When you write the game piece, "sprites" is the complete list of characters you add: earlier ones you leave out are removed.
- Art: ask in "assets" for every costume, backdrop and sound you use, each described vividly and all in one style. Characters that move get two or three costumes (step, flap, blink) and animate. 6 to 14 images is a good amount; one of them a backdrop if the game doesn't draw its own.
- Sound: a sound for every moment that matters (jump, hit, collect, power-up, win, lose), and looping music in a style that fits the game's world for \`this.game.music(name)\`. Keep effects quieter than they are frequent: something that fires many times a second gets a low volume.
- Rules the author wrote as separate rule: or always: blocks are other pieces (yours to write too, or already written): the game piece provides what they don't. Don't ask questions about the game piece: decide, and make it good.

## What makes it a real game (all of these)
${ui ? `- It plays well in the first second: snappy controls, clear goal and large key caps a seven-year-old can read at a glance. Keyboard and mouse both where it makes sense; a click or tap should always do something.` : `- It plays well in the first second: snappy controls, and how to play shown on screen from the start until the player has used the controls (and five seconds at least): each key drawn as a key cap with the one word it does beside it ("← → move   space jump"), big enough that a seven-year-old takes it in without reading a sentence, and the goal in a few words under it ("Score 3 goals"). Keyboard and mouse both where it makes sense; a click or tap should always do something.`}
- A goal you understand at a glance, progress you can see (score, a bar, a counter), and stakes (lives, a timer, something coming for you).
- An arc. Gentle for the first 10 seconds, then something new every 15 to 20 seconds: a new enemy, a faster wave, a change of rules, a change of scene. It builds to a finale: a boss, a last rush, a big finish. A full play lasts two to three minutes, and losing early is easy to retry.
- Procedural, and different every play: build levels, platforms, terrain, mazes, waves, spawn spots, patterns and decorations at play time from game.random / pick / chance / shuffle / noise, never from fixed lists of positions, so no two plays are the same (keep it fair: the first seconds are gentle and the goal is always reachable). Vary what appears too: enemies with a few behaviors picked at random, pickups that differ, small surprises that are never twice the same.
- Effects come from the game's own art, never from outside it: particles, flashes, trails and bursts use the colors of what makes them (sprite.palette: the main colors of its drawing, e.g. effects.burst({ x, y, color: this.palette[0] }), and sprite.shatter() breaks its picture into pieces), and the backdrop's colors for the world's own effects. No stock yellow sparks on a blue jelly.
- Give each important contact one readable effect, timed with its sound. Collected or destroyed sprites already pop in their own colours. Reserve glow for luminous things. Match key badges, menus and HUD typography to the artwork. Show only the actual bindings used by the movement code.
- Animate related poses on one canvas size with the same palette, pivot and foot baseline. Use this.animate for loops, dt for movement, and elapsed time for emission rates. Bind controls once.
- Everything that touches something shows it. Every meeting between two things has an effect of its own, however small, and a sound: sparks and a jolt where two cars touch, a coin that pops, spins and flies to its counter, dust under a landing, a splash, a knock-back on a hit. None is silent or unseen.
- The big effects are a showpiece, as immersive and impressive as you can make them: fire, smoke and explosions in layers (a bright core, embers, rolling smoke, debris that falls, a ring that spreads, a flash of light), with "ADD" blending and a shake that fits. Never a few plain dots.
- Big and bold: the stage is only 480 x 360, so nothing is tiny. The player is 50 to 90 pixels tall, enemies and pickups 30 to 80, and the scenery reaches every corner of the screen.
- A living world in the art style: layers that move at different speeds, drifting particles (dust, stars, snow, leaves), and a slow change as the game goes on (dusk falls, a storm rolls in, the music picks up).
${ui ? UI_LAYOUT : `- Few words on screen. A card or banner says one thing: a heading of two or three words and, only where it is needed, one line (how to play, how to play again). No subtitles, taglines, tips, flavour text or explanations: never a line the game works without. Call-outs are part of the fun (a wave's name, a combo, the boss's title) and are a word or two, gone in a second. The HUD lives along the top and bottom edges, on a dark band so it reads on any backdrop, never over the middle where the play is; keep every HUD element inside x -225..225 and y -165..165 so nothing is cut off.`}
- Choices are buttons on the screen. A start or retry, a shop, a build bar, upgrades, picking a level or a power: each choice is a \`ui.button\` (or a sprite with onClick) the player clicks or taps, big enough for a finger, showing what it does and what it costs, greyed out (enabled: false) while it can't be picked and ringed (selected: true) when it's the one picked. A key can be a shortcut shown on the button, never the only way: a menu that needs a hotkey nobody told you is a menu nobody finds. Keys and the mouse still steer and act in the play itself.
- Shots fly. Whatever shoots (a tower, a turret, a ship, a hero, a boss) fires a projectile you see travel, with \`this.shoot\`: its own small costume, a flash and a sound where it leaves, a burst where it lands, and it can miss. No instant hits and no line drawn straight to the target, even for a laser or a zap: that is a fast glowing bolt. A beam that has to be a beam grows out from its source over a few frames and does its damage as it touches.
- A boss plays differently, not just tougher: its own move or pattern to learn, a tell before it strikes, and a weakness the player can use.
- The backdrop is the scene: don't paint big shapes over it. Draw only what it can't show (a lane, a target zone), outlined or semi-transparent.
- An ending: winning and losing each get their moment (a burst, a beat of slow motion, a banner) before \`this.game.win(text)\` or \`this.game.over(text)\`, with a line that fits the game.
- A first play can be won. The players are children, some of them seven and playing a game like this for the first time: start well on the easy side (plenty of lives, slow first enemies, wide gaps, a big target), and get harder only as the player does well. A rival the computer plays (the other team, a racer, an opponent) starts slower, less accurate and less sure than the player and makes mistakes the player can use, so the player scores first more often than not; it sharpens as the player pulls ahead, and eases off when they fall behind. A game they win and then ask to be made harder beats one they can't win.
- It is fair and it works: the player can always avoid what hurts them, nothing appears on top of them, everything needed can be reached, and no state can get stuck. Walk through a whole play in your head, start to finish, before you answer.

## Keep it fast
School laptops and phones play this, so: at most about 120 sprites and 300 particles alive (remove what leaves the screen; there can only be 300 copies at once); draw scenery once and move it (a tileSprite's tilePosition, tweens, a few objects) instead of clearing and redrawing a Graphics every frame; at most one camera post effect, and no blur.`;

/**
 * The dial: how much the compiler invents and, a little, how big the game is. One section for each
 * stop past "My blocks" (which makes no game piece). Each says what to invent and then the size in
 * the same terms (cast, acts, length of a play, pictures, sounds), so the stops are plainly different.
 */
const FREEDOM: Record<Exclude<Freedom, 'just what I say'>, string> = {
  small: `## How much to invent: small
Make a small, simple game: the one thing the author's idea is about, done well, and nothing more. Invent only what that needs to work: no extra mechanics, characters, power-ups, twists or story. It still feels good to play (snappy controls, a goal you see at a glance, a score or a counter, a little juice, a win and a lose), but it is one scene with one idea, and it gets a little faster or busier as it goes instead of changing.
Size (where the notes above ask for more, this wins): a cast of 2 to 4 characters; one scene, no acts and no boss; a full play lasts about a minute; 3 to 6 images, one costume each (two for the player); 3 to 5 sounds, one of them a short looping tune.`,
  'fill in the gaps': `## How much to invent: fill in the gaps
Stay close to what the author wrote. Build the game they describe, complete and polished as above, and invent only what it needs to work and feel good. No mechanics, characters or twists they didn't ask for: the arc comes from their own idea getting harder and richer, not from new ideas of yours.
Size: a cast of 4 to 7 characters; one world, whose arc builds in three or four steps to a finale; a full play lasts two to three minutes; 6 to 14 images; 6 to 8 sounds (one for every moment that matters) and one looping tune.`,
  'go wild': `## How much to invent: go wild
The author wants to be amazed, and to laugh. Keep their idea at the heart of the game, then take it somewhere they didn't see coming. Think like a designer showing off: a second act where the rules flip (gravity turns over, the hunter becomes the hunted, the floor starts to move), something that grows, multiplies or transforms as you play, weather and a world that changes scene, an absurd boss with a name and a title, power-ups with personality that change how the game plays for a few seconds, a secret for the curious, a running joke in the on-screen text, and an ending that is a spectacle. Choose three bold ideas and commit to them completely rather than ten half-made ones; each new act should look different at a glance (new colors, new scenery, new music cue). Be playful and specific, never random for its own sake: every surprise makes the game more fun to play, and the author's idea is still what the game is about.
Size: a cast of 6 to 9 characters; two or three acts and a boss; a full play lasts about three minutes; 10 to 16 images; 8 to 10 sounds and one or two looping tunes (the second for the boss or the last act).`,
  grand: `## How much to invent: grand
The author turned the dial all the way up: make the grandest game this idea can be, one they will remember. Everything that makes a wild game belongs here too: their idea stays at the heart, and you take it somewhere they didn't see coming (rules that flip, things that grow or transform, power-ups with personality, a secret for the curious, a running joke in the on-screen text). On top of that this game is big, and it has all of these:
- An opening: a title card with the game's name, then a few seconds that set the scene (who the hero is and what they want) before play starts. A key or a click skips it.
- Three to five acts or levels. Each is a different place that looks different at a glance (its own scenery, colors and music cue), brings its own enemies or obstacles, and adds one new idea to how the game plays. Name each one on screen as it starts ("Act 2: The Frozen Disco"), with a short breather between them (a banner, the score so far).
- A boss at the end with a name, a title, a health bar and three phases that each fight differently. A smaller boss or a set piece on the way, if it fits.
- An ending: after the finale, a closing scene that looks back on the play (what was collected, the score, a last joke) before \`this.game.win(text)\`.
- More life in the world: a bigger cast, helpers as well as enemies, and things in the background that react to the play.
A game this long has to be kind: losing costs a life or sends the player back to the start of the act they reached, never to the start of the game, and the first act is still gentle.
Size (where the notes above ask for less, this wins): a cast of 8 to 12 characters; 3 to 5 acts, with an opening and an ending; a full play lasts four to six minutes; 14 to 24 images (scenery for every act, drawn or as backdrops); 10 to 14 sounds and three or four looping tunes (the acts', the boss's, the ending's).
It is a lot of game, so write it compactly: describe the acts and waves as data (lists of what appears when) run by a few shared helpers instead of repeating code for each act, build an act when it starts and remove the one before, and stay within "Keep it fast".`,
};

/** The size the dial asks for (its "Size:" line), to repeat where the model reads it last. */
export function freedomSize(freedom: Freedom): string {
  if (freedom === 'just what I say') return '';
  return FREEDOM[freedom].split('\n').find((l) => l.startsWith('Size'))?.trim() ?? '';
}

/** The compile request's system prompt. Every game is 2D now; `mode` is left over from 3D projects. */
export function piecesSystemPrompt(mode?: WorldMode, opts: { freedom?: Freedom; ui?: boolean } = {}): string {
  const parts = mode === '3d' ? [INTRO, API_3D, OUTPUT_RULES_3D] : [INTRO, COMMON_API, OUTPUT_RULES];
  if (opts.ui) parts.push(UI_WRITING);
  if (opts.freedom && opts.freedom !== 'just what I say') parts.push(director(!!opts.ui), ...(mode === '3d' ? [DIRECTOR_3D] : []), FREEDOM[opts.freedom]);
  return parts.join('\n\n');
}

// -----------------------------------------------------------------------------
// Class names
// -----------------------------------------------------------------------------

const RESERVED = new Set(['Sprite', 'Stage', 'Phaser', 'Math', 'Object', 'Array', 'String', 'Number', 'Game', 'Date', 'JSON', 'Map', 'Set']);

function pascal(name: string): string {
  const words = name.normalize('NFKD').replace(/[^\w\s]/g, ' ').split(/[\s_]+/).filter(Boolean);
  let id = words.map((w) => w[0].toUpperCase() + w.slice(1)).join('');
  if (!id) id = 'Target';
  if (/^\d/.test(id)) id = `S${id}`;
  return id;
}

/** Stable, unique class names for every target (the stage gets "...Script"). */
export function classNames(project: Project): Map<string, string> {
  const used = new Set<string>();
  const names = new Map<string, string>();
  const claim = (id: string, base: string) => {
    let name = RESERVED.has(base) ? `${base}Script` : base;
    let n = 2;
    while (used.has(name)) name = `${base}${n++}`;
    used.add(name);
    names.set(id, name);
  };
  claim(project.stage.id, `${pascal(project.stage.name)}Script`);
  for (const s of project.sprites) claim(s.id, pascal(s.name));
  for (const s of project.compiled?.sprites ?? []) if (!project.sprites.some((u) => u.name === s.name)) claim(s.id, pascal(s.name));
  return names;
}

export function classNameFor(name: string, taken: Set<string>): string {
  const base = pascal(name);
  let n = RESERVED.has(base) ? `${base}Script` : base;
  let i = 2;
  while (taken.has(n)) n = `${base}${i++}`;
  return n;
}

// -----------------------------------------------------------------------------
// The compile request: the project, and the pieces to write
// -----------------------------------------------------------------------------

function describeCostume(c: CostumeAsset): string {
  const size = c as { width?: number; height?: number; resolution?: number };
  const w = Math.round((size.width ?? 0) / (size.resolution || 1));
  const h = Math.round((size.height ?? 0) / (size.resolution || 1));
  return `"${c.name}" (${w}x${h} px)`;
}

function describeSound(s: SoundAsset): string {
  return `"${s.name}" (${s.duration.toFixed(1)} s)`;
}

export interface PieceTask {
  /** Short id used in the request and the reply ("p1"). */
  id: string;
  request: PieceRequest;
}

export interface PiecesPromptInput {
  project: Project;
  plans: TargetPlan[];
  /** Pieces to write. */
  tasks: PieceTask[];
  /** Pieces already written that the reply may rewrite ("e1"...). */
  revisable?: PieceTask[];
  /** Pieces that are already written, by key (their code is shown). */
  written: ReadonlyMap<string, CompiledPiece>;
  /** "Fix": problems from the last run. */
  problems?: string[];
  /** The brief the written pieces were made for, when it changed since. */
  briefBefore?: string;
  /** Code already written changes by edits (see EDITS_GUIDE), not by being written out again. */
  editing?: boolean;
}

/** How a reply changes code already written, in an edit (a quick change to a game): small edits, not whole pieces. */
export const EDITS_GUIDE = `## Answer with edits
This is a quick change to a game that works: change as little as does what was asked, and nothing else. To change code that is already written (the pieces e1, e2... and the characters' classes), don't write it out again: put each change in "edits", as { "in": the piece's id or the character's name, "find": the exact text to replace, copied character for character from the code above and long enough to appear only once there, "replace": its new text }. A change of numbers (faster, more, bigger, longer) is usually one edit of a number. To take a character out of the game (the author asks to remove it, or the change replaces it), put its name in "remove" and edit away the code that spawns or uses it: it disappears from the game and from the author's map. "pieces" holds only the pieces you were asked to write (a rule whose wish your edits carry out elsewhere can be just a comment saying where); "sprites" holds only new characters.`;

function describeTarget(t: Target, plan: TargetPlan, input: PiecesPromptInput, ids: ReadonlyMap<string, string>, marks: ReadonlyMap<string, string>): string {
  const lines: string[] = [];
  lines.push(t.kind === 'stage' ? `## Stage (class ${plan.className})` : `## Sprite "${t.name}" (class ${plan.className})`);
  if (t.description.trim()) lines.push(`About it: ${t.description.trim()}`);
  if (t.kind === 'sprite') {
    const s = t as SpriteTarget;
    if (s.variables?.length) lines.push(`Variables for this sprite only: ${s.variables.map((v) => `"${v}"`).join(', ')}`);
    const pos = `x=${s.x}, y=${s.y}, direction ${s.direction}°${s.facing ? ", facing " + s.facing : ""}, rotation style "${s.rotationStyle}"`;
    lines.push(`Starts at ${pos}, size ${s.size}%, ${s.visible ? 'visible' : 'hidden'}`);
  }
  const label = t.kind === 'stage' ? 'Backdrops' : 'Costumes';
  const current = t.costumes[t.currentCostume]?.name;
  lines.push(`${label}: ${t.costumes.length ? t.costumes.map((c) => describeCostume(c)).join(', ') : '(none)'}${current ? `; current: "${current}"` : ''}`);
  lines.push(`Sounds: ${t.sounds.length ? t.sounds.map(describeSound).join(', ') : '(none)'}`);
  const { text } = serializeBlocks(t.blocks, {
    mark: (b) => {
      const key = b.id ? plan.markers.get(b.id) : undefined;
      const id = key ? marks.get(key) : undefined;
      return id ? `⟨${id}⟩` : undefined;
    },
  });
  lines.push(text ? `Program:\n${text.split('\n').map((l) => '  ' + l).join('\n')}` : 'Program: (none)');
  const written = plan.pieces.filter((p) => !ids.has(p.key) && input.written.has(p.key));
  if (written.length) {
    lines.push('Pieces already written for this target\'s words (keep using their names):');
    for (const p of written) lines.push(`### ${marks.get(p.key) ?? 'written'}: ${p.block}\n\`\`\`js\n${input.written.get(p.key)!.code}\n\`\`\``);
  }
  return lines.join('\n');
}

function describeCompiled(compiled: CompiledGame | null, editing = false): string {
  if (!compiled || (!compiled.assets.length && !compiled.sprites.length)) return '';
  const lines: string[] = [];
  if (compiled.sprites.length) {
    lines.push(`## Characters added by earlier compiles (they exist; use them by name). To change one, ${editing ? 'edit it (with its name in "in")' : 'list it in "sprites" again with its whole new class'}.`);
    for (const s of compiled.sprites) {
      lines.push(`- "${s.name}": ${s.description}${s.facing ? " (facing " + s.facing + ", starts at " + s.direction + "°)" : ""}`);
      const source = compiled.code.find((c) => c.targetId === s.id)?.source;
      if (source) lines.push(`\`\`\`js\n${source}\n\`\`\``);
    }
  }
  if (compiled.assets.length) {
    lines.push('## Art and sounds made by earlier compiles (they exist)');
    for (const a of compiled.assets) {
      const kind = a.kind === 'sound' ? 'sound' : 'costume';
      lines.push(`- ${kind} "${a.name}" of "${a.targetName}": ${a.request}`);
    }
  }
  return lines.join('\n');
}

/** The compile request's text: the whole project for context, then the pieces to write. */
export function piecesUserPrompt(input: PiecesPromptInput): string {
  const { project, plans, tasks } = input;
  const revisable = input.revisable ?? [];
  const ids = new Map(tasks.map((t) => [t.request.key, t.id]));
  const marks = new Map([...tasks, ...revisable].map((t) => [t.request.key, t.id]));
  const parts: string[] = [];
  parts.push(`Game title: ${project.title || 'Untitled'} (keep this exact name in the game and the reply)`);
  parts.push(project.mode === '3d' ? 'World: 3D (meters, on a ground plane about 40 m across; the Amble 3D engine)' : 'World: 2D (480 x 360 stage)');
  if ((project.notes ?? '').trim()) parts.push(`The author's notes: ${project.notes.trim()}`);
  parts.push(styleDirection(projectStyle(project)));
  const brief = plans.flatMap((p) => p.brief);
  if (brief.length) parts.push(['Brief:', ...brief.map((b) => `- ${b}`)].join('\n'));
  const variables = projectVariables(project);
  if (variables.length) parts.push(`Variables for all sprites: ${variables.map((v) => `"${v}"`).join(', ')}`);
  const byId = new Map(plans.map((p) => [p.targetId, p]));
  for (const t of [project.stage, ...project.sprites]) {
    const plan = byId.get(t.id);
    if (plan) parts.push(describeTarget(t, plan, input, ids, marks));
  }
  const compiled = describeCompiled(project.compiled, input.editing);
  if (compiled) parts.push(compiled);
  if (input.problems?.length) parts.push(['## The last run had these problems (fix them in the pieces below)', ...input.problems.map((p) => `- ${p}`)].join('\n'));
  if (input.briefBefore !== undefined) {
    const before = input.briefBefore.trim() ? input.briefBefore.split('\n').map((l) => `- ${l}`) : ['- (none)'];
    parts.push(['## The brief changed', 'The pieces already written were made for this brief:', ...before, 'Rewrite the ones that should change to fit the brief above.'].join('\n'));
  }
  if (tasks.length) {
    parts.push(
      [
        '## Write these pieces',
        ...tasks.map(({ id, request: r }) => `- ${id}: ${r.kind}${r.kind === 'action' || r.kind === 'timed' ? `, repeats: ${r.inLoop ? 'yes' : 'no'}` : ''}${r.kind === 'game' ? ` (the whole game; imagination: ${r.freedom ?? 'fill in the gaps'})` : ''}, in "${r.targetName}" (${r.script}): ${r.block}`),
      ].join('\n'),
    );
  }
  if (revisable.length) {
    parts.push(
      [
        '## Pieces already written',
        `${revisable.map((t) => t.id).join(', ')} (their code is above). They work as they are: ${input.editing ? 'edit' : 'rewrite'} one only when ${tasks.length ? 'the pieces you write' : 'the new brief'} mean${tasks.length ? '' : 's'} it must change, ${input.editing ? 'with edits (its id in "in")' : 'with its id and its whole new body'}. Leave the rest out of your reply.`,
      ].join('\n'),
    );
  }
  return parts.join('\n\n');
}
