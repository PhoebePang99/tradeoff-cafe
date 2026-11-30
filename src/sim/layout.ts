/**
 * Floor plan and pathfinding. World units are tiles; the interior is
 * 18 wide (x) by 12 deep (y), with the footpath beyond y = 12.
 */

export interface Vec {
  x: number;
  y: number;
}

export const W = 18;
export const D = 12;
export const DOOR = { x0: 7, x1: 8.5, cx: 7.75 };
export const FOOTPATH = { y0: 12, y1: 15.2, x0: -4, x1: 22, lane: 14.1 };
export const EXITS: Vec[] = [
  { x: -3.8, y: 14.1 },
  { x: 21.8, y: 14.1 },
];
export const DOOR_OUT: Vec = { x: DOOR.cx, y: 13.0 };
export const DOOR_IN: Vec = { x: DOOR.cx, y: 11.2 };

export const COUNTER = { x0: 5, x1: 16, y0: 3.55, y1: 4.35 };
export const BACK_BENCH = { x0: 5, x1: 12.2, y0: 0, y1: 0.75 };
export const KITCHEN = { x0: 12.5, x1: 18, y0: 0, y1: 3.5 };

export const REG_STAFF: Vec = { x: 5.5, y: 2.95 };
export const REG_CUST: Vec = { x: 5.5, y: 4.85 };
export const COFFEE_PASS_STAFF: Vec = { x: 11.6, y: 3.1 };
export const COFFEE_PASS_FLOOR: Vec = { x: 11.6, y: 4.85 };
export const MEAL_PASS_STAFF: Vec = { x: 14.6, y: 3.1 };
export const MEAL_PASS_FLOOR: Vec = { x: 14.6, y: 4.85 };

export const BARISTA_SPOTS: Vec[] = [
  { x: 9.5, y: 1.3 },
  { x: 10.45, y: 1.3 },
  { x: 8.55, y: 1.3 },
];
export const COOK_STOVE: Vec[] = [
  { x: 14.6, y: 1.35 },
  { x: 13.6, y: 1.35 },
  { x: 15.2, y: 1.35 },
];
export const COOK_PREP: Vec[] = [
  { x: 16.3, y: 1.35 },
  { x: 16.9, y: 1.9 },
  { x: 15.9, y: 1.9 },
];
export const FOH_SPOTS: Vec[] = [
  { x: 5.5, y: 2.95 },
  { x: 8.6, y: 5.5 },
  { x: 13.6, y: 5.6 },
  { x: 6.8, y: 2.6 },
];

export const QUEUE_CAP = 15;
export function queueSpot(i: number): Vec {
  if (i <= 8) return { x: 5.5, y: REG_CUST.y + i * 0.74 };
  const k = i - 9;
  if (k === 0) return { x: 6.6, y: 11.3 };
  if (k === 1) return { x: DOOR.cx, y: 12.5 };
  return { x: DOOR.cx - 0.9 * (k - 1), y: 13.2 };
}

export const PICKUP_SPOTS: Vec[] = [];
for (let r = 0; r < 2; r++) for (let c = 0; c < 5; c++) PICKUP_SPOTS.push({ x: 10.3 + c * 0.75, y: 5.05 + r * 0.8 });

export interface TableDef {
  id: number;
  cx: number;
  cy: number;
  half: number;
  seats: Vec[];
  serve: Vec;
  outdoor: boolean;
}

function two(id: number, cx: number, cy: number, axis: "x" | "y", serve: Vec, outdoor = false): TableDef {
  const o = 0.78;
  const seats = axis === "y" ? [{ x: cx, y: cy - o }, { x: cx, y: cy + o }] : [{ x: cx - o, y: cy }, { x: cx + o, y: cy }];
  return { id, cx, cy, half: 0.38, seats, serve, outdoor };
}
function four(id: number, cx: number, cy: number): TableDef {
  const o = 0.95;
  return {
    id,
    cx,
    cy,
    half: 0.55,
    seats: [
      { x: cx - o, y: cy },
      { x: cx + o, y: cy },
      { x: cx, y: cy - o },
      { x: cx, y: cy + o },
    ],
    serve: { x: cx - 0.9, y: cy + 0.9 },
    outdoor: false,
  };
}

/** Listed in the order they are switched on as the table count rises. */
export const TABLES: TableDef[] = [
  four(0, 10.3, 8.1),
  two(1, 1.5, 4.7, "y", { x: 2.4, y: 4.7 }),
  two(2, 10.3, 10.7, "x", { x: 10.3, y: 9.9 }),
  two(3, 1.5, 7.5, "y", { x: 2.4, y: 7.5 }),
  four(4, 13.4, 8.1),
  two(5, 13.4, 10.7, "x", { x: 13.4, y: 9.9 }),
  two(6, 1.5, 1.9, "y", { x: 2.4, y: 1.9 }),
  two(7, 1.5, 10.3, "y", { x: 2.4, y: 10.3 }),
  four(8, 16.3, 8.1),
  two(9, 16.3, 10.7, "x", { x: 16.3, y: 9.9 }),
  two(10, 11.6, 13.05, "x", { x: 11.6, y: 13.8 }, true),
  two(11, 14.8, 13.05, "x", { x: 14.8, y: 13.8 }, true),
];
export const MIN_TABLES = 4;
export const MAX_TABLES = TABLES.length;

// ---------------------------------------------------------------- pathfinding

const CELL = 0.5;
const GX0 = -4;
const GY0 = 0;
const GW = 52;
const GH = 32;

