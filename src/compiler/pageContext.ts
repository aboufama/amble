import { pageSystems } from './pageSystems';
import { numberedPage } from './pageRanges';

export interface PageContext {
  text: string;
  /** Zero-based line indices in the unchanged input. Absent for a whole page. */
  visible?: ReadonlySet<number>;
}

const stop = new Set('the and for but make with from that have when into other then this more here only where after what every about over should could would still like want need give game player while them each very through without first last keep'.split(' '));
function terms(s: string) {
  return new Set((s.replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase().match(/[\p{L}\d]{3,}/gu) ?? [])
    .map(w => w.length > 4 ? w.replace(/s$/, '') : w).filter(w => !stop.has(w)));
}

/** Keep real line numbers and source order. Prefer whole systems when small,
 * otherwise show the matching code, neighboring declarations and lifecycle hooks.
 * No generated summaries or model call is required to build the view. */
export function pageContext(page: string, request: string, budget = 32_000): PageContext {
  if (page.length <= budget * 1.25) return { text: numberedPage(page) };
  const rows = page.split('\n');
  const words = terms(request);
  const anchors = new Set(Array.from(request.matchAll(/\[line (\d+)\]/g), m => Number(m[1]) - 1));
  const score = rows.map((row, i) => {
    if (anchors.has(i)) return 100;
    if (i < 10 || /^(?:window\.ambleModels|import |<\/?(?:script|body|html)\b)/i.test(row)) return 50;
    if (/^\s*(?:function\s+)?(?:reset|restart|start|finish|update|step|render|draw|animate|init|contact|collide|collision|onCollision|hit|handleCollision)\s*\(|requestAnimationFrame|\.setAnimationLoop\(|addEventListener\(['"]key/.test(row)) return 18;
    const tokens = terms(row.slice(0, 5000));
    let hits = 0;
    for (const word of tokens) if (words.has(word)) hits++;
    if (hits) return 20 + Math.min(9, hits * 2);
    return /^(?:export |async )?(?:class |function |const |let |var )/.test(row) ? 7 : 0;
  });
  if (!score.some(s => (s >= 20 && s < 50) || s === 100) && page.length < 100_000) return { text: numberedPage(page) };

  // Expand deliberately around matched systems. Anchor points alone don't
  // provide enough information to edit a block safely.
  const weights = [...score];
  for (const [i, weight] of score.entries()) {
    if (weight < 18) continue;
    const radius = weight === 50 ? 1 : weight === 18 ? 7 : 12;
    for (let j = Math.max(0, i - radius); j <= Math.min(i + radius, rows.length - 1); j++) {
      const proximity = weight === 50 ? 6 : weight - 5 - Math.abs(j - i);
      weights[j] = Math.max(weights[j], proximity);
    }
  }
  // Supply whole small systems when explicitly targeted, plus a compact
  // interface index even for parts which won't fit in the source window.
  const index: string[] = [];
  let indexSize = 0;
  for (const system of pageSystems(page)) {
    const { first, last, name, methods } = system;
    const matched = [...terms(name)].some(word => words.has(word));
    let direct = 0, length = 0;
    for (let i = first; i <= last; i++) {
      length += rows[i].length + 8;
      if (score[i] === 100 || (score[i] >= 20 && score[i] < 50)) direct++;
    }
    if (matched || direct) {
      weights[first] = Math.max(weights[first], 34);
      weights[last] = Math.max(weights[last], 33);
      if (length <= budget / 3) {
        const rank = matched ? 31 : Math.min(23, 14 + direct * 2);
        for (let i = first; i <= last; i++) weights[i] = Math.max(weights[i], rank);
      }
    }
    const label = name.slice(0, 60) + (methods.length ? '.' + methods.join(',').slice(0, 100) : '') +
      ' [' + (first + 1) + '-' + (last + 1) + ']';
    if (indexSize + label.length + 3 < Math.min(budget * .08, 2200)) {
      index.push(label);
      indexSize += label.length + 3;
    }
  }
  const outline = index.length ? 'System index (reference only): ' + index.join(' / ') + '\n' : '';
  const ranked = rows.map((_, i) => i).sort((a, b) => weights[b] - weights[a] || b - a);
  const visible = new Set<number>();
  // Charge one gap initially, then add a gap when splitting an omitted run
  // and refund it when filling one. Reserve enough digits for either end.
  const gap = ('… omitted lines ' + rows.length + '–' + rows.length + '\n').length;
  let available = budget - gap - outline.length;
  for (const i of ranked) {
    const left = i > 0 && !visible.has(i - 1);
    const right = i + 1 < rows.length && !visible.has(i + 1);
    const cost = rows[i].length + String(i + 1).length + 2 + (Number(left) + Number(right) - 1) * gap;
    if (cost > available) continue;
    visible.add(i);
    available -= cost;
  }
  return renderSelection(rows, visible, outline);
}

/** A single expansion can ask for specific missing lines. Preserve the entire
 * first view. Never truncate a requested line or allow a patch across a gap. */
export function expandSelection(page: string, view: PageContext, request: string): PageContext | undefined {
  if (!view.visible || !/^@@ MORE(?: \d{1,7}-\d{1,7}){1,6}$/.test(request)) return;
  const rows = page.split('\n');
  const selected = new Set(view.visible);
  let remaining = 64_000;
  for (const span of request.slice(8).split(' ')) {
    const [first, last] = span.split('-').map(Number);
    if (first < 1 || last > rows.length || last < first) return;
    for (let i = first - 1; i < last; i++) {
      if (selected.has(i)) continue;
      remaining -= rows[i].length + String(i + 1).length + 2;
      if (remaining < 0) return;
      selected.add(i);
    }
  }
  if (selected.size === view.visible.size) return;
  const outline = view.text.match(/^System index .*?\n/)?.[0] ?? '';
  return renderSelection(rows, selected, outline);
}

function renderSelection(rows: string[], visible: Set<number>, outline: string): PageContext {
  const parts: string[] = [];
  let cursor = 0;
  for (let i = 0; i < rows.length; i++) {
    if (!visible.has(i)) continue;
    if (cursor < i) parts.push('… omitted lines ' + (cursor + 1) + '–' + i);
    parts.push((i + 1) + '|' + rows[i]);
    cursor = i + 1;
  }
  if (cursor < rows.length) parts.push('… omitted lines ' + (cursor + 1) + '–' + rows.length);
  return { text: outline + parts.join('\n'), visible };
}
