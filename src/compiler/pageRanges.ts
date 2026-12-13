/** Line coordinates refer to the immutable input. Never renumber during a batch or
 * apply a partial/truncated reply. Generated games often put entire systems on one line. */
export const RANGE_RULES = `# Edit format
The page has original line numbers before |. Reply ONLY with independent blocks like these:
@@ REPLACE 21 22
const speed = 2;
@@ END
@@ AFTER 37
function animateClouds(dt) { /* implementation */ }
@@ END
REPLACE first last replaces those complete original lines (both included). A one-line replacement repeats the same number. Empty body deletes. AFTER n inserts below original line n. No line numbers or | in your code. Do not repeat the anchor line for AFTER. Use each location only once. Never overlap blocks or depend on renumbering. No other markup. Use the fewest lines necessary and keep all unrelated code intact. Check each line number against the original, including punctuation and closing braces. Add new systems as named functions with small calls in setup, update, draw and reset. Keep previous features working and reachable unless the latest request specifically supersedes them. Include all needed hooks. No whole-page rewrites.
`;

export function numberedPage(page: string) {
  return page.split('\n').map((line, i) => (i + 1) + '|' + line).join('\n');
}

type Span = { first: number; end: number; body: string[] };
export function rangePatch(page: string, reply: string, visible?: ReadonlySet<number>): { page: string; error?: string } {
  const fail = (error: string) => ({ page, error });
  const rows = page.split('\n');
  const raw = reply.trim().replace(/^\x60{3}(?:html|diff|text|js)?\s*\n([\s\S]*?)\n\x60{3}$/i, '$1').split(/\r?\n/);
  // A zero-length insertion is a no-op, unlike an empty replacement (delete).
  const content = raw.filter((line, i) => !(
    (/^@@ AFTER \d+$/.test(line.trim()) && raw[i + 1]?.trim() === '@@ END') ||
    (line.trim() === '@@ END' && /^@@ AFTER \d+$/.test(raw[i - 1]?.trim() ?? ''))
  ));
  // Some replies group consecutive edits under one END. Only accept a
  // terminated group of nonempty edits. A missing END cannot imply a delete.
  const grouped = content.at(-1)?.trim() === '@@ END' &&
    content.filter(s => /^@@ (?:REPLACE |AFTER )/.test(s.trim())).length > content.filter(s => s.trim() === '@@ END').length;
  const spans: Span[] = [];
  for (let i = 0; i < content.length; i++) {
    const line = content[i].trim();
    if (!line) continue;
    const m = /^@@ (?:REPLACE (\d+) (\d+)|AFTER (\d+))$/.exec(line);
    if (!m) return fail('Unexpected edit header at reply line ' + (i + 1));
    const first = m[3] ? Number(m[3]) : Number(m[1]) - 1;
    const end = Number(m[3] || m[2]);
    if (first < 0 || end > rows.length || end < first || (!m[3] && first === end) || (m[3] && !first)) return fail('Outside the original page at ' + line);
    if (visible) {
      for (let n = m[3] ? first - 1 : first; n < end; n++) {
        if (!visible.has(n)) return fail('Edit targets omitted source at line ' + (n + 1));
      }
    }
    const body: string[] = [];
    while (++i < content.length && content[i].trim() !== '@@ END') {
      if (grouped && /^@@ (?:REPLACE \d+ \d+|AFTER \d+)$/.test(content[i].trim())) {
        if (!body.some(row => row.trim())) return fail('Ambiguous empty block at ' + line);
        i--;
        break;
      }
      if (/^\s*(?:@@ |… omitted lines |\d+\||<{5,}|>{5,}|={5,}\s*$)/.test(content[i])) return fail('Unexpected marker or copied line number in ' + line);
      body.push(content[i]);
    }
    if (grouped && !body.some(row => row.trim())) return fail('Ambiguous empty block at ' + line);
    if (i === content.length) return fail('Unclosed block at ' + line);
    if (first === 0 && end === rows.length && rows.length > 1) return fail('Whole-page replacement');
    spans.push({ first, end, body });
  }
  spans.sort((a, b) => a.first - b.first || a.end - b.end);
  const source: string[] = [];
  let cursor = 0, insertion = -1;
  for (const s of spans) {
    if (s.first < cursor || (s.first === s.end && insertion === s.first)) return fail('Overlapping edits near line ' + (s.first + 1));
    if (s.first === s.end) insertion = s.first;
    for (; cursor < s.first; cursor++) source.push(rows[cursor]);
    for (const line of s.body) source.push(line);
    cursor = s.end;
  }
  if (!spans.length) return fail('Empty edit');
  const changed = source.concat(rows.slice(cursor)).join('\n');
  return changed === page ? fail('No change') : { page: changed };
}
