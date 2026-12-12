import { expect, it, vi } from 'vitest';
import { shareToHub } from '../src/hub/hub';
import { newProject, block, workspace } from '../src/project/defaults';
import { compileProject } from '../src/compiler/compile';
import { DEFAULT_SETTINGS } from '../src/compiler/openai';
import { inputHash } from '../src/compiler/plan';

it('never posts an absent, stale, or partially compiled game', async () => {
  const fetch = vi.spyOn(globalThis, 'fetch').mockRejectedValue(Error('unexpected network'));
  try {
    const p = newProject();
    const share = () => shareToHub(p, { title: 'Test', author: '', about: '', thumb: null });
    await expect(share()).rejects.toThrow('Finish building');
    p.compiled = await compileProject(p, { settings: DEFAULT_SETTINGS, offline: true });
    p.stage.blocks = workspace(block('ev_start'));
    await expect(share()).rejects.toThrow('Finish building');
    p.stage.blocks = workspace(block('ga_rule', { RULE: 'a new rule' }));
    p.compiled.inputHash = inputHash(p);
    await expect(share()).rejects.toThrow('Finish building');
    expect(fetch).not.toHaveBeenCalled();
  } finally {
    fetch.mockRestore();
  }
});
