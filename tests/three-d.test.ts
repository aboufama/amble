import { describe, expect, it } from 'vitest';
import { guessMode, ideaProject, worldAsked } from '../src/project/idea';
import { fromLean, LEAN_SCHEMA_3D } from '../src/compiler/lean';
import { piecesSystemPrompt } from '../src/compiler/prompt';
import { migrateProject } from '../src/project/migrate';
import { gameMap } from '../src/project/gameMap';
import { buildRunPackage } from '../src/player/package';

describe('2D or 3D', () => {
  it('guesses from the idea, and the author can always pick', () => {
    expect(guessMode('a 3d first person shooter')).toBe('3d');
    expect(guessMode('explore a floating island on a dragon')).toBe('3d');
    expect(guessMode('kart racing with penguins')).toBe('3d');
    expect(guessMode('a hen brings eggs home')).toBe('2d');
    expect(guessMode('a pixel art platformer in 3d')).toBe('2d');
    const game = ideaProject('a hen brings eggs home', 'go wild', '', '3d');
    expect(game.mode).toBe('3d');
    expect(game.engine3d).toBe(1);
    expect(ideaProject('a hen').mode).toBe('2d');
  });

  it('hears a change that asks for the other kind of world, and nothing less plain than that', () => {
    expect(worldAsked('make it 3D', '2d')).toBe('3d');
    expect(worldAsked('turn this into a three-dimensional game', '2d')).toBe('3d');
    expect(worldAsked('make it first person', '2d')).toBe('3d');
    expect(worldAsked('make the fox faster', '2d')).toBeNull();
    expect(worldAsked('give the hen 3 lives and 3d6 damage', '2d')).toBeNull();
    expect(worldAsked('make it 3D', '3d')).toBeNull();
    expect(worldAsked('make it a 2D side-scroller', '3d')).toBe('2d');
    expect(worldAsked('2D or 3D, you pick', '2d')).toBeNull();
  });

  it('keeps a 3D game 3D when it opens (old Babylon-era 3D still opens as 2D)', () => {
    const game = ideaProject('kart racing', 'go wild', '', '3d');
    expect(migrateProject(game).mode).toBe('3d');
    expect(migrateProject({ ...game, engine3d: undefined }).mode).toBe('2d');
  });
});

describe('a 3D game is written for the 3D engine', () => {
  it('gets the 3D API and directing notes, and 2D keeps its own', () => {
    const three = piecesSystemPrompt('3d', { freedom: 'go wild' });
    expect(three).toContain('# Amble 3D engine API');
    expect(three).toContain('world.preset(name)');
    expect(three).toContain('# Directing a 3D game');
    expect(three).not.toContain('Phaser 3');
    const two = piecesSystemPrompt('2d', { freedom: 'go wild' });
    expect(two).toContain('Phaser 3');
    expect(two).not.toContain('Amble 3D engine');
  });

  it('tells the writer the world is 3D', async () => {
    const { piecesUserPrompt } = await import('../src/compiler/prompt');
    const game = ideaProject('kart racing', 'go wild', '', '3d');
    const text = piecesUserPrompt({ project: game, plans: [], tasks: [] } as never);
    expect(text).toContain('World: 3D');
  });

  it('reads a 3D cast as one model each, with its height and moves, and props as scenery models', () => {
    expect(LEAN_SCHEMA_3D.required).toContain('props');
    const reply = fromLean({
      title: 'Kart Hens',
      howToPlay: 'Arrows to drive',
      cast: [{ name: 'Hen', description: 'A round hen in a red kart.', height: 1.2, moves: ['jump'], x: 0, z: 4, visible: true } as never],
      backdrops: [],
      props: [{ name: 'Tree', looks: 'A round green tree.', size: 4 }],
      sounds: [],
      pieces: [],
      sprites: [{ name: 'Hen', code: 'class Hen extends Sprite {}' }],
      warnings: [],
      questions: [],
    });
    expect(reply.sprites[0]).toMatchObject({ name: 'Hen', x: 0, z: 4, height: 1.2 });
    const model = reply.assets.find((a) => a.target === 'Hen')!;
    expect(model).toMatchObject({ kind: 'costume', name: 'model' });
    expect(model.description).toContain('(about 1.2 m tall) Moves: idle, walk, jump.');
    const prop = reply.assets.find((a) => a.name === 'Tree')!;
    expect(prop).toMatchObject({ target: 'Stage', kind: 'backdrop' });
    expect(prop.description).toContain('scenery, about 4 m tall');
  });

  it("shows a 3D world as a snapshot of it being played (a 2D world keeps its backdrop)", () => {
    const sketch = 'data:image/svg+xml;utf8,<svg/>';
    const snap = 'data:image/jpeg;base64,AAAA';
    const withWorld = (mode: '2d' | '3d') => {
      const game = ideaProject('a hen on a farm', 'go wild', '', mode);
      game.compiled = {
        mode,
        map: [{ name: 'World: Sunny Farm', role: 'the world', does: [], meets: [] }],
        assets: [{ targetId: game.stage.id, kind: 'image', name: 'Tree', dataUrl: sketch }],
        sprites: [],
        code: [],
      } as never;
      return game;
    };
    expect(gameMap(withWorld('3d'), snap)[0]).toMatchObject({ world: true, name: 'Sunny Farm', picture: snap });
    expect(gameMap(withWorld('3d'))[0].picture).toBe(sketch);
    expect(gameMap(withWorld('2d'), snap)[0].picture).toBe(sketch);
  });

  it('stands a prop as tall as the build asked (meters), not as its sketch is wide', () => {
    const game = ideaProject('a hen on a farm', 'go wild', '', '3d');
    const sketch = { kind: 'image', mime: 'image/svg+xml', dataUrl: 'data:image/svg+xml;utf8,<svg/>', width: 128, height: 128, resolution: 1, centerX: 64, centerY: 128, model: 'c g #5aa35a\ncrown ball 0 .5 0 1 1 1 g' };
    game.stage.costumes = [
      { ...sketch, id: 'tree', name: 'Tree', meters: 4 },
      { ...sketch, id: 'rock', name: 'Rock' },
    ] as never;
    const looks = buildRunPackage(game).targets.find((t) => t.kind === 'stage')!.costumes;
    expect(looks[0]).toMatchObject({ kind: 'model', name: 'Tree', height: 4, width: 4 });
    expect(looks[1]).toMatchObject({ kind: 'model', name: 'Rock', height: 1.28 });
  });
});
