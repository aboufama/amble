/**
 * A 3D game is a page: one self-contained HTML document with Three.js, written whole by the model
 * (which is very good at exactly that), instead of code against an engine of Amble's own. The page
 * starts with what Amble needs to know about it, in the order it is written, so the editor can show
 * the game taking shape while the rest streams in:
 *
 *   <title>             the game's name
 *   #amble-game         JSON: how to play, the world, and each character (its part, what it does, who it meets)
 *   #amble-icons        optional SVG portraits from older builds
 *
 * and its script names the function that builds each character (window.ambleModels), so the map can
 * show the game's own 3D models once the page runs (the frame draws them: src/player/pageFrame.ts).
 *
 * Large pages use numbered patches. Short pages use exact find-and-replace edits.
 * The page runs in the player's sandboxed frame (src/player/pageFrame.ts adds Three.js and the
 * controls Amble needs: start, stop, a picture, errors).
 */
import { parse as parseJs } from 'acorn';
import { escapedBinding } from './pageScope';
import { resetWarning } from './resetCheck';
import { PAGE_UI } from './gameUI';
import { FOR_CHILDREN } from './kids';
import { sanitizeSvg } from '../project/images';
import type { MapNote } from '../project/types';

export interface PageCharacter {
  name: string;
  role: string;
  does: string[];
  meets: Array<{ who: string; then: string }>;
  /** Its portrait, as a whole SVG ("" when the page has none for it). */
  icon: string;
}

export interface PageInfo {
  title: string;
  howToPlay: string;
  world: { name: string; does: string[] };
  characters: PageCharacter[];
}

/** At most this many characters are read from a page. */
export const MAX_CHARACTERS = 10;
const ICON = 64;

// ---------- What the model is asked for ----------

const RULES = `- One HTML document, and nothing from the network: no images, fonts, sounds or scripts from anywhere. Three.js is already there: in a <script type="module">, \`import * as THREE from 'three';\` and anything you want from 'three/addons/...' (postprocessing, shaders, objects, geometries, math, utils, effects, lines, environments, misc, modifiers, curves, helpers, lights, csm). Use THREE.WebGLRenderer. Don't write an import map.
- It runs in a sandboxed frame: no localStorage, cookies, alert, prompt, links or new windows. Keep everything in memory.
- It fills its window (often 480 x 360, sometimes the whole screen): handle resize, and cap the pixel ratio at 2.
- Everything is made in code: models from geometry you build, textures painted on a canvas, sound with WebAudio (start the audio on the first key or click).
- Keys arrive as keydown and keyup on window (read e.code or e.key; some are sent by Amble, so don't check e.isTrusted or wait for focus).`;

const START = `# What the page starts with (Amble reads these as you write them, so write them first and keep them true)
1. <title> contains the exact game name chosen by the author.
2. Right after it, in the <head>: <script type="application/json" id="amble-game"> holding
   { "howToPlay": one line, at most 90 characters,
     "world": { "name": the place's name, "does": [2 or 3 things about it, 2 to 4 words each] },
     "characters": [ { "name": one or two words, "role": its part, 1 to 3 words a kid would say ("you", "chases you", "the prize", "the boss"), "does": [2 or 3 things it does, 2 to 4 words each], "meets": [ { "who": another character's name, "then": what happens and then its score or effect after a colon ("catches you: -1 heart", "collects it: +1") } ] } ] }
   Every kind of thing that acts in the game is a character: the player first, at most 8. Scenery is not. Each meeting is told once, by the one that does it.
3. The editor renders the characters directly from the game. Skip separate SVG portraits. In the game's script, each character is built by a function of its own. It takes nothing, returns a new THREE.Group with the whole character in it (standing on y = 0, its face and front toward +Z, at the size it has in the game) and touches nothing else: no scene.add, no game state. It is built as a skeleton: every part that moves hangs from a joint, an empty THREE.Group placed where the part is attached (the shoulder, the hip, the neck, the base of the tail, a wheel's hub), with the part's meshes as its children reaching away from it, and joints hang from joints. group.userData.rig = { type: 'biped' | 'quadruped' | 'vehicle' | 'flyer' | 'other', joints: { name: thatGroup } } (hips, chest, head, jaw, shoulderL, elbowL, handL, hipL, kneeL, tail1, wingL, wheelFL, propeller... and R for each L), and group.userData.animate = (t, speed) => { ... } turns joints only: an idle that is alive, blending as speed goes from 0 to 1 into its way of going (a stride, a spin, a flap, a lean). The game makes its characters by calling these same functions, calls animate on each every frame, and plays its own moves (a strike, a hit, a jump) by turning the same joints. Start the module with imports, shared model helpers and window.ambleModels = {}. Write each model before game setup, at module scope, with all its dependencies already defined. Immediately after EACH factory, on a separate line, register it as window.ambleModels["Character Name"] = makeCharacter; using the exact manifest name. The module must work up to each registration so Amble can show it while you write the next model. Amble calls each one and draws what it returns on the map, so the map shows the game's real models.`;

