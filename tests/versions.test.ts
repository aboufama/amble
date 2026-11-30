import { describe, expect, it } from 'vitest';
import { blobRefs, fillBlobs, hashText, stripBlobs } from '../src/project/versions';
import { newProject } from '../src/project/defaults';
import type { Project } from '../src/project/types';

const big = (c: string) => `data:image/svg+xml;base64,${c.repeat(3000)}`;

function gameWithArt(): Project {
  const game = newProject();
  game.sprites[0].costumes[0].dataUrl = big('A');
  game.stage.costumes[0].dataUrl = 'data:image/png;base64,small';
  return game;
}

describe('versions', () => {
  it('keeps each big drawing once, by its content, and puts it back', () => {
    const game = gameWithArt();
    const { lean, blobs } = stripBlobs(game);
    expect(blobs.get(hashText(big('A')))).toBe(big('A'));
    expect(JSON.stringify(lean).length).toBeLessThan(JSON.stringify(game).length / 2);
    // Small data URLs stay where they are.
    expect(lean.stage.costumes[0].dataUrl).toBe('data:image/png;base64,small');
    expect(blobRefs(lean)).toEqual([...blobs.keys()]);
    expect(fillBlobs(lean, blobs)).toEqual(game);
  });

  it('gives the same drawing the same key in every version, and a changed one a new key', () => {
    const a = stripBlobs(gameWithArt());
    const b = stripBlobs(gameWithArt());
    expect([...a.blobs.keys()]).toEqual([...b.blobs.keys()]);
    const changed = gameWithArt();
    changed.sprites[0].costumes[0].dataUrl = big('B');
    expect([...stripBlobs(changed).blobs.keys()]).not.toEqual([...a.blobs.keys()]);
    expect(hashText('ab')).not.toBe(hashText('ba'));
  });

  it("leaves an asset empty, never broken, when its drawing is gone", () => {
    const { lean } = stripBlobs(gameWithArt());
    const back = fillBlobs(lean, new Map());
    expect(back.sprites[0].costumes[0].dataUrl).toBe('');
  });
});
