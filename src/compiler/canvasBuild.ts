import { asksForUI, UI_WRITING } from './gameUI';
import { wantsPhysics } from './motion2d';
import { dialogueGuide } from './dialogue';
import { sanitizeSvg, svgDataUrl } from '../project/images';
import { artBrief, styleDirection, styleWords } from '../project/styles';
import { uid } from '../project/ids';
import type { Project, CompiledGame, CompiledAsset } from '../project/types';
import { DIAL_STOPS, projectDial } from '../project/controls';
import type { CompileOptions } from './compile';
import { type Transport, chatJson, effectiveSettings, AiError } from './openai';
import { briefOf, inputHash, piecesInUse, styleOf, type planProject } from './plan';
import { FOR_CHILDREN } from './kids';
import { instrumentTargetCode } from './transform';
import { trialRun } from './trial';
import { watchReply } from './stream';

export function canvasEnabled(project: Project) {
  return project.mode === '2d' && (project.compiled?.runtime === 'canvas' ||
    (!project.compiled && !project.sprites.length && typeof location !== 'undefined' && new URLSearchParams(location.search).get('engine') === 'canvas'));
}

const text = { type: 'string' }, number = { type: 'number' };
const schema = {
  type: 'object', additionalProperties: false, required: ['howToPlay', 'cast', 'code'],
  properties: {
    howToPlay: text,
    cast: { type: 'array', items: { type: 'object', additionalProperties: false,
      required: ['name', 'role', 'width', 'height', 'svg'], properties: { name: text, role: text, width: number, height: number, svg: text } } },
    code: text,
  },
};
interface Character { name: string; role: string; width: number; height: number; svg: string }
export interface CanvasReply { howToPlay: string; cast: Character[]; code: string }
export const CANVAS_SYSTEM = `Make an original complete 2D game. Reply as JSON with howToPlay (goal and real controls in one line), cast, code.
Cast: 1-12 named actor designs, hero first. Each is one rich transparent SVG, facing right, viewBox matching width and height in pixels (8..180). Same palette, line weight, lighting and proportions throughout. Group movable limbs like <g id="leg-left" data-pivot="15 28"> around their actual joints, nested as needed. Amble animates those parts automatically. For unchanged art in edits repeat its name, size and role with svg="".
Code is plain JavaScript: class Play extends Stage { start(){} update(dt){} draw(ctx){} }. No imports, DOM, external assets, timers, loops waiting for input or async. No constructor. Use this for state.
start runs once. update gets seconds at 120 Hz, this.time is elapsed seconds. draw paints only scenery behind actors every frame with Canvas2D API at 480x360, origin top left, y down. Paint the whole scene, layered with depth and motion.
this.spawn(name,x,y) returns an actor centered at x,y with fields x,y,w,h,vx,vy (px/s),gravity (px/s² default 0),bounce (0..1),angle (radians),flip (boolean),fps (cycles/s),grounded,active (set false to remove), warp(x,y). Velocities integrate automatically after update. this.wall(centerX,centerY,w,h,cssColor) creates a solid static rectangle. this.hit(a,b) checks actors including fast crossings.
Each update this.control(hero,speed) gives arrows/WASD steering or this.control(hero,speed,jumpStrength) gives a platformer with gravity 940, jump on Space/Up/W. this.held(key), this.pressed(key) use lowercase e.g. 'space', 'left'. this.pointer has x,y,down,clicked.
this.hud(text) top left, this.hint(text) bottom center, this.burst(actor), this.tone(hz,seconds), this.end(text) freezes with Enter to replay. These are all the helpers. Start playing immediately. Include a learnable skill, clear objective, escalating challenge, readable feedback, achievable finish. Preserve unrelated details on edits. ${FOR_CHILDREN}`;

function drawing(c: Character, pixel: boolean) {
  if (!c.name?.trim() || !Number.isFinite(c.width + c.height) || Math.min(c.width, c.height) < 1 || Math.max(c.width, c.height) > 180) throw new Error('Each drawing needs a name and a size up to 180px.');
  return sanitizeSvg(c.svg, c.width, c.height, { crispEdges: pixel, costume: true });
}

