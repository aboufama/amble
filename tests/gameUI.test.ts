import { expect, it } from 'vitest';
import { CANVAS_SYSTEM } from '../src/compiler/canvasBuild';
import { UI_WRITING } from '../src/compiler/gameUI';
import { PAGE_SYSTEM, EDIT_SYSTEM } from '../src/compiler/page';
import { ideaProject } from '../src/project/idea';
import { pageBrief, pageWriter } from '../src/compiler/pageBuild';
import { piecesSystemPrompt } from '../src/compiler/prompt';
import { runtimeGuide } from '../src/compiler/quality';

// From the archived 1e98aef checkout. Compare the actual first-write text,
// including whitespace. A change here should be a deliberate product choice.
it('keeps the ordinary demo prompts unchanged across all three engines', async () => {
  expect(pageWriter(['A bunny follows a butterfly through a spring garden'])).toBe(PAGE_SYSTEM);
  const settings = ['just what I say', 'small', 'fill in the gaps', 'go wild', 'grand'] as const;
  const systems = [PAGE_SYSTEM, CANVAS_SYSTEM, ...settings.map(freedom => piecesSystemPrompt('2d', { freedom }))];
  const hashes = await Promise.all(systems.map(async system => {
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(system));
    return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
  }));
  expect(hashes).toEqual([
    "ca7d05b4e585e8004e292f3099fcf7fb90e5ef174a40a3349bcad34b9f05cfb5",
    "7b49dfa8e7362e67d287658caaf16dff7edae371935cb6fdb3d9ad44b57c4d82",
    "ca31933ead3d0f07cae67b109cfdfccd0d6f402276c69466f8e3ccb2f730529f",
    "ff80a44ade154463331eed092e9d2786eb5548554fb3def1a883e1321c94b729",
    "61907193054ab42b2c02bf8c2d0c5c4b947a0bcf93670d8341afbbb15d800c30",
    "0936c3520392bef205cc8da3001f8292ab3307488a4481d978b2745404cadcd3",
    "3bc1e1b94f8dc6b7a1c31f48633d07a2a9ccf40acd1e39a320dd0fbc2cf80be8",
  ]);
});

it('steers a requested menu or dialogue without changing unrelated starts', () => {
  for (const system of [pageWriter(['Create a pause menu']), EDIT_SYSTEM, piecesSystemPrompt('2d', { ui: true })]) {
    expect(system.split(UI_WRITING)).toHaveLength(2);
    expect(system).not.toContain('When writing dialogue');
  }
  expect(pageWriter(['Give the owl two voice lines'])).toContain('When writing dialogue');
  expect(CANVAS_SYSTEM).toContain('Start playing immediately');
  expect(EDIT_SYSTEM).toContain('Preserve existing menu markup');
});

it('gives the requested feature priority and caps optional API descriptions at two', () => {
  expect(runtimeGuide('A dust bunny follows a ball in spring')).toBe('');
  const page = 'import {physics} from "amble/1/rigid"';
  expect(runtimeGuide('fix music', page)).not.toContain('/rig:');
  const help = runtimeGuide('stop feet sliding and add sparks and a smooth camera', page);
  expect(help.match(/amble\/1\/\w+:/g)).toEqual(['amble/1/rig:', 'amble/1/particles:']);
  expect(pageWriter(['Fix foot sliding'])).toContain('twoBone');
});

it('keeps speculative requests independent of title, size labels and generated style text', () => {
  const idea = 'a garden race';
  const project = ideaProject(idea, 0, 'Spring meadow with sparks', '3d');
  project.title = 'The Talking Menu';
  const { rules, requests } = pageBrief(project);
  expect(rules.join(' ')).toContain(project.title);
  expect(pageWriter([idea, ...requests])).toBe(PAGE_SYSTEM);
  expect(pageWriter(['Give me sparks'])).toBe(PAGE_SYSTEM + runtimeGuide('Give me sparks'));
});