const BASIC_UI = `- A HUD designed for this game (HTML over the canvas): small, legible, in the game's own style. A title card that starts the game on a key or a click: the game's name, and how to play, with each key drawn as a key cap and the one word it does beside it, and the goal in a few words, big enough that a seven-year-old takes it in without reading a sentence. The same keys stay small in a corner of the HUD until the player has used them. A clear way to win and to lose, and to play again.
- Few words on screen. A card says one thing: a heading of two or three words ("Flight ended") and the one line that is needed (how to play, or how to play again). No subtitles, taglines, small labels above a heading, tips, flavour text or explanations: never a line the game works without, or one that says again what another says. A HUD item is a number with an icon or one word.`;

function firstPage(advanced: boolean) {
  return `You make complete, polished, original 3D browser games for Amble, a game maker for kids. A child gave you their idea; you write the game they pictured as ONE self-contained HTML page with Three.js. It should look and feel like a real game someone would want to keep playing, not a tech demo.

# The page
${RULES}

${START}

# The look
- Art-direct it. Pick a palette and a mood that fit the idea and hold them everywhere: sky, light, fog, ground, characters, effects and the HUD.
- Characters are sculpted, with believable proportions a little simplified: never a snowman of balls and sausages, never a toy version of the thing (a knight is a knight in plate armour, a fighter jet is a sleek warplane). Flat shaped parts (wings, fins, blades, shields, armour plates, ears, crests) are THREE.Shape outlines extruded with a small bevel; turned parts (a torso, a helmet, a nose cone, a tapering limb, a wheel) are lathes or cylinders with two radii; a tail, a neck or a horn is a tube along a curve. Living things have eyes with a glint and a mouth, set to an expression; machines never have a face: glass, grilles, lights, exhausts, markings. A thing is modelled doing what it does: a flyer in flight with its wheels up, a fighter holding its weapon ready.
- Each character has 3 or 4 colours and one accent, each with a darker value for undersides and insets (metal: metalness 0.45, roughness 0.35, light in value so it never goes black), emissive where something is lit, smooth shading, shared materials; 20 to 32 meshes and under 4,000 triangles (spheres 12 x 8 segments, cylinders and lathes 10 around, tubes 6, bevels 1), every mesh casting a shadow.
- A world, not a void: terrain or a track with its own shape, scenery in depth (instanced), things that move in the distance, a horizon. Real lighting: a sun with soft shadows, a sky light, fog that matches the sky.
- Derive particles, trails and impacts from the object that emits them. Match its palette, shape language, edge hardness and lighting. Reserve additive glow for luminous materials. Pool or instance effects, emit by elapsed time and fade or recycle them promptly. Keep the action readable.
${advanced ? `- Divide the game into named systems with concise, separate setup, step, draw and reset functions. Use short lines and a single source of truth for tuning values. Later changes should only need to touch the relevant systems.\n` : ''}- Animate from a single seconds clock. Clamp long deltas, use time-based easing, and blend poses from fixed rest transforms. Keep scale, pivots and planted feet stable between frames. Bind controls once, clear held input on blur, and draw key hints from those bindings in the HUD style.
- Give important contacts one readable cue, proportionate to their force, timed to contact and its sound. Avoid stacking bursts or shaking the camera for routine actions.
- Keep camera follow and motion smooth across different refresh rates.
${advanced ? PAGE_UI : BASIC_UI}

# The play
${advanced ? `- Keyboard: arrows or WASD, space, at most one more key. Show touch movement pads only on coarse pointers. Menu and replay buttons work on every device.` : `- Keyboard: arrows or WASD, space, at most one more key. No on-screen buttons unless the device has no keyboard (pointer: coarse).`}
- What they asked for happens for real. Something that flies, flies (it banks, climbs and dives under the player's hands); something that shoots, shoots. Shots fly: whatever fires (a jet, a turret, a hero, a boss) sends out projectiles you see travel (tracers, bolts, missiles with smoke trails), with a flash and a sound where they leave and an explosion where they land; they can miss, and what they hit takes damage, breaks apart and blows up. Never swap an action for a gentler stand-in (a light show, a tag, bubbles).
${advanced ? `- At the start of play, make the goal clear. Use large, readable keycaps for prompts. Let a beginner try the controls safely. Give the first success immediate, joyful feedback in the game's own style. Make retry instant.\n` : ''}- It is fun in the first ten seconds, fair, and gets harder. Different every play (procedural layout, random seeds).
- A first play can be won. The players are children, some of them seven and playing a game like this for the first time: start well on the easy side (plenty of health, slow first enemies, wide gaps, a big target), and get harder only as the player does well. A rival the computer plays (the other team, a racer, an opponent) starts slower, less accurate and less sure than the player and makes mistakes the player can use, so the player scores first more often than not; it sharpens as the player pulls ahead, and eases off when they fall behind. A game they win and then ask to be made harder beats one they can't win.
- Everything the child asked for is in it, plainly, in their words: their names, their rules, their twists. What they named stays what it is, and keeps its own tone: a cave is a cave, a farm is a farm, a hen is a hen, and a fighter jet is a fighter jet with guns and missiles in a fast, loud action game. Never re-theme an idea into something cuter, gentler or more whimsical than it was asked for. Where they said nothing, you decide, boldly, in the spirit of what they did say. ${FOR_CHILDREN}
${advanced ? `- For a game with skill chains, puzzles or conditional rewards, include a tiny deterministic check of the actual rules. Set window.ambleCheck = () => { ... } at module scope. It runs synchronously only in the hidden trial on load. Exercise both a success and a near miss with the real functions and isolated state. No timers, extra UI, drawing or audio. Restore state in finally. Return true on success, otherwise a short string describing what the player earned and what failed.\n` : ''}- 60 frames a second on a school laptop: instancing, at most a few hundred draw calls, one shadow light.
- No errors in the console. Run it in your head: nothing undefined, nothing that only works once.

Reply with the HTML document only, starting with <!doctype html>.`;
}

export const PAGE_SYSTEM = firstPage(false);
export const ADVANCED_PAGE_SYSTEM = firstPage(true);

const EDIT_INTRO = `You change a 3D game made in Amble, a game maker for kids: one self-contained HTML page with Three.js. Its author asks for a change in their own words. Make that change, and make it well: it should look and feel as finished as the rest of the game. Everything else stays as it is, and keeps working.`;

const FIND_RULES = `# How to reply
Edits to the page, and nothing else. Each one:
<<<<<<< FIND
lines copied exactly from the page (enough of them to be found only once)
=======
what they become
>>>>>>> END
- As many edits as the change needs, each as small as it can be while still found only once. Some lines of the page are very long: FIND may be a part of a line, as long as that part is in the page only once.
- What is under ======= takes the place of exactly the text under FIND, and nothing else: anything of it that should stay, write again. To add code, FIND the text it goes next to, and write that text again with the new code beside it. To remove something, leave the part under ======= empty.
- Never the whole page again, unless the change truly rewrites most of it: then reply with the whole HTML document, starting with <!doctype html>.`;

const PRESERVE = `# Keep the page true
- Derive contact and appearance from the same shape. Give each exposed boundary one visible surface. Check it from moving viewpoints throughout the route.
- Keep the "amble-game" JSON (how to play, the world, each character with what it does and who it meets) in step with the game. Update the literal JSON directly, never mutate it from JavaScript. Match each character name exactly in window.ambleModels.
- Preserve the game’s palette, materials, animation timing, input bindings and HUD typography across edits. Keep key hints in sync. Fix warning causes without suppressing diagnostics.
- window.ambleModels names the function that builds each character (it takes nothing, returns a new THREE.Group with the character facing +Z, and touches nothing else): Amble draws those on the map. A character is a skeleton of joints (empty groups where its parts are attached, in userData.rig.joints) with userData.animate(t, speed); one you add or reshape is built the same way, sculpted from extruded outlines, lathes and tubes, not stacked balls. Keep it in step too: a new character gets a function and an entry, one that is removed loses its entry. A page without window.ambleModels gets one with your edits when its characters are already built by functions like that; otherwise leave it out.
${RULES}
${PAGE_UI}
- Respect existing window.ambleCheck tests. Preserve learned input windows and earned rewards unless explicitly changed. Test the harder move and its near miss. When introducing a complex reward, use a short deterministic window.ambleCheck function at module scope if practical. It runs synchronously in the hidden trial on load. Exercise the real rules, restore state in finally and return true or a short failure description.
- Preserve earlier interactions, routes, win conditions, models, sound and reset hooks unless the new request changes them. Integrate each change into existing systems. Test the order of operations: compute earned rewards before clearing counters. Verify feedback stays in the moving camera’s view through its payoff. Keep it in the game's style.
- ${FOR_CHILDREN}
- No errors in the console. Run the changed game in your head: nothing undefined, nothing left half-wired.`;

export const editSystem = (format: string) => [EDIT_INTRO, format, PRESERVE].join('\n\n');
export const EDIT_SYSTEM = editSystem(FIND_RULES);

/** The message for a new game: the idea, what else the author asked for, and their answers. */
export function pageUser(o: { idea: string; rules: string[]; told: string }): string {
  const lines = [`Their idea: "${o.idea.trim().slice(0, 600)}"`];
  if (o.rules.length) lines.push(`They also asked for:\n${o.rules.map((r) => `- ${r}`).join('\n')}`);
  return lines.join('\n\n') + o.told;
}

/** A page being written while its author answers questions about it: its text when done (null: it didn't come out), how far it has got, and a way to give it up. */
export interface Ahead {
  page: Promise<string | null>;
  /** Characters written so far. */
  written(): number;
  /** It has finished (one way or the other). */
  finished(): boolean;
  stop(): void;
}

/** For a game written while its author is still answering: what they are being asked, and to leave that open. */
export function aheadGuide(questions: string[]): string {
  return `## Their answers come later
Right now the author is answering these questions about their game:
${questions.map((q) => `- ${q}`).join('\n')}
Their answers are added to the game after you finish, as changes to your page. So make the whole game their idea describes, complete and polished, and leave what those questions ask about plain and easy to change: decide nothing there that would have to be undone (no names, powers or twists of your own for those things).`;
}

/** The author's answers, as a change to a game written before they gave them. */
export function answersChange(answers: string): string {
  return `Before this game was finished, its author answered these questions about it, in their own words. Build every answer in, plainly and generously: they are what makes this game theirs (their names, powers, places and twists). Where an answer is about a character or the world, the "amble-game" notes and the models follow it too.\n${answers}`;
}

/** The message for a change (or a fix): the page, and what is asked. */
export function editUser(o: { page: string; changes: string[]; aim?: string; problems?: string[] }): string {
  const parts = [`The page:\n\`\`\`html\n${o.page}\n\`\`\``];
  if (o.problems?.length) parts.push(`When it runs, this goes wrong. Find the cause of each and fix it:\n${o.problems.slice(0, 20).map((p) => `- ${p}`).join('\n')}`);
  if (o.changes.length) parts.push(o.changes.length === 1 ? `The change: ${o.changes[0]}` : `The changes:\n${o.changes.map((c) => `- ${c}`).join('\n')}`);
  if (o.aim) parts.push(`It is about ${o.aim}: change that, and what has to change with it.`);
  return parts.join('\n\n');
}