export class Nav {
  private blocked = new Uint8Array(GW * GH);
  private cache = new Map<number, Vec[]>();

  constructor(tableCount: number) {
    const rects: [number, number, number, number][] = [
      [COUNTER.x0, 3.5, COUNTER.x1, 4.5],
      [BACK_BENCH.x0, 0, BACK_BENCH.x1, 1],
      [KITCHEN.x0, 0, KITCHEN.x1, 1],
    ];
    for (const t of TABLES.slice(0, tableCount)) rects.push([t.cx - t.half, t.cy - t.half, t.cx + t.half, t.cy + t.half]);
    for (let gy = 0; gy < GH; gy++) {
      for (let gx = 0; gx < GW; gx++) {
        const x = GX0 + (gx + 0.5) * CELL;
        const y = GY0 + (gy + 0.5) * CELL;
        let b = false;
        if (y > 12.5) b = y > FOOTPATH.y1;
        else if (y > 11.5) b = !(x > DOOR.x0 && x < DOOR.x1);
        else b = x < 0.25 || x > W - 0.25 || y < 0.25;
        if (!b) for (const r of rects) if (x > r[0] && x < r[2] && y > r[1] && y < r[3]) b = true;
        this.blocked[gy * GW + gx] = b ? 1 : 0;
      }
    }
  }

  private cellOf(x: number, y: number): number {
    const gx = Math.max(0, Math.min(GW - 1, Math.floor((x - GX0) / CELL)));
    const gy = Math.max(0, Math.min(GH - 1, Math.floor((y - GY0) / CELL)));
    return gy * GW + gx;
  }
  private centre(c: number): Vec {
    return { x: GX0 + ((c % GW) + 0.5) * CELL, y: GY0 + (Math.floor(c / GW) + 0.5) * CELL };
  }
  private nearestFree(c: number): number {
    if (!this.blocked[c]) return c;
    const cx = c % GW;
    const cy = Math.floor(c / GW);
    for (let r = 1; r < 8; r++) {
      let best = -1;
      let bd = 1e9;
      for (let dy = -r; dy <= r; dy++)
        for (let dx = -r; dx <= r; dx++) {
          const x = cx + dx;
          const y = cy + dy;
          if (x < 0 || y < 0 || x >= GW || y >= GH) continue;
          const n = y * GW + x;
          if (this.blocked[n]) continue;
          const d = dx * dx + dy * dy;
          if (d < bd) {
            bd = d;
            best = n;
          }
        }
      if (best >= 0) return best;
    }
    return c;
  }
  private clear(a: Vec, b: Vec): boolean {
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const n = Math.ceil(Math.hypot(dx, dy) / 0.15);
    for (let i = 0; i <= n; i++) {
      const t = n ? i / n : 0;
      if (this.blocked[this.cellOf(a.x + dx * t, a.y + dy * t)]) return false;
    }
    return true;
  }

  /** Smoothed list of points from `from` to `to` (excluding `from`). */
  path(from: Vec, to: Vec): Vec[] {
    const s = this.nearestFree(this.cellOf(from.x, from.y));
    const g = this.nearestFree(this.cellOf(to.x, to.y));
    const key = s * 4096 + g;
    let cells = this.cache.get(key);
    if (!cells) {
      cells = this.astar(s, g);
      if (this.cache.size > 6000) this.cache.clear();
      this.cache.set(key, cells);
    }
    const pts: Vec[] = [from, ...cells, to];
    // string-pull
    const out: Vec[] = [];
    let i = 0;
    while (i < pts.length - 1) {
      let j = pts.length - 1;
      while (j > i + 1 && !this.clear(pts[i], pts[j])) j--;
      out.push(pts[j]);
      i = j;
    }
    return out;
  }

  private astar(s: number, g: number): Vec[] {
    if (s === g) return [];
    const N = GW * GH;
    const gs = new Float32Array(N).fill(1e9);
    const fs = new Float32Array(N).fill(1e9);
    const came = new Int32Array(N).fill(-1);
    const closed = new Uint8Array(N);
    const open: number[] = [s];
    const gx = g % GW;
    const gy = Math.floor(g / GW);
    const h = (c: number) => Math.hypot((c % GW) - gx, Math.floor(c / GW) - gy);
    gs[s] = 0;
    fs[s] = h(s);
    while (open.length) {
      let bi = 0;
      for (let i = 1; i < open.length; i++) if (fs[open[i]] < fs[open[bi]]) bi = i;
      const c = open[bi];
      open[bi] = open[open.length - 1];
      open.pop();
      if (c === g) break;
      if (closed[c]) continue;
      closed[c] = 1;
      const cx = c % GW;
      const cy = Math.floor(c / GW);
      for (let dy = -1; dy <= 1; dy++)
        for (let dx = -1; dx <= 1; dx++) {
          if (!dx && !dy) continue;
          const x = cx + dx;
          const y = cy + dy;
          if (x < 0 || y < 0 || x >= GW || y >= GH) continue;
          const n = y * GW + x;
          if (this.blocked[n] || closed[n]) continue;
          if (dx && dy && (this.blocked[cy * GW + x] || this.blocked[y * GW + cx])) continue;
          const ng = gs[c] + (dx && dy ? 1.4142 : 1);
          if (ng < gs[n]) {
            gs[n] = ng;
            fs[n] = ng + h(n);
            came[n] = c;
            open.push(n);
          }
        }
    }
    const out: Vec[] = [];
    let c = g;
    if (came[c] < 0) return out;
    while (c !== s && c >= 0) {
      out.push(this.centre(c));
      c = came[c];
    }
    return out.reverse();
  }
}
