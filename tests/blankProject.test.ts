import { describe, expect, it } from 'vitest';
import { blankProject, isBlankProject } from '../src/project/examples';
import { ideaProject } from '../src/project/idea';
import { migrateProject } from '../src/project/migrate';

describe('an empty project', () => {
  it('is known as one until something is put in it, whatever it is called', () => {
    const p = blankProject();
    expect(isBlankProject(p)).toBe(true);
    expect(isBlankProject({ ...p, title: 'Bologna Boogie' })).toBe(true);
    // As the editor holds it (loaded into the store, its blocks written back).
    expect(isBlankProject(migrateProject(structuredClone(p)))).toBe(true);
    const changed = structuredClone(p);
    changed.sprites[0].name = 'Hero';
    expect(isBlankProject(changed)).toBe(false);
    expect(isBlankProject(ideaProject('hens race karts'))).toBe(false);
  });
});