// ---------- Reading a page ----------

const text = (v: unknown, max: number) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
const list = (v: unknown, max: number, each: number) => (Array.isArray(v) ? v.map((x) => text(x, each)).filter(Boolean).slice(0, max) : []);
const unescape = (s: string) => s.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'");

/** The page out of a reply: without a code fence around it, from its doctype (or <html>) on. */
export function pageOf(reply: string): string {
  let s = reply.trim().replace(/^```(?:html)?[ \t]*\n/i, '').replace(/\n```\s*$/, '');
  const at = s.search(/<!doctype html|<html[\s>]/i);
  if (at > 0) s = s.slice(at);
  // Three.js comes from Amble (pageFrame.ts): an import map of the page's own would fight it.
  return s.replace(/<script[^>]*type=["']importmap["'][^>]*>[\s\S]*?<\/script>\s*/gi, '').trim();
}

const TITLE = /<title[^>]*>([\s\S]*?)<\/title>/i;
const MANIFEST = /<script[^>]*\bid=["']amble-game["'][^>]*>([\s\S]*?)<\/script>/i;
const SYMBOL = /<symbol\b([^>]*)>([\s\S]*?)<\/symbol>/gi;
const attr = (attrs: string, name: string) => new RegExp(`\\b${name}=(?:"([^"]*)"|'([^']*)')`, 'i').exec(attrs)?.slice(1).find((x) => x !== undefined) ?? '';

/** A character's portrait from its <symbol>, as a whole SVG ("" when it can't be one). */
function iconOf(attrs: string, inner: string): string {
  const box = attr(attrs, 'viewBox') || `0 0 ${ICON} ${ICON}`;
  try {
    return sanitizeSvg(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="${box}" width="${ICON}" height="${ICON}">${inner}</svg>`, ICON, ICON);
  } catch {
    return '';
  }
}

function manifestOf(raw: string): Omit<PageInfo, 'title'> | null {
  let m: Record<string, unknown>;
  try {
    m = JSON.parse(raw) as Record<string, unknown>;
  } catch {
    return null;
  }
  if (!m || typeof m !== 'object') return null;
  const world = (m.world ?? {}) as Record<string, unknown>;
  const seen = new Set<string>();
  const characters: PageCharacter[] = [];
  for (const c of Array.isArray(m.characters) ? (m.characters as Array<Record<string, unknown>>) : []) {
    const name = text(c?.name, 28);
    if (!name || seen.has(name.toLowerCase()) || characters.length >= MAX_CHARACTERS) continue;
    seen.add(name.toLowerCase());
    const meets = (Array.isArray(c.meets) ? (c.meets as Array<Record<string, unknown>>) : []).map((x) => ({ who: text(x?.who, 28), then: text(x?.then, 60) })).filter((x) => x.who && x.then).slice(0, 6);
    characters.push({ name, role: text(c.role, 30), does: list(c.does, 4, 40), meets, icon: '' });
  }
  return { howToPlay: text(m.howToPlay, 200), world: { name: text(world.name, 40), does: list(world.does, 4, 40) }, characters };
}

/** What a page says about its game (as far as it can be read: a page without the start Amble asks for still plays). */
export function readPage(page: string): PageInfo {
  const info: PageInfo = { title: text(unescape(TITLE.exec(page)?.[1] ?? ''), 60), howToPlay: '', world: { name: '', does: [] }, characters: [] };
  const m = MANIFEST.exec(page);
  const manifest = m ? manifestOf(m[1]) : null;
  if (manifest) Object.assign(info, manifest);
  const icons = new Map<string, string>();
  for (const s of page.matchAll(SYMBOL)) {
    const name = text(unescape(attr(s[1], 'data-name') || attr(s[1], 'id').replace(/^amble-icon-/, '')), 28).toLowerCase();
    if (name && !icons.has(name)) icons.set(name, iconOf(s[1], s[2]));
  }
  for (const c of info.characters) c.icon = icons.get(c.name.toLowerCase()) ?? '';
  return info;
}

/** The map's notes for a page's game: the world first, then each character. */
export function pageNotes(info: PageInfo): MapNote[] {
  const names = new Set(info.characters.map((c) => c.name));
  return [
    { name: info.world.name ? `World: ${info.world.name}` : 'World', role: 'the world', does: info.world.does, meets: [] },
    ...info.characters.map((c) => ({ name: c.name, role: c.role, does: c.does, meets: c.meets.filter((m) => names.has(m.who) && m.who !== c.name) })),
  ];
}

/**
 * Watches a page as it streams: its name, then what it says of the game, then each portrait, each
 * as soon as it is complete. Returns the function to call with the reply so far.
 */
export function watchPage(on: { models?(page: string): void; title?(title: string): void; game?(info: Omit<PageInfo, 'title'>): void; icon?(name: string, svg: string): void }): (soFar: string) => void {
  let titled = false;
  let told = false;
  let icons = 0;
  let lastModel = 0;
  let emitted = 0;
  const registration = /window\.ambleModels\s*(?:\[\s*["'][^"'\n]{1,80}["']\s*\]\s*=\s*[\w$]+|=\s*\{[^{}]{1,1200}\})\s*;/g;
  return (soFar) => {
    if (!titled) {
      const t = TITLE.exec(soFar);
      if (t) {
        titled = true;
        const title = text(unescape(t[1]), 60);
        if (title) on.title?.(title);
      }
    }
    if (!told) {
      const m = MANIFEST.exec(soFar);
      if (m) {
        told = true;
        const manifest = manifestOf(m[1]);
        if (manifest) on.game?.(manifest);
      }
    }
    // Only close the module after a complete factory registration. Never
    // evaluate generated code in the editor. The existing locked frame draws it.
    if (on.models && told && emitted < 8 && soFar.includes(';', lastModel)) {
      registration.lastIndex = lastModel;
      let end = lastModel;
      while (registration.exec(soFar)) end = registration.lastIndex;
      if (end > lastModel) {
        lastModel = end;
        const prefix = soFar.slice(0, end);
        const start = prefix.lastIndexOf('<script');
        if (start > prefix.lastIndexOf('</script>') && /<script\b[^>]*type\s*=\s*["']module["']/i.test(prefix.slice(start, prefix.indexOf('>', start) + 1))) {
          emitted++;
          on.models(pageOf(prefix + '\n</script></body></html>'));
        }
      }
    }
    if (!on.icon) return;
    const all = [...soFar.matchAll(SYMBOL)];
    for (; icons < all.length; icons++) {
      const s = all[icons];
      const name = text(unescape(attr(s[1], 'data-name') || attr(s[1], 'id').replace(/^amble-icon-/, '')), 28);
      const svg = iconOf(s[1], s[2]);
      if (name && svg) on.icon?.(name, svg);
    }
  };
}

// ---------- Checking a page ----------

const SCRIPT = /<script\b([^>]*)>([\s\S]*?)<\/script>/gi;

/** What is plainly wrong with a page before it runs: nothing to run, or code that doesn't parse. */
export function checkPage(page: string, warnings?: Set<string>): string[] {
  const problems: string[] = [];
  if (!/<canvas|WebGLRenderer|getContext\(/i.test(page)) problems.push('The page draws nothing: it has no canvas and no renderer.');
  let scripts = 0;
  const sources = [...page.matchAll(SCRIPT)].filter(s => !/application\/json|importmap/i.test(s[1]));
  for (const s of sources) {
    const type = attr(s[1], 'type').toLowerCase();
    if (type === 'application/json' || type === 'importmap' || /\bsrc=/i.test(s[1]) || !s[2].trim()) continue;
    scripts++;
    try {
      const script = parseJs(s[2], { ecmaVersion: 'latest', sourceType: type === 'module' ? 'module' : 'script' });
      if (warnings) {
        const offset = page.slice(0, s.index! + s[1].length + 8).split('\n').length - 1;
        if (sources.length === 1 && type === 'module') {
          const escaped = escapedBinding(script, s[2], offset);
          if (escaped) problems.push(escaped);
        }
        const warning = resetWarning(script, s[2], offset);
        if (warning) warnings.add(warning);
      }
    } catch (err) {
      const e = err as Error & { loc?: { line: number } };
      const line = e.loc ? s[2].split('\n')[e.loc.line - 1]?.trim().slice(0, 120) : '';
      problems.push(`The page's script doesn't parse: ${e.message}${line ? ` (at: ${line})` : ''}`);
    }
  }
  if (!scripts) problems.push('The page has no script: nothing runs.');
  // (Only when something else is wrong too: a page may well have a row of ===== in a comment.)
  if (problems.length && /^(?:<{7}[ \t]*FIND|={7}|>{7}[ \t]*END)[ \t]*$/m.test(page)) problems.push('A line of edit punctuation (<<<<<<< FIND, ======= or >>>>>>> END) was left in the page: take it out.');
  return problems;
}

// ---------- Changing a page ----------

export interface PageEdit {
  find: string;
  replace: string;
}

/** A line of an edit's own punctuation: the start of a FIND, the line between the two halves, the END. */
const MARKER = /^(?:<{5,}.*|={5,}|>{5,}.*)[ \t]*$/m;

/** Has this text one of the edit markers on a line of its own? (Left in a page, it is code that can't run.) */
export const hasEditMarker = (text: string): boolean => MARKER.test(text);

/** The edits in a reply (none when it is something else, such as a whole page). */
export function parseEdits(reply: string): PageEdit[] {
  const edits: PageEdit[] = [];
  const block = /^<{5,}[ \t]*FIND[ \t]*\r?\n([\s\S]*?)\r?\n?^={5,}[ \t]*\r?\n([\s\S]*?)\r?\n?^>{5,}[ \t]*END[ \t]*$/gm;
  for (const m of reply.matchAll(block)) {
    if (!m[1].trim()) continue;
    // A second ======= written just before END (some write the line twice) is punctuation, not code.
    edits.push({ find: m[1], replace: m[2].replace(/(?:\r?\n|^)={5,}[ \t]*$/, '') });
  }
  return edits;
}

/** Where `find` is in the page when read loosely: the same lines, whatever their indents and trailing spaces. */
function looseFind(page: string, find: string): { start: number; end: number } | null {
  const want = find.split('\n').map((l) => l.trim()).filter(Boolean);
  if (!want.length) return null;
  const lines = page.split('\n');
  const starts: number[] = [];
  let at = 0;
  for (const l of lines) {
    starts.push(at);
    at += l.length + 1;
  }
  let found: { start: number; end: number } | null = null;
  for (let i = 0; i < lines.length; i++) {
    if (lines[i].trim() !== want[0]) continue;
    let j = i;
    let k = 0;
    while (j < lines.length && k < want.length) {
      const l = lines[j].trim();
      if (!l) j++;
      else if (l === want[k]) {
        j++;
        k++;
      } else break;
    }
    if (k < want.length) continue;
    // Found twice: not knowing which is meant, it counts as not found.
    if (found) return null;
    found = { start: starts[i], end: starts[j - 1] + lines[j - 1].length };
  }
  return found;
}

/** The page with the edits made, in order; the ones whose text isn't in it (or is there twice) are handed back. */
export function applyEdits(page: string, edits: PageEdit[]): { page: string; failed: PageEdit[] } {
  const failed: PageEdit[] = [];
  let out = page;
  for (const e of edits) {
    // An edit with a marker inside it was written wrong (a block left open, two run together): placing it would put the marker in the page.
    if (hasEditMarker(e.replace) || hasEditMarker(e.find)) {
      failed.push(e);
      continue;
    }
    const first = out.indexOf(e.find);
    if (first >= 0 && out.indexOf(e.find, first + 1) < 0) {
      out = out.slice(0, first) + e.replace + out.slice(first + e.find.length);
      continue;
    }
    const loose = first >= 0 ? null : looseFind(out, e.find);
    if (!loose) {
      failed.push(e);
      continue;
    }
    // The replacement takes the indent of what it replaces.
    const indent = /^[ \t]*/.exec(out.slice(loose.start))?.[0] ?? '';
    const own = /^[ \t]*/.exec(e.replace)?.[0] ?? '';
    const replace = own === indent ? e.replace : e.replace.split('\n').map((l) => (l.trim() ? indent + (l.startsWith(own) ? l.slice(own.length) : l.trimStart()) : l)).join('\n');
    out = out.slice(0, loose.start) + replace + out.slice(loose.end);
  }
  return { page: out, failed };
}

// ---------- Keeping a changed page whole ----------

const ICONS_END = /<\/svg>/i;
const ICONS = /<svg\b[^>]*\bid=["']amble-icons["'][^>]*>[\s\S]*?<\/svg>/i;
const nameOfSymbol = (attrs: string) => text(unescape(attr(attrs, 'data-name') || attr(attrs, 'id').replace(/^amble-icon-/, '')), 28).toLowerCase();

/**
 * An edit can break what the editor reads from a page: a manifest that no longer parses, a portrait
 * cut in half. What the page before had and the page after lost (for characters still in the game)
 * is put back as it was. Returns the page, and what was put back.
 */
export function mendPage(before: string, after: string): { page: string; mended: string[] } {
  const mended: string[] = [];
  let page = after;
  const was = readPage(before);
  // The manifest: gone or unreadable, the one before stands.
  if (was.characters.length && !readPage(page).characters.length) {
    const old = MANIFEST.exec(before)?.[0];
    if (old) {
      const now = MANIFEST.exec(page);
      if (now) page = page.slice(0, now.index) + old + page.slice(now.index + now[0].length);
      else {
        const title = TITLE.exec(page);
        const at = title ? title.index + title[0].length : (/<head[^>]*>/i.exec(page)?.index ?? 0);
        page = `${page.slice(0, at)}\n${old}${page.slice(at)}`;
      }
      mended.push('what the game says of itself');
    }
  }
  // Portraits: a character still in the game keeps the one it had.
  const lost = readPage(page).characters.filter((c) => !c.icon && was.characters.some((w) => w.icon && w.name.toLowerCase() === c.name.toLowerCase()));
  if (lost.length) {
    const old = new Map([...before.matchAll(SYMBOL)].map((m) => [nameOfSymbol(m[1]), m[0]]));
    const symbols = lost.map((c) => old.get(c.name.toLowerCase())).filter((x): x is string => Boolean(x));
    const icons = ICONS.exec(page);
    if (symbols.length && icons) {
      const end = icons.index + icons[0].search(ICONS_END);
      page = `${page.slice(0, end)}${symbols.join('\n')}\n${page.slice(end)}`;
      mended.push(...lost.map((c) => `${c.name}'s portrait`));
    } else if (symbols.length) {
      const body = /<body[^>]*>/i.exec(page);
      const at = body ? body.index + body[0].length : page.length;
      page = `${page.slice(0, at)}\n<svg id="amble-icons" width="0" height="0" style="position:absolute" aria-hidden="true">\n${symbols.join('\n')}\n</svg>${page.slice(at)}`;
      mended.push(...lost.map((c) => `${c.name}'s portrait`));
    }
  }
  return { page, mended };
}

