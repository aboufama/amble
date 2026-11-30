/**
 * Early models: a 3D game's first characters, modelled while its author is still answering
 * questions. The questions request (ask.ts) names the characters the idea itself settles; each gets
 * a request of its own, at once and side by side, for the function that builds it (the same kind of
 * function a page game names in window.ambleModels: page.ts). As each one arrives it is drawn (the
 * same way the map's pictures are: the game frame builds it and takes its picture) and lands on the
 * map behind the questions. The game is then written knowing they exist: their scripts go into its
 * page ahead of its own, and it calls them instead of writing those characters again, so the build
 * that follows the answers has less left to write.
 */
import { parse as parseJs } from 'acorn';
import { chatText, type AiSettings, type Transport } from './openai';
import { FOR_CHILDREN } from './kids';
import type { Sketch } from './assets';
import type { Starter } from './starters';

export interface EarlyModel {
  name: string;
  /** One sentence: what it looks like (as the questions request put it). */
  looks: string;
  /** Meters tall. */
  size: number;
  /** Its script: what goes inside a <script type="module">. It puts the function that builds it in window.ambleModels. */
  code: string;
  /** The model, drawn alone (a PNG data URL). */
  picture: string;
}

/** At most this many are modelled early. */
export const MAX_MODELS = 3;
/** A model's script is at most this long. */
const MAX_CODE = 30_000;
/** Once the answers are in, the game waits at most this long for models still being made. */
const SETTLE_MS = 20_000;

/** The name a character's model goes by wherever names are matched. */
const key = (name: string): string => name.trim().toLowerCase();

export const MODEL_SYSTEM = `You make one 3D model for a game being made in Amble, a game maker for kids: a character, built in code with Three.js, for the game a child described. Other characters are being made alongside yours, and the game itself is written afterwards by someone who calls your function, so your model has to stand on its own and look like part of one set.

# What to write
JavaScript and nothing else: what goes inside a <script type="module">. No HTML, no code fence, no notes.
- First line: import * as THREE from 'three'; (and anything you need from 'three/addons/...').
- One function. It takes nothing and returns a new THREE.Group holding the whole character: standing on y = 0, centred on x and z, its face and front toward +Z, and as tall as the message says (1 unit is 1 metre).
- It also sets group.userData.animate = (t, speed) => { ... }: the game calls it every frame with the time in seconds and how fast the character is going (0 standing still, 1 at full speed). It moves the character's own parts: an idle that is alive (breathing, a bob, a blink, a tail), and its way of going as speed rises (legs or wheels, a lean, wings). It never moves, turns or scales the group itself: the game does that.
- Last line: (window.ambleModels ||= {})["THE NAME"] = yourFunction; with the name exactly as the message gives it.
- Nothing else happens when the script runs: no scene, renderer, light, camera, listener or timer, and nothing from the network. The function can be called many times; each call returns a new group.

# The look
- One set: chunky, rounded, toy-like forms; a clear silhouette that reads from far away; bold, saturated colours that fit the idea, with one or two accents.
- Built from many shaped parts (capsules, spheres, lathes, extrusions, tubes, rounded boxes): 12 to 40 meshes. A face with character: eyes (dark and glossy, with a white glint) and a mouth, beak or grille where it has one. What the child named is there, plainly.
- THREE.MeshStandardMaterial (roughness 0.5 to 0.8, metalness 0 unless it is metal), smooth shading, no flat grey. Every mesh has castShadow = true.
- ${FOR_CHILDREN}
- No errors: run it in your head. Nothing undefined, and nothing that only works on the first call.`;

/** The message for one model: the idea, what to make, and what is made beside it. */
export function modelUser(o: { idea: string; starter: Starter; others: Starter[]; style: string }): string {
  const lines = [`The child's idea: "${o.idea.trim().slice(0, 600)}"`, `Your model: "${o.starter.name}". ${o.starter.looks} About ${o.starter.size} units tall.`];
  if (o.style.trim()) lines.push(`The art style they picked: ${o.style.trim().slice(0, 300)}`);
  if (o.others.length) lines.push(`Also being made, to match (one set):\n${o.others.map((s) => `- "${s.name}": ${s.looks}`).join('\n')}`);
  return lines.join('\n\n');
}

/** A model's script out of a reply (null when it can't be one): no fence or tags around it, and it parses. */
export function cleanModel(reply: string): string | null {
  let code = reply.trim().replace(/^```(?:js|javascript|html)?[ \t]*\n/i, '').replace(/\n```\s*$/, '').trim();
  code = code.replace(/^<script\b[^>]*>\s*/i, '').replace(/\s*<\/script>\s*$/i, '').trim();
  // It goes into a page inside a <script>: nothing in it may end that script, or start a comment the page reads on through.
  if (!code || code.length > MAX_CODE || /<\/script|<!--/i.test(code) || !/ambleModels/.test(code)) return null;
  try {
    parseJs(code, { ecmaVersion: 'latest', sourceType: 'module' });
  } catch {
    return null;
  }
  return code;
}

const attrText = (s: string) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** A model's script, as it stands in a page. */
export const modelScript = (m: Pick<EarlyModel, 'name' | 'code'>): string => `<script type="module" data-amble-model="${attrText(m.name)}">\n${m.code}\n</script>`;

