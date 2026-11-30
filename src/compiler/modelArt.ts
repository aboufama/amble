/**
 * 3D games' art: each character and prop is a model (a recipe, see design/3d-spec.md), made by one
 * request while the code is written. It grows on the map as it is written (a flat sketch of the parts
 * so far), and is kept as a costume whose picture is that sketch and whose `model` is the recipe.
 */
import { chatJson } from './openai';
import { harness } from './harness';
import type { AssetContext, AssetJob } from './assets';
import { svgDataUrl } from '../project/images';
import { uid } from '../project/ids';
import type { CompiledAsset } from '../project/types';
import { modelSystem, modelUser, parseModel, recipeLines, sketchSvg, watchModel } from '../model3d';

const MODEL_SCHEMA = { type: 'object', additionalProperties: false, required: ['model'], properties: { model: { type: 'string' } } } as const;

/** The sketch's size (its picture in the editor). */
const SKETCH = 128;

export async function makeModelAsset(job: AssetJob, ctx: AssetContext): Promise<CompiledAsset> {
  const prop = job.kind === 'backdrop';
  const moves = /Moves: ([^.]+)\./.exec(job.description)?.[1]?.split(',').map((m) => m.trim()).filter(Boolean) ?? ['idle', 'walk'];
  const name = prop ? job.name : job.targetName;
  // While it is written: the parts so far, sketched (characters only: props aren't on the map).
  const watch = !prop && ctx.onSketch
    ? watchModel((recipe) => ctx.onSketch!({ target: job.targetName, name: job.name, kind: 'costume', svg: sketchSvg(recipe, { width: SKETCH, height: SKETCH }), done: false }))
    : undefined;
  const reply = await chatJson<{ model: string }>(ctx.transport, {
    model: ctx.settings.assetModel || ctx.settings.model,
    system: modelSystem(ctx.style),
    user: modelUser({ name, description: job.description.replace(/ Moves: [^.]+\./, ''), moves: prop ? [] : moves, gameTitle: ctx.gameTitle, styleWords: '', picks: ctx.picks }),
    schema: MODEL_SCHEMA as unknown as Record<string, unknown>,
    schemaName: 'model3d',
    reasoningEffort: harness().artEffort,
    provider: ctx.late ? harness().codeProvider : null,
    kind: 'art',
    signal: ctx.signal,
    onText: watch,
  });
  const recipe = parseModel(String(reply.model ?? ''));
  // A prop's size, as the build asked for it ("about 4 m tall"): the player stands it that tall.
  const tall = Math.max(0, Math.min(40, Number(/about ([\d.]+) m tall/.exec(job.description)?.[1]) || 0));
  const svg = sketchSvg(recipe, { width: SKETCH, height: SKETCH });
  if (!prop) ctx.onSketch?.({ target: job.targetName, name: job.name, kind: 'costume', svg, done: true });
  return {
    id: uid('a'),
    kind: 'image',
    name: job.name,
    dataUrl: svgDataUrl(svg),
    mime: 'image/svg+xml',
    width: SKETCH,
    height: SKETCH,
    resolution: 1,
    centerX: SKETCH / 2,
    centerY: SKETCH,
    description: job.description,
    model: recipeLines(recipe),
    ...(tall ? { meters: tall } : {}),
    targetId: job.targetId,
    targetName: job.targetName,
    request: job.description,
  };
}