export function canvasGame(project: Project, reply: CanvasReply, plans: ReturnType<typeof planProject>, model: string): CompiledGame {
  const stage = project.stage;
  const previous = project.compiled?.runtime === 'canvas' ? project.compiled : null;
  const style = styleOf(plans);
  const pixel = artBrief(styleWords(style)).pixel;
  const result = instrumentTargetCode(reply.code, 'stage');
  if (!/\bstart\s*\(/.test(reply.code) || !/\bdraw\s*\(/.test(reply.code) || !/\bupdate\s*\(/.test(reply.code)) {
    throw new Error('Provide start(), update(dt) and draw(ctx) methods.');
  }
  if (result.errors.length || !result.className) throw new Error(result.errors.join(', ') || 'Missing class Play extends Stage');
  if (!reply.cast.length || reply.cast.length > 12 || new Set(reply.cast.map(c => c.name.toLowerCase())).size !== reply.cast.length) throw new Error('Include 1 to 12 uniquely named cast members');
  const assets: CompiledAsset[] = [];
  const sprites = reply.cast.map(c => {
    const id = previous?.sprites.find(s => s.name === c.name)?.id ?? uid('s');
    const old = previous?.assets.find(a => a.targetId === id);
    if (!c.svg && old?.kind === 'image' && old.width === c.width && old.height === c.height) assets.push(old);
    else assets.push({ id: uid('a'), targetId: id, targetName: c.name, kind: 'image', name: c.name, description: c.role, request: c.role,
      width: c.width, height: c.height, centerX: c.width / 2, centerY: c.height / 2, resolution: 1, mime: 'image/svg+xml', dataUrl: svgDataUrl(drawing(c, pixel)) });
    return { id, name: c.name, description: c.role, x: 0, y: 0, size: 100, direction: 90, visible: true, rotationStyle: 'all around' as const };
  });
  return {
    runtime: 'canvas', mode: '2d', model, title: project.title, summary: '', howToPlay: reply.howToPlay, createdAt: Date.now(),
    inputHash: inputHash(project), style, brief: briefOf(plans), warnings: plans.flatMap(p => p.warnings), assets, sprites,
    map: reply.cast.map(c => ({ name: c.name, role: c.role, does: [], meets: [] })),
    pieces: piecesInUse(plans).map(r => ({ key: r.key, target: r.targetName, kind: r.kind, block: r.block, code: '' })),
    code: [{ className: result.className, targetId: stage.id, targetName: stage.name, source: reply.code, runSource: result.runSource }],
  };
}

export async function buildCanvas(project: Project, plans: ReturnType<typeof planProject>, opts: CompileOptions, resolve: () => Promise<Transport>) {
  const old = project.compiled?.runtime === 'canvas' && !opts.fresh ? project.compiled : null;
  if (old?.inputHash === inputHash(project) && !opts.fixProblems?.length && !old.remake?.length) return old;
  if (opts.offline) {
    if (old) return old;
    throw new AiError('Sign in to build this game.');
  }
  const transport = await resolve();
  const settings = effectiveSettings(opts.settings, transport);
  const words = styleWords(styleOf(plans));
  const size = DIAL_STOPS[projectDial(project)];
  const answers = opts.answers ?? await opts.picks;
  const requests = piecesInUse(plans).map(r => r.words);
  const cues = [...requests, project.notes, answers];
  const system = CANVAS_SYSTEM + (asksForUI(cues) ? '\n' + UI_WRITING : '') + dialogueGuide(cues) +
    (wantsPhysics(cues) ? '\nUse evolving velocity and acceleration in seconds. The engine integrates vx, vy, gravity and wall collisions. Match the painted terrain with this.wall, use actual body dimensions, resolve momentum on contact, and release on takeoff. Never advance position a second time.' : '');
  const brief = [project.title, briefOf(plans), project.notes, size.hint, answers, opts.aim, artBrief(words).svg, styleDirection(words),
    ...requests, ...(opts.fixProblems ?? [])].filter(Boolean).join('\n');
  let previous = old ? JSON.stringify({ howToPlay: old.howToPlay, code: old.code[0].source, cast: old.assets.map(a => ({ name: a.targetName, role: a.description, ...(a.kind === 'image' ? {width:a.width,height:a.height} : {}) })) }) : '';
  let problems: string[] = [];
  for (let attempt = 0; attempt < 2; attempt++) {
    const onText = watchReply({
      onField(key, value) { if (key === 'howToPlay') opts.onOutline?.({ howToPlay: String(value) }); },
      onItem(key, item) {
        if (key !== 'cast') return;
        const c = item as Character;
        try {
          const svg = drawing(c, artBrief(words).pixel);
          opts.onCast?.({ cast: { name: c.name, description: c.role, x: 0, y: 0 } });
          opts.onSketch?.({ target: c.name, name: c.name, kind: 'costume', svg, done: true });
        } catch { /* Validate the complete reply below. */ }
      },
    });
    const reply = await chatJson<CanvasReply>(transport, {
      model: settings.model, system, user: [brief, 'Draw only the physical subject on each sprite. Keep particles, speed lines, glow, wakes and exhaust separate in play.', previous && 'Previous game: ' + previous, ...problems].join('\n'),
      schemaName: 'amble_canvas', schema, signal: opts.signal, reasoningEffort: settings.reasoningEffort, kind: 'code', onText,
      onProgress: p => opts.onProgress?.({ stage: attempt ? 'repairing' : 'writing', message: attempt ? 'Fixing the game' : 'Making the game', chars: p.chars }),
    });
    try {
      const game = canvasGame(project, reply, plans, settings.model);
      opts.onProgress?.({ stage: 'checking', message: 'Trying the game' });
      problems = await trialRun({ ...project, compiled: game }, 2, opts.signal);
      if (opts.signal?.aborted) throw new DOMException('Stopped', 'AbortError');
      if (!problems.length) return game;
    } catch (e) {
      if (opts.signal?.aborted) throw e;
      problems = [String(e)];
    }
    previous = JSON.stringify(reply);
    problems.unshift('Fix these problems and return the complete game. Include all new SVG drawings again.');
  }
  throw new AiError('The Canvas game did not pass its playtest. ' + problems.slice(1, 3).join(' '));
}
