import { afterEach, expect, it, vi } from 'vitest';
import { compileProject, compileNeedsRequest } from '../src/compiler/compile';
import { DEFAULT_SETTINGS } from '../src/compiler/openai';
import { block, workspace } from '../src/project/defaults';
import { PAGE_SYSTEM } from '../src/compiler/page';
import { ideaProject } from '../src/project/idea';

const settings = { ...DEFAULT_SETTINGS, apiKey: 'sk-test' };
const page = '<!doctype html><html><title>Garden</title><body><canvas></canvas><script>const speed = 1;</script><!--' + 'x'.repeat(420) + '--></body></html>';
const edit = (from: string, to: string) => ['<<<<<<< FIND', from, '=======', to, '>>>>>>> END'].join('\n');

afterEach(() => vi.unstubAllGlobals());

async function setup(...replies: string[]) {
  const prompts: string[] = [];
  const systems: string[] = [];
  const queue = [page, ...replies];
  vi.stubGlobal('fetch', async (_: string, init: RequestInit) => {
    const { messages } = JSON.parse(String(init.body));
    systems.push(messages[0].content);
    prompts.push(messages[1].content);
    const content = queue.shift();
    if (!content) throw new Error('Unexpected request');
    return new Response('data: ' + JSON.stringify({ choices: [{ delta: { content }, finish_reason: 'stop' }] }) + '\n\ndata: [DONE]\n\n');
  });
  const project = ideaProject('a garden race', 2, '', '3d');
  project.compiled = await compileProject(project, { settings });
  const original = project.stage.blocks;
  project.stage.blocks = workspace(block('br_game', { WHAT: 'a garden race' }), block('ga_rule', { RULE: 'go faster' }));
  return { project, original, prompts, systems };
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

const largePage = ['<!doctype html>', '<title>Garden</title>', '<canvas></canvas>', '<script>',
  'const speed = 1;', 'function race() { return speed; }', '</script>',
  ...Array.from({ length: 50 }, (_, i) => '<!-- district ' + i + ' ' + 'x'.repeat(420) + ' -->')].join('\n');

it('retries an invalid script against the original numbered page and keeps earlier systems', async () => {
  const { project, prompts } = await setup('@@ REPLACE 5 5\nconst speed = ;\n@@ END', '@@ REPLACE 5 5\nconst speed = 2;\n@@ END');
  project.compiled!.page = largePage;
  project.compiled = await compileProject(project, { settings });
  expect(prompts).toHaveLength(3);
  expect(prompts[1]).toContain('5|const speed = 1;');
  expect(prompts[2]).toContain('5|const speed = 1;');
  expect(prompts[2]).toContain('last patch was rejected');
  expect(project.compiled.page).toBe(largePage.replace('speed = 1', 'speed = 2'));
  expect(compileNeedsRequest(project)).toBe(false);
});

it('leaves a failed large edit pending and keeps the last runnable page byte for byte', async () => {
  const { project } = await setup('@@ AFTER 6\nfunction partial() {}', '@@ REPLACE 500 501\n@@ END');
  project.compiled!.page = largePage;
  await expect(compileProject(project, { settings })).rejects.toThrow('previous game is intact');
  expect(project.compiled?.page).toBe(largePage);
  expect(compileNeedsRequest(project)).toBe(true);
});

it('lets the model expand context once without losing the chance to fix an invalid patch', async () => {
  const { project, prompts } = await setup('@@ MORE', '@@ REPLACE 5 5\nconst speed = ;\n@@ END', '@@ REPLACE 5 5\nconst speed = 3;\n@@ END');
  const source = largePage.replace('district 24', 'faster district 24') + '\n' + Array.from({ length: 120 }, () => '<!--' + 'z'.repeat(430) + '-->').join('\n');
  project.compiled!.page = source;
  project.compiled = await compileProject(project, { settings });
  expect(prompts).toHaveLength(4);
  expect(prompts[1]).toContain('… omitted lines');
  for (const request of prompts.slice(2)) {
    expect(request).not.toContain('… omitted lines');
    expect(request).toContain('5|const speed = 1;');
  }
  expect(project.compiled.page).toBe(source.replace('speed = 1;', 'speed = 3;'));
});

it('repeated requests for polish each refine the prior version without adding UI', async () => {
  const { project, prompts } = await setup(edit('speed = 1','speed = 2'),edit('speed = 2','speed = 3'));
  for (let i = 1; i <= 2; i++) {
    project.stage.blocks = workspace(block('br_game', { WHAT: 'a garden race' }),
      ...Array.from({length:i}, () => block('ga_rule',{RULE:'make it better'})));
    expect(compileNeedsRequest(project)).toBe(true);
    project.compiled = await compileProject(project, { settings });
    expect(project.compiled.page).toContain('speed = ' + (i+1));
    expect(compileNeedsRequest(project)).toBe(false);
  }
  expect(prompts).toHaveLength(3);
});

it('does not let a polish edit remove a gameplay acceptance test', async () => {
  const { project, prompts } = await setup('@@ REPLACE 6 6\n@@ END', '@@ REPLACE 5 5\nconst speed = 2;\n@@ END');
  project.stage.blocks = workspace(block('br_game', { WHAT: 'a garden race' }), block('ga_rule',{RULE:'make it better'}));
  project.compiled!.page = largePage.replace('function race() { return speed; }','window.ambleCheck = () => speed > 0;');
  project.compiled = await compileProject(project, {settings});
  expect(prompts[2]).toContain('Keep the original window.ambleCheck');
  expect(project.compiled.page).toContain('window.ambleCheck = () => speed > 0;');
  expect(project.compiled.page).toContain('speed = 2');
});

it('offers an expansion only after a successful edit and strips the nomination from the game', async () => {
  const onExpansion = vi.fn();
  const { project, prompts } = await setup(edit('speed = 1', 'speed = 2'), edit('speed = 2', 'speed = 3') + '\n@@ OFFER JOURNEY');
  project.compiled = await compileProject(project, { settings, onExpansion });
  expect(onExpansion).not.toHaveBeenCalled();
  project.stage.blocks = workspace(block('br_game', { WHAT: 'a garden race' }), block('ga_rule', { RULE: 'go faster' }), block('ga_rule', { RULE: 'speed up the next challenge' }));
  project.compiled = await compileProject(project, { settings, onExpansion });
  expect(project.compiled.page).toContain('speed = 3');
  expect(project.compiled.page).not.toContain('OFFER');
  expect(prompts).toHaveLength(3);
  expect(onExpansion).toHaveBeenCalledExactlyOnceWith('JOURNEY');
});

it('keeps a styled first build and its first three ordinary edits identical with suggestions enabled', async () => {
  async function run(enabled: boolean) {
    const prompts: unknown[] = [];
    const onExpansion = vi.fn();
    const project = ideaProject('a garden race', 'go wild', 'paper cutouts', '3d');
    vi.stubGlobal('fetch', async (_: string, init: RequestInit) => {
      prompts.push(JSON.parse(String(init.body)).messages);
      const n = prompts.length;
      const content = n === 1 ? page : edit('speed = ' + (n - 1), 'speed = ' + n);
      return new Response('data: ' + JSON.stringify({ choices: [{ delta: { content }, finish_reason: 'stop' }] }) + '\n\ndata: [DONE]\n\n');
    });
    const { withBlockBelow } = await import('../src/project/controls');
    for (const words of ['', 'turn the car blue', 'make it quicker', 'let the flowers sway']) {
      if (words) project.stage.blocks = withBlockBelow(project.stage.blocks, block('ga_rule', { RULE: words }));
      project.compiled = await compileProject(project, { settings, onExpansion: enabled ? onExpansion : undefined });
    }
    expect(prompts).toHaveLength(4);
    expect(onExpansion).not.toHaveBeenCalled();
    expect(JSON.stringify(prompts)).not.toContain('@@ OFFER');
    return prompts;
  }
  expect(await run(true)).toEqual(await run(false));
});

it('retains spaces inside quoted island layouts and opens earlier saved maps without regenerating', async () => {
  const { project, prompts } = await setup(edit('speed = 1', 'speed = 2'));
  const rows = '["   ..  ", " .. .. "]';
  project.stage.blocks = workspace(block('br_game', { WHAT: 'a garden race' }), block('ga_rule', { RULE: 'use    ' + rows }));
  project.compiled = await compileProject(project, { settings });
  expect(prompts[1]).toContain('use ' + rows);
  expect(compileNeedsRequest(project)).toBe(false);
  const { pieceKey } = await import('../src/compiler/codegen');
  const rule = project.compiled.pieces!.find(p => p.kind === 'rule')!;
  rule.key = pieceKey({ kind: 'rule', target: project.stage.name, type: 'ga_rule', words: 'use [" .. ", " .. .. "]', inLoop: false, mode: '3d' });
  expect(compileNeedsRequest(project)).toBe(false);
});

it('guides only the edit that requests dialogue and passes literal speech through', async () => {
  const { project, prompts, systems } = await setup(edit('speed = 1', 'speed = 2'), edit('speed = 2', 'speed = 3'));
  const speech = block('ga_rule', { RULE: 'The snail says “My turn, Granddad.”' });
  const idea = block('br_game', { WHAT: 'a garden race' });
  project.stage.blocks = workspace(idea, speech);
  project.compiled = await compileProject(project, { settings });
  project.stage.blocks = workspace(idea, speech, block('ga_rule', { RULE: 'go faster' }));
  project.compiled = await compileProject(project, { settings });
  expect(prompts[1]).toContain('My turn, Granddad.');
  expect(systems.map(system => system.includes('When writing dialogue'))).toEqual([false, true, false]);
});

it('can reveal specific missing lines without sending an entire large game or adding a planning call', async () => {
  const { project, prompts } = await setup('@@ MORE 120-121 160-160', '@@ REPLACE 120 120\n<!-- pond -->\n@@ END');
  const source = largePage + '\n' + Array.from({ length: 500 }, (_, i) => '<!--' + i + ' ' + 'z'.repeat(430) + '-->').join('\n');
  project.compiled!.page = source;
  project.compiled = await compileProject(project, { settings });
  expect(prompts).toHaveLength(3);
  expect(prompts[1]).not.toContain('120|');
  expect(prompts[2]).toContain('5|const speed = 1;');
  expect(prompts[2]).toContain('120|');
  expect(prompts[2]).toContain('160|');
  expect(prompts[2]).not.toContain('122|');
  expect(prompts[2].length).toBeLessThan(40_000);
  expect(project.compiled.page).toBe(source.replace(source.split('\n')[119], '<!-- pond -->'));
});

it('sends an ordinary first write directly and offers rigging only on a relevant follow-up', async () => {
  const { project, systems } = await setup(edit('speed = 1', 'speed = 2'));
  expect(systems).toEqual([PAGE_SYSTEM]);
  project.stage.blocks = workspace(block('br_game', { WHAT: 'a garden race' }), block('ga_rule', { RULE: 'Plant their feet with inverse kinematics' }));
  project.compiled = await compileProject(project, { settings });
  expect(systems).toHaveLength(2);
  expect(systems[1]).toContain('amble/1/rig:');
  expect(systems[1]).not.toContain('amble/1/rigid:');
  expect(project.compiled.page).not.toContain('amble/1/rig');
});
