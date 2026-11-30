/**
 * Where each character sits on the map. The player goes in the middle, the ones it meets around it,
 * the rest further out; then a few hundred steps of a small spring model pull characters that meet
 * together and push every card out of every other's way. The same game always lays out the same way.
 */

export interface LayoutNode {
  name: string;
  /** Names it meets (either way round counts). */
  meets: string[];
}

export interface Placed {
  name: string;
  /** The card's center, in map pixels. */
  x: number;
  y: number;
}

export interface LayoutBox {
  width: number;
  height: number;
  /** A card's size (cards keep this much apart, plus `gap`). */
  cardW: number;
  cardH: number;
  gap?: number;
}

/** A number from 0 to 1 for a name (so a layout never jitters between renders). */
function seeded(name: string, salt: number): number {
  let h = 2166136261 ^ salt;
  for (let i = 0; i < name.length; i++) h = Math.imul(h ^ name.charCodeAt(i), 16777619);
  return ((h >>> 0) % 10007) / 10007;
}

export function layoutMap(nodes: readonly LayoutNode[], box: LayoutBox): Placed[] {
  const n = nodes.length;
  if (!n) return [];
  const gap = box.gap ?? 28;
  const cx = box.width / 2;
  const cy = box.height / 2;
  const names = nodes.map((x) => x.name);
  const edges: Array<[number, number]> = [];
  nodes.forEach((a, i) =>
    a.meets.forEach((who) => {
      const j = names.indexOf(who);
      if (j >= 0 && j !== i && !edges.some(([p, q]) => (p === i && q === j) || (p === j && q === i))) edges.push([i, j]);
    }),
  );
  // Rings by distance from the player (the first character) in meetings.
  const ring = new Array<number>(n).fill(-1);
  ring[0] = 0;
  for (let changed = true; changed; ) {
    changed = false;
    for (const [a, b] of edges) {
      if (ring[a] >= 0 && (ring[b] < 0 || ring[b] > ring[a] + 1)) ((ring[b] = ring[a] + 1), (changed = true));
      if (ring[b] >= 0 && (ring[a] < 0 || ring[a] > ring[b] + 1)) ((ring[a] = ring[b] + 1), (changed = true));
    }
  }
  const deepest = Math.max(1, ...ring);
  for (let i = 0; i < n; i++) if (ring[i] < 0) ring[i] = deepest + 1;
  const rings = Math.max(...ring);
  const rx = Math.max(0, box.width / 2 - box.cardW / 2 - 8);
  const ry = Math.max(0, box.height / 2 - box.cardH / 2 - 8);
  const pos = nodes.map((node, i) => {
    if (i === 0 && n > 1) return { x: cx, y: cy };
    if (n === 1) return { x: cx, y: cy };
    const r = ring[i] / Math.max(1, rings);
    const inRing = nodes.map((_, j) => j).filter((j) => ring[j] === ring[i] && j !== 0);
    const k = inRing.indexOf(i);
    const angle = (k / inRing.length) * Math.PI * 2 + seeded(node.name, ring[i]) * 0.6 - Math.PI / 2;
    return { x: cx + Math.cos(angle) * rx * (0.45 + 0.55 * r), y: cy + Math.sin(angle) * ry * (0.45 + 0.55 * r) };
  });
  const minX = box.cardW / 2 + 4;
  const maxX = box.width - box.cardW / 2 - 4;
  const minY = box.cardH / 2 + 4;
  const maxY = box.height - box.cardH / 2 - 4;
  const want = Math.hypot(box.cardW, box.cardH) + gap;
  for (let step = 0; step < 300; step++) {
    const heat = 1 - step / 300;
    const move = pos.map(() => ({ x: 0, y: 0 }));
    // Characters that meet pull together, to about a card and a gap apart.
    for (const [a, b] of edges) {
      const dx = pos[b].x - pos[a].x;
      const dy = pos[b].y - pos[a].y;
      const d = Math.hypot(dx, dy) || 1;
      const f = ((d - want) / d) * 0.04;
      move[a].x += dx * f;
      move[a].y += dy * f;
      move[b].x -= dx * f;
      move[b].y -= dy * f;
    }
    // Cards never overlap (with a gap): each pair that is too close is pushed apart along the shorter way.
    for (let i = 0; i < n; i++)
      for (let j = i + 1; j < n; j++) {
        const dx = pos[j].x - pos[i].x;
        const dy = pos[j].y - pos[i].y;
        const ox = box.cardW + gap - Math.abs(dx);
        const oy = box.cardH + gap - Math.abs(dy);
        if (ox <= 0 || oy <= 0) continue;
        if (ox / box.cardW < oy / box.cardH) {
          const s = (dx >= 0 ? 1 : -1) * (ox / 2) * 0.5;
          move[i].x -= s || 0.5;
          move[j].x += s || 0.5;
        } else {
          const s = (dy >= 0 ? 1 : -1) * (oy / 2) * 0.5;
          move[i].y -= s || 0.5;
          move[j].y += s || 0.5;
        }
      }
    // A gentle pull to the middle keeps the map together.
    for (let i = 0; i < n; i++) {
      move[i].x += (cx - pos[i].x) * 0.004 * heat;
      move[i].y += (cy - pos[i].y) * 0.004 * heat;
      pos[i].x = Math.min(maxX, Math.max(minX, pos[i].x + move[i].x));
      pos[i].y = Math.min(maxY, Math.max(minY, pos[i].y + move[i].y));
    }
  }
  return nodes.map((node, i) => ({ name: node.name, x: Math.round(pos[i].x), y: Math.round(pos[i].y) }));
}

