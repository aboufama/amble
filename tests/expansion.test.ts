import { expect, it } from 'vitest';
import { expansionChoices, expansions, readExpansion } from '../src/compiler/expansion';
import { declineExpansion, declinedExpansion } from '../src/project/expansions';

it('respects scope, existing progress and explicit requests', () => {
  const past = ['a puzzle', 'heavier tiles'];
  expect(expansionChoices([], ['improve'])).toEqual([]);
  expect(expansionChoices(past, ['make it better'])).toEqual([]);
  expect(expansionChoices(past, ['I can picture a journey beyond here'])).toEqual(['JOURNEY']);
  expect(expansionChoices([...past, 'night', 'snow'], ['make it better'])).toEqual(['JOURNEY']);
  expect(expansionChoices([...past, 'night', 'snow'], ['do not add levels'])).toEqual([]);
  expect(expansionChoices([...past, 'only one level', 'snow'], ['make it better'])).toEqual([]);
  expect(expansionChoices(past, [expansions.JOURNEY.wish])).toEqual([]);
  expect(expansionChoices([...past, expansions.JOURNEY.wish], ['revisit with a better ending'])).toEqual(['SELECT']);
  expect(expansionChoices([...past, expansions.SELECT.wish], ['revisit with a better ending'])).toEqual([]);
});
it('limits recommendations to an allowed action on the final line', () => {
  expect(readExpansion('patch\n@@ OFFER SHOP', ['JOURNEY'])).toEqual({ text: 'patch', offer: undefined });
  expect(readExpansion('patch\n@@ OFFER SELECT', ['JOURNEY'])).toEqual({ text: 'patch', offer: undefined });
  expect(readExpansion('patch\n@@ OFFER JOURNEY\nmore', ['JOURNEY']).offer).toBeUndefined();
  expect(readExpansion('patch\n@@ OFFER NONE', ['JOURNEY']).text).toBe('patch');
  expect(readExpansion('patch\n@@ OFFER JOURNEY\n', ['JOURNEY']).offer).toBe('JOURNEY');
});
it('declines only this proposal for this project', () => {
  declineExpansion('one', 'JOURNEY');
  expect(declinedExpansion('one', 'JOURNEY')).toBe(true);
  expect(declinedExpansion('two', 'JOURNEY')).toBe(false);
  expect(declinedExpansion('one', 'SELECT')).toBe(false);
});
