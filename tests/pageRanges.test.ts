import { expect, it } from 'vitest';
import { numberedPage, rangePatch } from '../src/compiler/pageRanges';

const source = 'alpha\nbeta\ngamma\n\ndelta\n';
it('targets original coordinates across insertions, replacements and deletion', () => {
  expect(numberedPage(source)).toBe('1|alpha\n2|beta\n3|gamma\n4|\n5|delta\n6|');
  const patch = '@@ REPLACE 5 5\n@@ END\n@@ AFTER 1\nextra\nnew\n@@ END\n@@ REPLACE 2 3\nbe\n@@ END';
  expect(rangePatch(source, patch)).toEqual({ page: 'alpha\nextra\nnew\nbe\n\n' });
});
it.each(['@@ AFTER 99\nnew\n@@ END', '@@ AFTER 0\nnew\n@@ END', '@@ REPLACE 1 9\nremoved\n@@ END',
  '@@ REPLACE 3 2\nremoved\n@@ END', '@@ REPLACE 1 3\n@@ END','@@ AFTER 2\nnext\n@@ END',
  '@@ AFTER 1\n2|broken\n@@ END','@@ AFTER 1\nnever ended', '@@ AFTER 3\nnew\n@@ AFTER 4\n@@ END',
  'unexpected text', '@@ REPLACE 1 6\nnew\n@@ END'])('rejects the whole batch when an edit is unsafe (%s)', bad => {
  const result = rangePatch(source, '@@ AFTER 2\ninsert\n@@ END\n' + bad);
  expect(result.page).toBe(source);
  expect(result.error).toBeTruthy();
});
it('accepts a fully terminated group of nonempty edits without renumbering', () => {
  const group = '@@ AFTER 1\ninsert\n@@ REPLACE 3 3\nnew\n@@ END';
  expect(rangePatch(source, group).page).toBe('alpha\ninsert\nbeta\nnew\n\ndelta\n');
  expect(rangePatch(source, group.slice(0, -6)).page).toBe(source);
  expect(rangePatch(source, group.replace('new', '')).page).toBe(source);
});

it('allows a terminated group between individual edits without permitting implicit deletes', () => {
  const mixed = '@@ REPLACE 1 1\nA\n@@ END\n@@ REPLACE 2 2\nB\n@@ AFTER 3\nC\n@@ END';
  expect(rangePatch(source, mixed).page).toBe('A\nB\ngamma\nC\n\ndelta\n');
  for (const invalid of [mixed.replace('\nB\n', '\n'), mixed.slice(0, -6), mixed.replace('AFTER 3', 'AFTER 82')]) {
    expect(rangePatch(source, invalid).page).toBe(source);
  }
});
