import { afterEach, describe, expect, it, vi } from 'vitest';
import { compileNeedsRequest, compileProject } from '../src/compiler/compile';
import { DEFAULT_SETTINGS } from '../src/compiler/openai';
import { checkPage, readPage } from '../src/compiler/page';
import { EXAMPLES } from '../src/project/examples';
import type { Project } from '../src/project/types';

/**
 * Home's example game is a page written by hand (scripts/examples/ember-sky-run.html) and shipped
 * built (public/demos/ember-sky-run.amble), so it plays at once and without a model. Run with
 * WRITE_EXAMPLE=1 to build the shipped file again from the page, through the same build a model's
 * page goes through; without it, this checks the two are still the same game.
 */
// (Read through Vite, as the other tests read the demos: this project's tests have no Node types.)
const PAGE = Object.values(import.meta.glob('../scripts/examples/ember-sky-run.html', { query: '?raw', import: 'default', eager: true }) as Record<string, string>)[0];
const SHIPPED_TEXT = Object.values(import.meta.glob('../public/demos/ember-sky-run.amble', { query: '?raw', import: 'default', eager: true }) as Record<string, string>)[0];
const node = globalThis as unknown as { process?: { env: Record<string, string | undefined>; getBuiltinModule?(name: string): { writeFileSync(file: string, text: string): void } } };
const example = EXAMPLES.find((e) => e.id === 'ember-sky-run')!;

afterEach(() => vi.unstubAllGlobals());

describe("Home's 3D example", () => {
  it('is a sound page that says what Amble needs to know about it', () => {
    expect(checkPage(PAGE)).toEqual([]);
    const info = readPage(PAGE);
    expect(info.title).toBe("Ember's Sky Run");
    expect(info.howToPlay.length).toBeGreaterThan(10);
    expect(info.characters.map((c) => c.name)).toEqual(['Ember', 'Ring', 'Star Gem', 'Golden Gate']);
    expect(info.characters.every((c) => c.icon)).toBe(true);
    // Nothing from the network, and the registry of its models for the map.
    expect(PAGE).not.toMatch(/https?:\/\/(?!www\.w3\.org)/);
    expect(PAGE).toContain('window.ambleModels');
  });

  it('is the first example, and ships built from that page', async () => {
    expect(EXAMPLES[0].id).toBe('ember-sky-run');
    let shippedText = SHIPPED_TEXT;
    if (node.process?.env.WRITE_EXAMPLE) {
      const chunk = (content: string) => `data: ${JSON.stringify({ choices: [{ index: 0, delta: { content } }] })}\n\n`;
      vi.stubGlobal(
        'fetch',
        vi.fn(async (url: string) => {
          if (String(url).endsWith('/api/config')) return new Response('{}', { status: 404 });
          return new Response(`${chunk(PAGE)}data: ${JSON.stringify({ choices: [{ index: 0, delta: {}, finish_reason: 'stop' }] })}\n\ndata: [DONE]\n\n`, { status: 200 });
        }),
      );
      const project = example.make();
      const compiled = await compileProject(project, { settings: { ...DEFAULT_SETTINGS, apiKey: 'sk-test' } });
      // (The build keeps the page as written, give or take the white space at its ends.)
      expect(compiled.page?.trim()).toBe(PAGE.trim());
      shippedText = JSON.stringify({ ...project, compiled: { ...compiled, model: 'by hand', createdAt: 1796774400000 } });
      node.process.getBuiltinModule?.('node:fs').writeFileSync('public/demos/ember-sky-run.amble', shippedText);
    }
    const shipped = JSON.parse(shippedText) as Project;
    expect(shipped.compiled?.page?.trim()).toBe(PAGE.trim());
    expect(shipped.title).toBe("Ember's Sky Run");
    expect(shipped.mode).toBe('3d');
    // It plays as it is: opening it asks no model for anything.
    expect(compileNeedsRequest(shipped)).toBe(false);
    expect(shipped.compiled?.sprites.map((s) => s.name)).toEqual(['Ember', 'Ring', 'Star Gem', 'Golden Gate']);
  });
});
