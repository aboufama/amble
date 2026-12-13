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

it('treats the first real change to a public game as a private remix, once', async () => {
  const { useStore } = await import('../src/store');
  const editor = useStore.getState();
  const game = { ...newProject(), title: 'Orbit', remixOf: 'hub12345' };
  editor.setProject(game, { remixOnEdit: true });
  editor.update(() => {});
  editor.update(p => { p.compiled = { code: [] } as unknown as typeof p.compiled; });
  expect(useStore.getState().project.title).toBe('Orbit');
  editor.update(p => { p.notes = 'Add a ring'; });
  editor.update(p => { p.notes = 'Two rings'; });
  expect(useStore.getState().project.title).toBe('Remix of Orbit');
  expect(game.title).toBe('Orbit');
  editor.setProject(game, { remixOnEdit: true });
  editor.update(p => { p.title = 'Custom'; });
  expect(useStore.getState().project.title).toBe('Custom');
  editor.setProject(game);
  editor.update(p => { p.notes = 'my own project'; });
  expect(useStore.getState().project.title).toBe('Orbit');
});

it('refuses to publish a different local project over a managed public game', async () => {
  const p = newProject();
  p.compiled = await compileProject(p, { settings: DEFAULT_SETTINGS, offline: true });
  const fetch = vi.spyOn(globalThis, 'fetch').mockRejectedValue(Error('unexpected network'));
  vi.stubGlobal('localStorage', { getItem: () => JSON.stringify({ original: { projectId: 'other', key: 'dummy' } }) });
  try {
    await expect(shareToHub(p, { title: 'Copy', author: '', about: '', thumb: null }, 'original')).rejects.toThrow('remix');
    expect(fetch).not.toHaveBeenCalled();
  } finally {
    vi.unstubAllGlobals();
    fetch.mockRestore();
  }
});

it('recovers an unlisted first share using the original creation key and clears the pending flag', async () => {
  const game = newProject();
  game.compiled = await compileProject(game, { settings: DEFAULT_SETTINGS, offline: true });
  const data = new Map<string, string>();
  const key = crypto.randomUUID();
  data.set('amble:shared', JSON.stringify({ abcdef1234567890: { key, projectId: game.id, unconfirmed: true } }));
  vi.stubGlobal('localStorage', { getItem: (k: string) => data.get(k), setItem: (k: string, v: string) => data.set(k, v), removeItem: (k: string) => data.delete(k) });
  vi.stubGlobal('window', new EventTarget());
  const fetch = vi.spyOn(globalThis, 'fetch')
    .mockResolvedValueOnce(new Response('', { status: 404 }))
    .mockResolvedValueOnce(Response.json({ id: 'abcdef1234567890', key }));
  try {
    await shareToHub(game, { title: 'Glide', author: '', about: '', thumb: null }, 'abcdef1234567890');
    expect(fetch.mock.calls.map(c => c[1]?.method)).toEqual(['PUT', 'POST']);
    expect(fetch.mock.calls[1][1]?.headers).toMatchObject({ 'x-amble-create': key });
    expect(JSON.parse(data.get('amble:shared')!).abcdef1234567890.unconfirmed).toBeUndefined();
  } finally { fetch.mockRestore(); vi.unstubAllGlobals(); }
});