/** A page with nothing in it but these models: what the frame runs to draw them. */
export function modelPage(models: Array<Pick<EarlyModel, 'name' | 'code'>>): string {
  return `<!doctype html>\n<html>\n<head>\n<meta charset="utf-8">\n<title>Models</title>\n</head>\n<body>\n${models.map(modelScript).join('\n')}\n</body>\n</html>`;
}

/** The page with the early models' scripts in it, ahead of its own first module (so they are there when the game asks for them). */
export function withModels(page: string, models: Array<Pick<EarlyModel, 'name' | 'code'>>): string {
  if (!models.length) return page;
  const scripts = `${models.map(modelScript).join('\n')}\n`;
  const first = /<script\b[^>]*\btype=["']module["'][^>]*>/i.exec(page);
  if (first) return page.slice(0, first.index) + scripts + page.slice(first.index);
  const end = /<\/body>/i.exec(page);
  return end ? page.slice(0, end.index) + scripts + page.slice(end.index) : page + scripts;
}

/** For the game's writer: what is already modelled, and how to use it. */
export function modelsGuide(models: EarlyModel[]): string {
  if (!models.length) return '';
  return `## Already made
While the author answered, these characters were modelled from their idea, to save them waiting. Their scripts are in the page already and run before yours, so never write them again:
${models.map((m) => `- "${m.name}" (${m.size} tall): ${m.looks}`).join('\n')}

Their code, for you to read (the colours and shapes the rest of the game should sit well with):
\`\`\`js
${models.map((m) => m.code).join('\n\n')}
\`\`\`

Make each one with window.ambleModels["its name"](): a new THREE.Group standing on y = 0 and facing +Z, with userData.animate(t, speed) to call every frame (t in seconds, speed from 0 standing to 1 at full speed). They are the game's own characters: list each in "characters" under exactly that name, with its symbol. Place, turn and size the group as the game needs. If an answer changes how one looks, change it after you make it (its colours, its size, a part added), or put a function of your own under its name. Your own models join the same registry, never a new object: Object.assign(window.ambleModels, { ... }).`;
}

export interface EarlyModels {
  /** What is being modelled, in the order it was named. */
  list: Starter[];
  /** The finished ones, as the map shows drawings. */
  sketches(): Sketch[];
  /** The finished ones' pictures, by name in lower case. */
  pictures(): Record<string, string>;
  /** The models that are ready, once all are (or after a wait: one still being made then is left out, and the game makes it itself). */
  settle(maxMs?: number): Promise<EarlyModel[]>;
}

export interface ModelContext {
  idea: string;
  /** The art style the author picked, in words ('' for none). */
  style: string;
  transport: Transport;
  settings: AiSettings;
  signal?: AbortSignal;
  /** Runs a page of models and returns each one's picture, by name in lower case (src/player/modelFrame.ts). */
  draw(page: string): Promise<Record<string, string>>;
}

/**
 * Models characters as they are named. `add` starts one (at most MAX_MODELS); one that fails, or
 * that can't be drawn, is simply not there (the game makes it itself). `onChange`: one was named, or
 * one is ready.
 */
export function makeModels(ctx: ModelContext, onChange: () => void): EarlyModels & { add(s: Starter): void } {
  const list: Starter[] = [];
  const making: Array<Promise<void>> = [];
  const ready = new Map<Starter, EarlyModel>();
  const stop = new AbortController();
  if (ctx.signal?.aborted) stop.abort();
  ctx.signal?.addEventListener('abort', () => stop.abort());
  const done = () => list.filter((s) => ready.has(s)).map((s) => ready.get(s)!);
  return {
    list,
    sketches: () => done().map((m) => ({ target: m.name, name: 'model', kind: 'costume' as const, svg: '', url: m.picture, done: true })),
    pictures: () => Object.fromEntries(done().map((m) => [key(m.name), m.picture])),
    add(s) {
      if (s.kind !== 'character' || list.length >= MAX_MODELS || list.some((x) => key(x.name) === key(s.name))) return;
      const others = [...list];
      list.push(s);
      onChange();
      making.push(
        (async () => {
          try {
            const reply = await chatText(ctx.transport, { model: ctx.settings.model, system: MODEL_SYSTEM, user: modelUser({ idea: ctx.idea, starter: s, others, style: ctx.style }), name: 'amble_model', reasoningEffort: 'low', kind: 'art', signal: stop.signal });
            const code = cleanModel(reply);
            if (!code || stop.signal.aborted) return;
            // Drawn before it is kept: a model that can't be built and seen is no model.
            const picture = (await ctx.draw(modelPage([{ name: s.name, code }])))[key(s.name)];
            if (!picture || stop.signal.aborted) return;
            ready.set(s, { name: s.name, looks: s.looks, size: s.size, code, picture });
            onChange();
          } catch {
            /* not made: the game makes it */
          }
        })(),
      );
    },
    async settle(maxMs = SETTLE_MS) {
      let timer: ReturnType<typeof setTimeout> | undefined;
      await Promise.race([Promise.all(making), new Promise<void>((r) => (timer = setTimeout(r, maxMs)))]);
      clearTimeout(timer);
      // Whatever is still being made is given up: the game is written without it.
      stop.abort();
      return done();
    },
  };
}
