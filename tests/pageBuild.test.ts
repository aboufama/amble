import { afterEach, expect, it, vi } from 'vitest';
import { compileProject, compileNeedsRequest } from '../src/compiler/compile';
import { DEFAULT_SETTINGS } from '../src/compiler/openai';
import { block, workspace } from '../src/project/defaults';
import { ideaProject } from '../src/project/idea';

const settings = { ...DEFAULT_SETTINGS, apiKey: 'sk-test' };
const page = '<!doctype html><html><title>Garden</title><body><canvas></canvas><script>const speed = 1;</script><!--' + 'x'.repeat(420) + '--></body></html>';
const edit = (from: string, to: string) => ['<<<<<<< FIND', from, '=======', to, '>>>>>>> END'].join('\n');

afterEach(() => vi.unstubAllGlobals());

async function setup(...replies: string[]) {
  const prompts: string[] = [];
  const queue = [page, ...replies];
  vi.stubGlobal('fetch', async (_: string, init: RequestInit) => {
    prompts.push(JSON.parse(String(init.body)).messages[1].content);
    const content = queue.shift();
    if (!content) throw new Error('Unexpected request');
    return new Response('data: ' + JSON.stringify({ choices: [{ delta: { content }, finish_reason: 'stop' }] }) + '\n\ndata: [DONE]\n\n');
  });
  const project = ideaProject('a garden race', 2, '', '3d');
  project.compiled = await compileProject(project, { settings });
  const original = project.stage.blocks;
  project.stage.blocks = workspace(block('br_game', { WHAT: 'a garden race' }), block('ga_rule', { RULE: 'go faster' }));
  return { project, original, prompts };
}

it('keeps offline 3D changes pending through a later successful retry', async () => {
  const { project, prompts } = await setup(edit('speed = 1', 'speed = 2'));
  project.compiled = await compileProject(project, { settings, offline: true });
  expect(project.compiled.page).toContain('speed = 1');
  expect(compileNeedsRequest(project)).toBe(true);
  expect(prompts).toHaveLength(1);
  project.compiled = await compileProject(project, { settings });
  expect(project.compiled.page).toContain('speed = 2');
  expect(compileNeedsRequest(project)).toBe(false);
});

it('removes deleted rules from the actual game', async () => {
  const { project, original, prompts } = await setup(edit('speed = 1', 'speed = 2'), edit('speed = 2', 'speed = 1'));
  project.compiled = await compileProject(project, { settings });
  project.stage.blocks = original;
  expect(compileNeedsRequest(project)).toBe(true);
  project.compiled = await compileProject(project, { settings });
  expect(prompts[2]).toMatch(/deleted instruction.*go faster/);
  expect(project.compiled.page).toContain('speed = 1');
  expect(compileNeedsRequest(project)).toBe(false);
});

it('rejects a partial edit when the missing change still cannot be placed', async () => {
  const miss = edit('missing', 'new');
  const { project } = await setup(edit('speed = 1', 'speed = 2') + '\n' + miss, miss);
  await expect(compileProject(project, { settings })).rejects.toThrow("couldn't be made");
  expect(project.compiled?.page).toContain('speed = 1');
  expect(compileNeedsRequest(project)).toBe(true);
});
