import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Autosave } from '../src/project/autosave';
import { newProject } from '../src/project/defaults';
import { saveGame } from '../src/project/myGames';
import { dropAllTraces } from '../src/project/traces';

vi.mock('../src/project/myGames', async (original) => ({
  ...(await original<typeof import('../src/project/myGames')>()),
  saveGame: vi.fn(), hasGame: vi.fn().mockResolvedValue(true),
}));
vi.mock('../src/project/traces', () => ({ dropAllTraces: vi.fn().mockResolvedValue(undefined) }));

describe('saving before leaving a game', () => {
  const write = vi.mocked(saveGame);
  const failed = vi.fn();
  let game = newProject();
  let saves: Autosave;
  beforeEach(() => {
    vi.stubGlobal('window', globalThis);
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    game = newProject();
    saves = new Autosave(() => game, failed);
    saves.opened(game);
    game = { ...game, title: 'My game' };
    saves.changed();
  });
  afterEach(() => {
    saves.discard();
    vi.restoreAllMocks();
    vi.clearAllMocks();
    vi.unstubAllGlobals();
  });

  it('waits for the retry of the original snapshot even if autosave started first', async () => {
    write.mockRejectedValueOnce(Error('offline')).mockResolvedValueOnce(undefined);
    void saves.save();
    expect(await saves.beforeSwitch(() => {})).toBe(true);
    expect(write.mock.calls).toEqual([[game], [game]]);
    expect(dropAllTraces).not.toHaveBeenCalled();
    expect(failed).not.toHaveBeenCalled();
  });

  it('blocks a switch on repeated failure and preserves the dirty game for retry', async () => {
    write.mockRejectedValueOnce(Error('offline')).mockRejectedValueOnce(Error('offline'));
    expect(await saves.beforeSwitch(() => {})).toBe(false);
    expect(failed).toHaveBeenCalledOnce();
    write.mockResolvedValueOnce(undefined);
    expect(await saves.beforeSwitch(() => {})).toBe(true);
    expect(write).toHaveBeenCalledTimes(3);
  });

  it('saves edits made during the first write', async () => {
    write.mockImplementationOnce(async () => {
      game = { ...game, title: 'Renamed while saving' };
      saves.changed();
    });
    expect(await saves.beforeSwitch(() => {})).toBe(true);
    expect(write.mock.calls.map(([p]) => p.title)).toEqual(['My game', 'Renamed while saving']);
  });
});