/** Do any two cards overlap? (For tests, and to know when a map needs to scroll.) */
export function overlaps(placed: readonly Placed[], cardW: number, cardH: number): boolean {
  for (let i = 0; i < placed.length; i++)
    for (let j = i + 1; j < placed.length; j++) if (Math.abs(placed[i].x - placed[j].x) < cardW && Math.abs(placed[i].y - placed[j].y) < cardH) return true;
  return false;
}

export interface GridBox {
  width: number;
  height: number;
  cardW: number;
  cardH: number;
  /** Space between cards, across and down. */
  gapX: number;
  gapY: number;
}

export interface GridNode extends LayoutNode {
  /** The world goes in the top-left corner. */
  world?: boolean;
}

/**
 * The map as a tidy board: cards in a grid, the player in the middle, the characters it meets next to
 * it, the rest next to whoever they meet, the world in the top-left corner. Cards keep their places
 * (`prev`, a name's cell) as others arrive, so a map that fills in while a game is built never jumps.
 * Returns each card's center and the cells it used.
 */
export function gridLayout(nodes: readonly GridNode[], box: GridBox, prev?: ReadonlyMap<string, { col: number; row: number }>): { placed: Placed[]; cells: Map<string, { col: number; row: number }>; height: number } {
  const n = nodes.length;
  const cells = new Map<string, { col: number; row: number }>();
  if (!n) return { placed: [], cells, height: box.height };
  const cellW = box.cardW + box.gapX;
  const cellH = box.cardH + box.gapY;
  const maxCols = Math.max(1, Math.floor((box.width - 16 + box.gapX) / cellW));
  // A compact block, a little roomier than it needs to be, as wide as fits.
  let cols = Math.min(maxCols, Math.max(1, Math.ceil(Math.sqrt(n * 1.6))));
  let rows = Math.ceil(n / cols);
  if (rows * cols - n < 2 && (rows + 1) * cellH - box.gapY <= box.height - 16) rows += 1;
  // Places already taken stay inside the board.
  for (const c of prev?.values() ?? []) {
    cols = Math.min(maxCols, Math.max(cols, c.col + 1));
    rows = Math.max(rows, c.row + 1);
  }
  const names = nodes.map((x) => x.name);
  const neighbours = new Map<string, Set<string>>(names.map((x) => [x, new Set<string>()]));
  for (const a of nodes)
    for (const who of a.meets)
      if (neighbours.has(who) && who !== a.name) {
        neighbours.get(a.name)!.add(who);
        neighbours.get(who)!.add(a.name);
      }
  // The order to place them in: the player, then outwards by meetings, then the rest; the world last.
  const player = nodes.find((x) => !x.world)?.name;
  const order: string[] = [];
  const queue = player ? [player] : [];
  while (queue.length) {
    const name = queue.shift()!;
    if (order.includes(name)) continue;
    order.push(name);
    for (const m of [...neighbours.get(name)!].sort()) if (!order.includes(m) && !nodes.find((x) => x.name === m)?.world) queue.push(m);
  }
  for (const x of nodes) if (!x.world && !order.includes(x.name)) order.push(x.name);
  // The world first, so the top-left corner is its own.
  for (const x of nodes) if (x.world) order.unshift(x.name);

  const taken = new Set<string>();
  const key = (c: { col: number; row: number }) => `${c.col},${c.row}`;
  const centre = { col: Math.floor((cols - 1) / 2), row: Math.floor((rows - 1) / 2) };
  for (const name of order) {
    const was = prev?.get(name);
    if (was && was.col < cols && was.row < rows && !taken.has(key(was))) {
      cells.set(name, was);
      taken.add(key(was));
      continue;
    }
    const world = nodes.find((x) => x.name === name)?.world;
    let best: { col: number; row: number } | null = null;
    let bestScore = Infinity;
    for (;;) {
      for (let row = 0; row < rows; row++)
        for (let col = 0; col < cols; col++) {
          const c = { col, row };
          if (taken.has(key(c))) continue;
          const near = [...neighbours.get(name)!].map((m) => cells.get(m)).filter(Boolean) as Array<{ col: number; row: number }>;
          let score = world ? col + row : near.length ? near.reduce((s, m) => s + Math.abs(m.col - col) + Math.abs(m.row - row), 0) / near.length : Math.abs(centre.col - col) + Math.abs(centre.row - row) * 1.2;
          // Ties go to the cell nearer the middle, then the first in reading order.
          score += (Math.abs(centre.col - col) + Math.abs(centre.row - row)) * 0.01 + (row * cols + col) * 1e-5;
          if (score < bestScore) ((bestScore = score), (best = c));
        }
      if (best) break;
      rows += 1;
    }
    cells.set(name, best!);
    taken.add(key(best!));
  }
  const usedRows = Math.max(...[...cells.values()].map((c) => c.row)) + 1;
  const usedCols = Math.max(...[...cells.values()].map((c) => c.col)) + 1;
  const blockW = usedCols * cellW - box.gapX;
  const blockH = usedRows * cellH - box.gapY;
  const height = Math.max(box.height, blockH + 50);
  const left = Math.max(16, (box.width - blockW) / 2);
  // (18px more at the top: drawings stand up out of their cards.)
  const top = Math.max(34, (height - blockH) / 2);
  const placed = nodes.map((x) => {
    const c = cells.get(x.name)!;
    return { name: x.name, x: Math.round(left + c.col * cellW + box.cardW / 2), y: Math.round(top + c.row * cellH + box.cardH / 2) };
  });
  return { placed, cells, height };
}

/**
 * The part of the straight line between two cards' centers that shows between them (from one card's
 * edge to the other's), and its middle, where its label goes.
 */
export function between(a: Placed, b: Placed, halfW: number, halfH: number): { from: { x: number; y: number }; to: { x: number; y: number }; mid: { x: number; y: number } } {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const out = Math.min(dx ? halfW / Math.abs(dx) : Infinity, dy ? halfH / Math.abs(dy) : Infinity);
  const t0 = Math.min(0.5, out);
  const t1 = Math.max(0.5, 1 - out);
  const at = (t: number) => ({ x: a.x + dx * t, y: a.y + dy * t });
  return { from: at(t0), to: at(t1), mid: at((t0 + t1) / 2) };
}
