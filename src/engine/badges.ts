import { STAGE_HEIGHT, STAGE_WIDTH } from '../player/protocol';

export interface BadgeBox { x: number; y: number; w: number; h: number }
interface Span { at: number; size: number }

/** Spread only overlapping neighbours, sharing the correction until one
 * reaches an edge. Keep already spaced labels and authored layers intact. */
function separate<T extends Span>(items: T[], limit: number, conflict?: (a: T, b: T) => boolean) {
  items.sort((a, b) => (a.at + a.size / 2) - (b.at + b.size / 2));
  // Moving a touching pair can put one of them onto its other neighbour.
  // Bound the passes for layouts that cannot physically fit on the stage.
  for (let pass = 0; pass < items.length + 3; pass++) {
    let changed = false;
    for (let j = 1; j < items.length; j++) {
      for (let i = j - 1; i >= (conflict ? 0 : j - 1); i--) {
        const a = items[i], b = items[j];
        const overlap = a.at + a.size - b.at;
        if (overlap <= 0 || (conflict && !conflict(a, b))) continue;
        const shift = overlap + 3;
        const right = Math.max(0, limit - 4 - b.size - b.at);
        const left = Math.min(Math.max(0, a.at - 4), Math.max(shift / 2, shift - right));
        a.at -= left;
        b.at += Math.min(right, shift - left);
        changed = true;
      }
    }
    if (!changed) break;
  }
}

/** ui.text is positioned by anchors, but its themed font and padding
 * determine its rendered width. Resolve collisions in stage pixels. */
export function badgeOffsets(boxes: BadgeBox[]) {
  const offsets = boxes.map(() => ({ x: 0, y: 0 }));
  if (boxes.length < 2 || boxes.length > 32) return offsets;
  const rows = new Map<number, number[]>();
  for (const [i, box] of boxes.entries()) {
    const key = Math.round(box.y + box.h / 2);
    const row = rows.get(key) ?? [];
    row.push(i);
    rows.set(key, row);
  }
  for (const row of rows.values()) {
    if (row.length < 2) continue;
    const items = row.map(i => ({ i, at: boxes[i].x, size: boxes[i].w }));
    if (items.reduce((sum, a) => sum + a.size + 3, 0) > STAGE_WIDTH - 5) continue;
    const centers = items.map(a => Math.round(a.at + a.size / 2));
    if (new Set(centers).size !== items.length) continue;
    separate(items, STAGE_WIDTH);
    for (const item of items) offsets[item.i].x = item.at - boxes[item.i].x;
  }
  // A second row may use the same horizontal space. Keep labels in a
  // row level, even if only one pair would have clipped vertically.
  const bands = [...rows.values()].map(row => {
    const at = Math.min(...row.map(i => boxes[i].y));
    return { row, at, original: at, size: Math.max(...row.map(i => boxes[i].y + boxes[i].h)) - at };
  });
  separate(bands, STAGE_HEIGHT, (a, b) => Math.abs(b.original - a.original) >= 4 &&
    a.row.some(j => b.row.some(k => {
      const d = boxes[j].x + offsets[j].x - boxes[k].x - offsets[k].x;
      return d < boxes[k].w && -d < boxes[j].w;
    })));
  for (const band of bands) for (const i of band.row) offsets[i].y = band.at - band.original;
  return offsets;
}
