import { describe, expect, it } from 'vitest';
import { cleanNext, cleanNotes, gameMap, mapAfterBuild, meetingsInCode, mergeMap } from '../src/project/gameMap';
import { migrateProject } from '../src/project/migrate';
import { EDITS_SCHEMA, EDITS_STREAM_SCHEMA } from '../src/compiler/schema';
import { LEAN_SCHEMA, leanSchema } from '../src/compiler/lean';
import type { MapNote, Project } from '../src/project/types';
import { between, gridLayout } from '../src/project/mapLayout';

const jelly = Object.values(import.meta.glob('../public/demos/jelly-knight.amble', { query: '?raw', import: 'default', eager: true }) as Record<string, string>)[0];

const fox: MapNote = { name: 'Fox', role: 'chases you', does: ['runs at you'], meets: [{ who: 'Hen', then: 'catches you: -1 life' }] };
const hen: MapNote = { name: 'Hen', role: 'you', does: ['arrows to walk', 'lays eggs'], meets: [{ who: 'Egg', then: 'lays it' }] };

describe('the game map', () => {
  it('tidies what a reply says: short words, a few things each, one note per character', () => {
    const notes = cleanNotes([
      { name: ' Fox ', role: 'chases   you', does: ['a', 'b', 'c', 'd'], meets: [{ who: 'Hen', then: 'catches' }, { who: 'Fox', then: 'itself' }] },
      { name: 'Fox', role: 'again', does: [], meets: [] },
      { name: '', role: 'nobody' },
      'nonsense',
    ]);
    expect(notes).toEqual([{ name: 'Fox', role: 'chases you', does: ['a', 'b', 'c'], meets: [{ who: 'Hen', then: 'catches' }] }]);
    expect(cleanNotes(null)).toEqual([]);
    expect(cleanNotes([{ name: 'Star', role: 'snack', does: [], meets: [{ who: 'Whale: eaten for 1 point', then: '' }] }])[0].meets).toEqual([{ who: 'Whale', then: 'eaten for 1 point' }]);
    expect(cleanNext(['Add a boss.', 'Make it night', 'Add a boss', '', 'Two players', 'Four'])).toEqual(['Add a boss', 'Make it night', 'Two players']);
  });

  it("keeps a quick change's notes beside the others, and drops characters that left", () => {
    const fasterFox = { ...fox, does: ['faster each wave'] };
    expect(mergeMap([fox, hen], [fasterFox], ['Fox', 'Hen', 'Egg'], false)).toEqual([fasterFox, hen]);
    // The hen left the game: its note goes, and so does the fox's meeting with it.
    expect(mergeMap([fox, hen], [], ['Fox'], false)).toEqual([{ ...fox, meets: [] }]);
    // A new game starts its map over.
    expect(mergeMap([fox, hen], [hen], ['Fox', 'Hen', 'Egg'], true)).toEqual([hen]);
  });

  it('keeps the last ideas for the next change until a build has new ones', () => {
    const before = { map: [fox], next: ['Add a boss'] } as never;
    expect(mapAfterBuild(before, { map: [], next: [] }, ['Fox', 'Hen'], false)).toEqual({ map: [fox], next: ['Add a boss'] });
    expect(mapAfterBuild(before, { map: [], next: ['Make it night'] }, ['Fox', 'Hen'], false).next).toEqual(['Make it night']);
    expect(mapAfterBuild(undefined, null, ['Fox'], false)).toEqual({});
  });

  it('reads who meets whom from the code of games built before the map', () => {
    expect(meetingsInCode('if (this.touching("Hen")) this.game.lives--; const f = Fox;', 'Fox', ['Fox', 'Hen', 'Egg', 'Eggplant'])).toEqual(['Hen']);
    expect(meetingsInCode('this.HenHouse = 1', 'Fox', ['Hen'])).toEqual([]);
  });

  it('shows every character of a shipped game, with its drawing', () => {
    const game = migrateProject(JSON.parse(jelly) as Project);
    const map = gameMap(game);
    // The world first (its backdrop), then the cast.
    expect(map[0]).toMatchObject({ world: true, role: 'the world', id: game.stage.id });
    expect(map.slice(1).map((c) => c.name)).toEqual(game.compiled!.sprites.map((s) => s.name));
    expect(map.every((c) => c.picture.startsWith('data:image/'))).toBe(true);
    expect(map.some((c) => c.meets.length > 0)).toBe(true);
  });

  it('asks a new game and a quick change for their map notes (and no suggestions: the ideas are the author\'s)', () => {
    for (const schema of [LEAN_SCHEMA, leanSchema(false, false, true), EDITS_SCHEMA, EDITS_STREAM_SCHEMA]) {
      const req = schema.required as readonly string[];
      expect(req).toContain('map');
      expect(req).not.toContain('next');
      expect(Object.keys(schema.properties)).toContain('map');
    }
    const lean = leanSchema(false, false, true).required as readonly string[];
    expect(lean.indexOf('map')).toBeLessThan(lean.indexOf('sprites'));
  });

  it('lays the map out as a tidy board: the world top-left, the player in the middle, neighbours side by side', () => {
    const box = { width: 900, height: 640, cardW: 184, cardH: 112, gapX: 64, gapY: 48 };
    const nodes = [
      { name: 'Farm', meets: [], world: true },
      { name: 'Hen', meets: ['Egg'] },
      { name: 'Fox', meets: ['Hen'] },
      { name: 'Egg', meets: ['Coop'] },
      { name: 'Coop', meets: [] },
    ];
    const { placed, cells } = gridLayout(nodes, box);
    expect(cells.get('Farm')).toEqual({ col: 0, row: 0 });
    const d = (a: string, b: string) => Math.abs(cells.get(a)!.col - cells.get(b)!.col) + Math.abs(cells.get(a)!.row - cells.get(b)!.row);
    expect(d('Hen', 'Egg')).toBe(1);
    expect(d('Hen', 'Fox')).toBe(1);
    expect(d('Egg', 'Coop')).toBe(1);
    // No two cards share a cell, and every card is on the mat.
    expect(new Set([...cells.values()].map((c) => `${c.col},${c.row}`)).size).toBe(nodes.length);
    for (const p of placed) expect(p.x - 92).toBeGreaterThanOrEqual(0);
    // A card keeps its place when others arrive.
    const later = gridLayout([...nodes, { name: 'Moon', meets: [] }], box, cells);
    for (const n of nodes) expect(later.cells.get(n.name)).toEqual(cells.get(n.name));
    // The same game always lays out the same way.
    expect(gridLayout(nodes, box).placed).toEqual(placed);
  });

  it("puts a line's words in the gap between two cards", () => {
    const seg = between({ name: 'a', x: 100, y: 100 }, { name: 'b', x: 400, y: 100 }, 92, 56);
    expect(seg.from.x).toBeCloseTo(192);
    expect(seg.to.x).toBeCloseTo(308);
    expect(seg.mid).toEqual({ x: 250, y: 100 });
  });
});
