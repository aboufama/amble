import { expect, it } from 'vitest';
import { dialogueGuide } from '../src/compiler/dialogue';

it('leaves unrelated requests and explicit omissions alone', () => {
  expect(dialogueGuide([undefined, 'race up the hill', 'No dialogue', 'a dog barks', 'remove all speech bubbles', 'a silent game without narration'])).toBe('');
});

it('gives one instruction per request even with multiple speakers or cues', () => {
  const guide = dialogueGuide(['NPC asks you a question']);
  expect(guide).toContain("Keep the author's exact lines");
  expect(guide).toContain('Never add dialogue');
  expect(dialogueGuide(['visual novel', 'Add radio banter', 'two talking birds'])).toBe(guide);
  expect(dialogueGuide(['no narration, just dialogue'])).toBe(guide);
});
