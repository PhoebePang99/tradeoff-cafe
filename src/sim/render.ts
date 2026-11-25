/**
 * Isometric canvas renderer for the cafe floor. Pure drawing: reads a CafeSim
 * and paints it. No framework imports.
 */

import type { CafeSim, Customer, Staff, TableState } from "./engine";
import { BACK_BENCH, COUNTER, D, DOOR, FOOTPATH, KITCHEN, W } from "./layout";

export const VIEW = { w: 1130, h: 650 };
const HW = 28;
const HH = 14;
const ZU = 30;
const OX = 600;
const OY = 92;

const INK = "#141412";
const LINE = "rgba(20,20,18,0.62)";
const MARI = "#ffd801";
const MARI_D = "#e2bd00";
const MARI_DD = "#c9a800";
const PAPER = "#fffdf4";
const STEEL = ["#eef0f1", "#c5c9cc", "#a9aeb2"];

type Ctx = CanvasRenderingContext2D;
type P2 = [number, number];
export const iso = (x: number, y: number, z = 0): P2 => [OX + (x - y) * HW, OY + (x + y) * HH - z * ZU];

function poly(c: Ctx, pts: P2[], fill: string | null, stroke: string | null = LINE, lw = 1) {
  c.beginPath();
  c.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) c.lineTo(pts[i][0], pts[i][1]);
  c.closePath();
  if (fill) {
    c.fillStyle = fill;
    c.fill();
  }
  if (stroke) {
    c.strokeStyle = stroke;
    c.lineWidth = lw;
    c.stroke();
  }
}
function quad(c: Ctx, x0: number, y0: number, x1: number, y1: number, z: number, fill: string | null, stroke: string | null = null) {
  poly(c, [iso(x0, y0, z), iso(x1, y0, z), iso(x1, y1, z), iso(x0, y1, z)], fill, stroke);
}
/** Box with top, left-front (y = y1) and right-front (x = x1) faces. */
function box(c: Ctx, x0: number, y0: number, x1: number, y1: number, z0: number, z1: number, cols: string[], stroke: string | null = LINE) {
  poly(c, [iso(x0, y1, z1), iso(x1, y1, z1), iso(x1, y1, z0), iso(x0, y1, z0)], cols[1], stroke);
  poly(c, [iso(x1, y0, z1), iso(x1, y1, z1), iso(x1, y1, z0), iso(x1, y0, z0)], cols[2], stroke);
  poly(c, [iso(x0, y0, z1), iso(x1, y0, z1), iso(x1, y1, z1), iso(x0, y1, z1)], cols[0], stroke);
}
/** A flat mark painted on the wall plane y = 0 (faces the viewer's right). */
function wallY(c: Ctx, x0: number, x1: number, z0: number, z1: number, fill: string, stroke: string | null = LINE) {
  poly(c, [iso(x0, 0, z1), iso(x1, 0, z1), iso(x1, 0, z0), iso(x0, 0, z0)], fill, stroke);
}
function wallX(c: Ctx, y0: number, y1: number, z0: number, z1: number, fill: string, stroke: string | null = LINE) {
  poly(c, [iso(0, y0, z1), iso(0, y1, z1), iso(0, y1, z0), iso(0, y0, z0)], fill, stroke);
}

// ------------------------------------------------------------- static layer

function drawStatic(c: Ctx) {
  // road, kerb, footpath
  quad(c, FOOTPATH.x0, 15.5, FOOTPATH.x1, 17.4, 0, "#5b5955");
  c.setLineDash([14, 12]);
  c.strokeStyle = "rgba(255,246,210,0.55)";
  c.lineWidth = 2;
  c.beginPath();
  c.moveTo(...iso(FOOTPATH.x0, 16.7));
  c.lineTo(...iso(FOOTPATH.x1, 16.7));
  c.stroke();
  c.setLineDash([]);
  quad(c, FOOTPATH.x0, 15.2, FOOTPATH.x1, 15.5, 0, "#a8a498");
  quad(c, FOOTPATH.x0, D, FOOTPATH.x1, 15.2, 0, "#ddd8c8");
  quad(c, FOOTPATH.x0, 0, 0, D, 0, "#d3cebd"); // neighbour's frontage
  quad(c, W, 0, FOOTPATH.x1, D, 0, "#d3cebd");
  c.strokeStyle = "rgba(20,20,18,0.10)";
  c.lineWidth = 1;
  c.beginPath();
  for (let x = FOOTPATH.x0; x <= FOOTPATH.x1; x += 1) {
    c.moveTo(...iso(x, D));
    c.lineTo(...iso(x, 15.2));
  }
  for (const y of [13.07, 14.13]) {
    c.moveTo(...iso(FOOTPATH.x0, y));
    c.lineTo(...iso(FOOTPATH.x1, y));
  }
  c.stroke();

  // timber floor: planks run along x
  for (let y = 0; y < D; y++) {
    for (let x = 0; x < W; x++) {
      const kitchen = x >= KITCHEN.x0 - 0.5 && y < 4;
      if (kitchen) quad(c, x, y, x + 1, y + 1, 0, (x + y) % 2 ? "#f3efe2" : "#dcd7c6");
      else quad(c, x, y, x + 1, y + 1, 0, (x * 3 + y * 5) % 4 === 0 ? "#e6c38a" : (x + y * 2) % 3 === 0 ? "#ecca93" : "#e9c68d");
    }
  }
  c.strokeStyle = "rgba(120,80,30,0.20)";
  c.beginPath();
  for (let y = 0; y <= D; y += 0.5) {
    const xe = y < 4 ? KITCHEN.x0 - 0.5 : W;
    c.moveTo(...iso(0, y));
    c.lineTo(...iso(xe, y));
  }
  for (let y = 0; y < D; y += 0.5)
    for (let x = ((y * 2) % 3) * 0.9 + 0.6; x < (y < 4 ? KITCHEN.x0 - 0.5 : W); x += 2.7) {
      c.moveTo(...iso(x, y));
      c.lineTo(...iso(x, y + 0.5));
    }
  c.stroke();
  // service zone mat behind the counter
  quad(c, COUNTER.x0, 2.3, KITCHEN.x0 - 0.5, 3.55, 0, "rgba(20,20,18,0.16)");
  // doormat
  quad(c, DOOR.x0 + 0.1, 11.15, DOOR.x1 - 0.1, 11.9, 0, MARI, LINE);
  poly(c, [iso(0, 0), iso(W, 0), iso(W, D), iso(0, D)], null, INK, 1.5);

  // left wall (x = 0) with shopfront windows
  const WH = 2.5;
  wallX(c, 0, D, 0, WH, "#f3e8bf", INK);
  wallX(c, 0, D, 0, 0.14, INK, null);
  wallX(c, 0, D, 1.02, 1.1, MARI_D, null);
  for (const y0 of [1.0, 4.6, 8.2]) {
    wallX(c, y0, y0 + 2.6, 1.25, 2.2, "#cfe6e6", INK);
    wallX(c, y0 + 1.27, y0 + 1.33, 1.25, 2.2, INK, null);
    c.fillStyle = "rgba(255,255,255,0.55)";
    poly(c, [iso(0, y0 + 0.3, 2.1), iso(0, y0 + 0.7, 2.1), iso(0, y0 + 0.2, 1.35), iso(0, y0 - 0.0 + 0.05, 1.5)], "rgba(255,255,255,0.5)", null);
  }
  // back wall (y = 0)
  wallY(c, 0, W, 0, WH, "#fff7da", INK);
  wallY(c, 0, W, 0, 0.14, INK, null);
  wallY(c, 0, KITCHEN.x0 - 0.5, 1.02, 1.1, MARI, null);
  // kitchen splashback tiles
  wallY(c, KITCHEN.x0 - 0.5, W, 0.14, 1.7, "#f6f4ec", LINE);
  c.strokeStyle = "rgba(20,20,18,0.12)";
  c.beginPath();
  for (let z = 0.4; z < 1.7; z += 0.26) {
    c.moveTo(...iso(KITCHEN.x0 - 0.5, 0, z));
    c.lineTo(...iso(W, 0, z));
  }
  for (let x = KITCHEN.x0; x < W; x += 0.5) {
    c.moveTo(...iso(x, 0, 0.14));
    c.lineTo(...iso(x, 0, 1.7));
  }
  c.stroke();
  // range hood
  wallY(c, 13.7, 15.5, 1.75, 2.2, STEEL[1], INK);
  // menu board
  wallY(c, 5.6, 9.4, 1.5, 2.36, INK, INK);
  c.strokeStyle = "rgba(255,246,210,0.85)";
  c.lineWidth = 1.4;
  c.beginPath();
  for (let col = 0; col < 3; col++)
    for (let r = 0; r < 5; r++) {
      const x0 = 5.85 + col * 1.2;
      const z = 2.22 - r * 0.14;
      c.moveTo(...iso(x0, 0, z));
      c.lineTo(...iso(x0 + (r === 0 ? 0.55 : 0.75), 0, z));
      c.moveTo(...iso(x0 + 0.88, 0, z));
      c.lineTo(...iso(x0 + 1.0, 0, z));
    }
  c.stroke();
  c.strokeStyle = MARI;
  c.lineWidth = 2;
  c.beginPath();
  for (let col = 0; col < 3; col++) {
    c.moveTo(...iso(5.85 + col * 1.2, 0, 2.22));
    c.lineTo(...iso(6.4 + col * 1.2, 0, 2.22));
  }
  c.stroke();
  // shelves with cups
  for (const z of [1.45, 1.95]) {
    wallY(c, 10, 12, z, z + 0.06, "#a66a2c", LINE);
    for (let x = 10.15; x < 11.9; x += 0.28) wallY(c, x, x + 0.16, z + 0.06, z + 0.24, x * 10 % 3 < 1 ? MARI : PAPER, LINE);
  }
  // framed print on the dining wall
  wallY(c, 1.3, 3.3, 1.35, 2.2, PAPER, INK);
  c.fillStyle = MARI;
  const [fx, fy] = iso(2.3, 0, 1.8);
  c.beginPath();
  c.ellipse(fx, fy, 13, 13, 0, 0, Math.PI * 2);
  c.fill();
  c.strokeStyle = INK;
  c.lineWidth = 1;
  c.stroke();
  // wall caps
  c.strokeStyle = INK;
  c.lineWidth = 3;
  c.beginPath();
  c.moveTo(...iso(0, D, WH));
  c.lineTo(...iso(0, 0, WH));
  c.lineTo(...iso(W, 0, WH));
  c.stroke();
}

// ------------------------------------------------------------------ people

interface PawnOpt {
  body: string;
  head: string;
  apron?: string;
  hat?: boolean;
  star?: boolean;
  seated?: boolean;
  bob?: number;
  alpha?: number;
  cup?: boolean;
  tray?: boolean;
  mood?: string | null;
  ring?: number | null;
  small?: boolean;
}

function pawn(c: Ctx, x: number, y: number, o: PawnOpt) {
  const [sx, sy0] = iso(x, y);
  const sc = o.small ? 0.9 : 1;
  c.save();
  if (o.alpha !== undefined && o.alpha < 1) c.globalAlpha = Math.max(0, o.alpha);
  // shadow
  c.fillStyle = "rgba(20,20,18,0.20)";
  c.beginPath();
  c.ellipse(sx, sy0, 9.5 * sc, 4.6 * sc, 0, 0, Math.PI * 2);
  c.fill();
  const sy = sy0 - (o.seated ? 5 : 0) - (o.bob ?? 0);
  const h = (o.seated ? 15 : 20) * sc;
  const w = 15 * sc;
  c.lineWidth = 1.25;
  c.strokeStyle = INK;
  // body
  c.beginPath();
  c.roundRect(sx - w / 2, sy - h, w, h + 1, [7 * sc, 7 * sc, 4.5, 4.5]);
  c.fillStyle = o.body;
  c.fill();
  c.stroke();
  if (o.apron) {
    c.beginPath();
    c.roundRect(sx - w / 2 + 3, sy - h + 7, w - 6, h - 8, [1.5, 1.5, 3, 3]);
    c.fillStyle = o.apron;
    c.fill();
    c.lineWidth = 0.9;
    c.stroke();
    c.lineWidth = 1.25;
  }
  // head
  const hy = sy - h - 4.6 * sc;
  c.beginPath();
  c.arc(sx, hy, 6.3 * sc, 0, Math.PI * 2);
  c.fillStyle = o.head;
  c.fill();
  c.stroke();
  if (o.hat) {
    c.beginPath();
    c.roundRect(sx - 5.5, hy - 12.5, 11, 8.5, [4, 4, 1, 1]);
    c.fillStyle = "#ffffff";
    c.fill();
    c.stroke();
  }
  if (o.star) {
    c.fillStyle = INK;
    c.font = "bold 9px sans-serif";
    c.textAlign = "center";
    c.textBaseline = "middle";
    c.fillText("★", sx, hy + 0.5);
  }
  if (o.cup || o.tray) {
    const cx = sx + w / 2 + 1;
    const cy = sy - h * 0.55;
    if (o.tray) {
      c.fillStyle = INK;
      c.fillRect(cx - 3, cy + 3, 11, 1.8);
    }
    c.beginPath();
    c.roundRect(cx, cy - 3, 5, 6.5, 1.2);
    c.fillStyle = "#fff";
    c.fill();
    c.lineWidth = 1;
    c.stroke();
  }
  if (o.mood) {
    c.beginPath();
    c.arc(sx, hy - (o.hat ? 18 : 11.5), 3.2, 0, Math.PI * 2);
    c.fillStyle = o.mood;
    c.fill();
    c.lineWidth = 1;
    c.stroke();
  }
  if (o.ring != null) {
    const ry = hy - (o.hat ? 19 : 13);
    c.lineWidth = 3.4;
    c.strokeStyle = INK;
    c.beginPath();
    c.arc(sx, ry, 5, 0, Math.PI * 2);
    c.stroke();
    c.lineWidth = 2.2;
    c.strokeStyle = "#fff6d2";
    c.beginPath();
    c.arc(sx, ry, 5, 0, Math.PI * 2);
    c.stroke();
    c.strokeStyle = MARI_DD;
    c.beginPath();
    c.arc(sx, ry, 5, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * Math.max(0.04, Math.min(1, o.ring)));
    c.stroke();
  }
  c.restore();
}

const CUST = {
  takeaway: { body: ["#2f9e8f", "#33a797", "#2a9486", "#38a999"], head: "#bfe8e0" },
  dinein: { body: ["#e8573a", "#ee6044", "#de4f33", "#f06a4f"], head: "#ffd3c7" },
};
export const LEGEND = {
  takeaway: CUST.takeaway.body[0],
  dinein: CUST.dinein.body[0],
  good: "#3aa655",
  warn: "#f2a100",
  bad: "#d92b2b",
};

function moodOf(c: Customer, t: number): string | null {
  if (c.state !== "queue" && c.state !== "ordering" && c.state !== "waitPickup" && c.state !== "seated" && c.state !== "toTable") return null;
  const w = (t - c.tJoin) / 60;
  const k = c.kind === "dinein" && c.state !== "queue" ? 2 : 1;
  return w < 3.5 * k ? LEGEND.good : w < 7 * k ? LEGEND.warn : LEGEND.bad;
}

const OFFS = [
  [0, 0],
  [0.34, 0.3],
  [-0.32, 0.34],
  [0.05, 0.62],
];

function fade(x: number) {
  return Math.min(1, (x - FOOTPATH.x0 - 0.2) / 1.6, (FOOTPATH.x1 - 0.2 - x) / 1.6);
}

function bubble(c: Ctx, x: number, y: number, kind: string) {
  const [sx, sy] = iso(x, y);
  const bx = sx + 7;
  const by = sy - 52;
  c.save();
  c.beginPath();
  c.roundRect(bx, by, 20, 17, 6);
  c.fillStyle = kind === "balk" ? "#ffe3de" : "#ffffff";
  c.fill();
  c.strokeStyle = INK;
  c.lineWidth = 1.1;
  c.stroke();
  c.beginPath();
  c.moveTo(bx + 4, by + 16.5);
  c.lineTo(bx + 1, by + 21);
  c.lineTo(bx + 9, by + 16.5);
  c.fillStyle = kind === "balk" ? "#ffe3de" : "#ffffff";
  c.fill();
  c.stroke();
  c.textAlign = "center";
  c.textBaseline = "middle";
  const mx = bx + 10;
  const my = by + 8.5;
  if (kind === "order") {
    c.fillStyle = INK;
    c.beginPath();
    c.roundRect(mx - 4.5, my - 3.5, 7, 7.5, [1, 1, 3, 3]);
    c.fill();
    c.beginPath();
    c.arc(mx + 3.2, my, 2.3, -Math.PI / 2, Math.PI / 2);
    c.lineWidth = 1.3;
    c.stroke();
  } else {
    c.font = "bold 12px sans-serif";
    c.fillStyle = kind === "balk" || kind === "sad" ? LEGEND.bad : kind === "happy" ? "#e8573a" : INK;
    c.fillText(kind === "balk" ? "✕" : kind === "happy" ? "♥" : kind === "sad" ? "☹" : "…", mx, my + 0.5);
  }
  c.restore();
}

// ------------------------------------------------------------------- scene

interface Drawable {
  key: number;
  draw: () => void;
}

function tableDrawables(c: Ctx, tb: TableState, out: Drawable[], sim: CafeSim) {
  const { cx, cy, half, seats } = tb.def;
  for (const s of seats)
    out.push({
      key: s.x + s.y - 0.02,
      draw: () => {
        box(c, s.x - 0.21, s.y - 0.21, s.x + 0.21, s.y + 0.21, 0.26, 0.32, ["#2b2b28", "#1b1b19", "#101010"], null);
        box(c, s.x - 0.04, s.y - 0.04, s.x + 0.04, s.y + 0.04, 0, 0.26, ["#1b1b19", "#1b1b19", "#101010"], null);
      },
    });
  out.push({
    key: cx + cy,
    draw: () => {
      box(c, cx - 0.07, cy - 0.07, cx + 0.07, cy + 0.07, 0, 0.5, [INK, "#2b2b28", INK], null);
      box(c, cx - half, cy - half, cx + half, cy + half, 0.5, 0.58, [PAPER, "#e6dfc6", "#d4ccb0"]);
      const used = tb.state === "dirty" || (tb.state === "taken" && tb.served);
      if (used) {
        const n = tb.state === "dirty" ? Math.min(3, seats.length) : Math.min(seats.length, tb.party?.size ?? 1);
        for (let i = 0; i < n; i++) {
          const s = seats[i];
          const px = cx + (s.x - cx) * 0.32 + (tb.state === "dirty" ? 0.08 * (i - 1) : 0);
          const py = cy + (s.y - cy) * 0.32;
          const [ax, ay] = iso(px, py, 0.58);
          const meal = tb.party ? tb.party.order.meal > i : i % 2 === 0;
          c.beginPath();
          c.ellipse(ax, ay, meal ? 6 : 3.4, meal ? 3 : 1.7, 0, 0, Math.PI * 2);
          c.fillStyle = tb.state === "dirty" ? "#d9d2bd" : "#ffffff";
          c.fill();
          c.strokeStyle = LINE;
          c.lineWidth = 1;
          c.stroke();
          if (meal && tb.state !== "dirty") {
            c.beginPath();
            c.ellipse(ax, ay - 0.5, 3, 1.5, 0, 0, Math.PI * 2);
            c.fillStyle = MARI_D;
            c.fill();
          }
        }
      }
      if (tb.state === "dirty") {
        const [ax, ay] = iso(cx, cy, 0.58);
        c.font = "bold 9px sans-serif";
        c.textAlign = "center";
        c.fillStyle = "rgba(20,20,18,0.55)";
        c.fillText("~", ax + 6, ay - 5 + Math.sin(sim.t / 20) * 1.2);
      }
    },
  });
}

function plant(c: Ctx, x: number, y: number, s = 1) {
  box(c, x - 0.2, y - 0.2, x + 0.2, y + 0.2, 0, 0.36, ["#c96f4a", "#c96f4a", "#a8573a"]);
  const [sx, sy] = iso(x, y, 0.36);
  c.strokeStyle = INK;
  c.lineWidth = 1;
  for (const [dx, dy, r, col] of [[-6, -9, 8, "#3f8f4f"], [6, -11, 9, "#4a9c58"], [0, -19, 9, "#57aa62"], [-4, -27, 6, "#4a9c58"]] as [number, number, number, string][]) {
    c.beginPath();
    c.arc(sx + dx * s, sy + dy * s, r * s, 0, Math.PI * 2);
    c.fillStyle = col;
    c.fill();
    c.stroke();
  }
}

function steam(c: Ctx, x: number, y: number, z: number, t: number) {
  const [sx, sy] = iso(x, y, z);
  c.save();
  for (let i = 0; i < 3; i++) {
    const p = ((t / 9 + i / 3) % 1 + 1) % 1;
    c.globalAlpha = 0.5 * (1 - p);
    c.fillStyle = "#ffffff";
    c.beginPath();
    c.arc(sx + Math.sin(p * 5 + i) * 3, sy - p * 18, 2.5 + p * 3.5, 0, Math.PI * 2);
    c.fill();
  }
  c.restore();
}

function cupsOn(c: Ctx, x0: number, y: number, z: number, n: number, plate: boolean) {
  for (let i = 0; i < n; i++) {
    const [sx, sy] = iso(x0 + (i % 4) * 0.2, y + Math.floor(i / 4) * 0.22, z);
    c.strokeStyle = INK;
    c.lineWidth = 1;
    if (plate) {
      c.beginPath();
      c.ellipse(sx, sy, 6.5, 3.2, 0, 0, Math.PI * 2);
      c.fillStyle = "#fff";
      c.fill();
      c.stroke();
      c.beginPath();
      c.ellipse(sx, sy - 0.6, 3.4, 1.7, 0, 0, Math.PI * 2);
      c.fillStyle = MARI_D;
      c.fill();
    } else {
      c.beginPath();
      c.roundRect(sx - 2.6, sy - 7, 5.2, 7.5, 1.2);
      c.fillStyle = "#fff";
      c.fill();
      c.stroke();
      c.fillStyle = INK;
      c.fillRect(sx - 2.6, sy - 7.6, 5.2, 1.6);
    }
  }
}

function buildScene(c: Ctx, sim: CafeSim, wall: number): Drawable[] {
  const out: Drawable[] = [];
  const cz = 0.8;
  const three = sim.cfg.machineGroups === 3;
  const readyCoffee = sim.coffeeTickets.reduce((a, tk) => a + (tk.ready && !tk.delivered ? tk.total : 0), 0);
  const readyMeals = sim.mealTickets.reduce((a, tk) => a + (tk.ready && !tk.delivered ? tk.total : 0), 0);

  // counter, one tile at a time so people sort correctly around it
  for (let x = COUNTER.x0; x < COUNTER.x1; x++) {
    const steel = x >= 13;
    const seg = x - COUNTER.x0;
    out.push({
      key: x + 0.5 + 3.95,
      draw: () => {
        box(c, x, COUNTER.y0, x + 1, COUNTER.y1, 0, cz, steel ? [STEEL[0], STEEL[1], STEEL[2]] : [PAPER, MARI, MARI_D]);
        if (!steel) {
          // tile joints on the counter face
          c.strokeStyle = "rgba(20,20,18,0.18)";
          c.lineWidth = 1;
          c.beginPath();
          for (const z of [0.27, 0.54]) {
            c.moveTo(...iso(x, COUNTER.y1, z));
            c.lineTo(...iso(x + 1, COUNTER.y1, z));
          }
          c.moveTo(...iso(x + 0.5, COUNTER.y1, 0));
          c.lineTo(...iso(x + 0.5, COUNTER.y1, cz));
          c.stroke();
        }
        const y0 = COUNTER.y0 + 0.12;
        const y1 = COUNTER.y1 - 0.12;
        if (seg === 0) {
          // register
          box(c, x + 0.3, y0 + 0.1, x + 0.72, y1 - 0.1, cz, cz + 0.1, ["#2b2b28", INK, INK], null);
          poly(c, [iso(x + 0.34, y1 - 0.2, cz + 0.45), iso(x + 0.7, y1 - 0.2, cz + 0.45), iso(x + 0.7, y1 - 0.12, cz + 0.1), iso(x + 0.34, y1 - 0.12, cz + 0.1)], "#2b2b28", INK);
          poly(c, [iso(x + 0.38, y1 - 0.19, cz + 0.41), iso(x + 0.66, y1 - 0.19, cz + 0.41), iso(x + 0.66, y1 - 0.13, cz + 0.15), iso(x + 0.38, y1 - 0.13, cz + 0.15)], sim.registerBy ? MARI : "#8fd0c6", null);
        } else if (seg === 1 || seg === 2) {
          // pastry case
          const frac = sim.cfg.pastryStock ? sim.pastryLeft / sim.cfg.pastryStock : 0;
          const per = 6;
          const show = Math.round(frac * per * 2);
          const n = seg === 1 ? Math.min(per, show) : Math.max(0, show - per);
          box(c, x + (seg === 1 ? 0.1 : 0), y0, x + (seg === 2 ? 0.9 : 1), y1, cz, cz + 0.05, ["#fff", "#e6dfc6", "#d4ccb0"], null);
          for (let i = 0; i < n; i++) {
            const [px, py] = iso(x + 0.22 + (i % 3) * 0.27, y0 + 0.18 + Math.floor(i / 3) * 0.26, cz + 0.07);
            c.beginPath();
            c.ellipse(px, py, 5, 2.8, 0, 0, Math.PI * 2);
            c.fillStyle = i % 2 ? "#d9913b" : "#c77a2a";
            c.fill();
            c.strokeStyle = LINE;
            c.lineWidth = 0.8;
            c.stroke();
          }
          c.save();
          c.globalAlpha = 0.34;
          box(c, x + (seg === 1 ? 0.1 : 0), y0, x + (seg === 2 ? 0.9 : 1), y1, cz + 0.05, cz + 0.5, ["#dff3f1", "#c8e8e4", "#b3ddd8"], null);
          c.restore();
          c.strokeStyle = LINE;
          c.lineWidth = 1;
          poly(c, [iso(x + (seg === 1 ? 0.1 : 0), y1, cz + 0.5), iso(x + (seg === 2 ? 0.9 : 1), y1, cz + 0.5), iso(x + (seg === 2 ? 0.9 : 1), y1, cz + 0.05), iso(x + (seg === 1 ? 0.1 : 0), y1, cz + 0.05)], null, LINE);
          poly(c, [iso(x + (seg === 1 ? 0.1 : 0), y0, cz + 0.5), iso(x + (seg === 2 ? 0.9 : 1), y0, cz + 0.5), iso(x + (seg === 2 ? 0.9 : 1), y1, cz + 0.5), iso(x + (seg === 1 ? 0.1 : 0), y1, cz + 0.5)], null, LINE);
        } else if (seg === 4) {
          // takeaway cups and lids
          for (let k = 0; k < 3; k++) box(c, x + 0.2 + k * 0.24, y0 + 0.15, x + 0.36 + k * 0.24, y0 + 0.31, cz, cz + 0.3 - k * 0.07, ["#fff", "#e6dfc6", "#d4ccb0"], LINE);
        } else if (seg === 6) {
          box(c, x + 0.12, y0 + 0.05, x + 0.95, y1 - 0.05, cz, cz + 0.04, ["#2b2b28", INK, INK], null);
          cupsOn(c, x + 0.25, y0 + 0.22, cz + 0.04, Math.min(8, readyCoffee), false);
        } else if (seg === 7) {
          // water station & flowers
          box(c, x + 0.35, y0 + 0.2, x + 0.6, y1 - 0.25, cz, cz + 0.32, ["#dff3f1", "#c8e8e4", "#b3ddd8"], LINE);
          const [fx, fy] = iso(x + 0.75, y1 - 0.2, cz + 0.2);
          c.fillStyle = "#e8573a";
          c.beginPath();
          c.arc(fx, fy - 6, 3, 0, 7);
          c.arc(fx + 4, fy - 3, 2.6, 0, 7);
          c.fill();
        } else if (seg === 9 || seg === 10) {
          // heated pass
          if (seg === 9) cupsOn(c, x + 0.2, y0 + 0.2, cz, Math.min(8, readyMeals), true);
          box(c, x, y0 + 0.2, x + (seg === 10 ? 0.7 : 1), y0 + 0.34, cz + 0.62, cz + 0.68, [STEEL[1], STEEL[2], STEEL[2]], LINE);
          if (seg === 9) for (const px of [x + 0.05, x + 1.6]) box(c, px, y0 + 0.24, px + 0.05, y0 + 0.3, cz, cz + 0.62, [STEEL[2], STEEL[2], STEEL[2]], null);
        }
      },
    });
  }

  // back bench behind the baristas
  for (let x = BACK_BENCH.x0; x < BACK_BENCH.x1 - 0.5; x++)
    out.push({
      key: x + 0.5 + 0.38,
      draw: () => {
        box(c, x, 0.02, Math.min(x + 1, 12), BACK_BENCH.y1, 0, 0.9, ["#c98f4e", "#2b2b28", "#1b1b19"]);
        const i = x - BACK_BENCH.x0;
        if (i === 1) box(c, x + 0.2, 0.15, x + 0.8, 0.6, 0.9, 0.96, [STEEL[0], STEEL[1], STEEL[2]], LINE); // sink
        if (i === 0 || i === 6) for (let k = 0; k < 3; k++) box(c, x + 0.15 + k * 0.26, 0.2, x + 0.33 + k * 0.26, 0.42, 0.9, 1.12 + (k % 2) * 0.1, k % 2 ? [MARI, MARI_D, MARI_DD] : ["#fff", "#e6dfc6", "#d4ccb0"], LINE);
        // espresso machine: one tile per group head, so each barista has a spot
        const busy = (n: number) => !!sim.stations[n] && sim.stations[n]!.state === "work";
        if (i === 3) {
          if (three) machine(c, x + 0.1, x + 1, 0.1, 0.7, 0.9, busy(2), sim.t + 5);
          else {
            box(c, x + 0.5, 0.15, x + 0.82, 0.5, 0.9, 1.22, ["#2b2b28", INK, INK], null); // grinder
            box(c, x + 0.56, 0.2, x + 0.76, 0.44, 1.22, 1.48, ["#c98f4e", "#a8703a", "#8d5c2e"], LINE);
          }
        }
        if (i === 4) machine(c, x + (three ? 0 : 0.1), x + 1, 0.1, 0.7, 0.9, busy(0), sim.t);
        if (i === 5) machine(c, x, x + 0.9, 0.1, 0.7, 0.9, busy(1), sim.t + 3);
      },
    });

  // kitchen line
  const cooking = sim.staff.some((s) => s.role === "kitchen" && s.state === "work" && s.task?.step === 4);
  out.push({ key: 13.1 + 0.4, draw: () => box(c, 12.55, 0.02, 13.7, 0.8, 0, 0.9, [STEEL[0], STEEL[1], STEEL[2]]) });
  out.push({
    key: 14.6 + 0.4,
    draw: () => {
      box(c, 13.8, 0.02, 15.4, 0.82, 0, 0.9, ["#3a3a37", STEEL[1], STEEL[2]]);
      for (const [bx, by] of [[14.2, 0.25], [15.0, 0.25], [14.2, 0.6], [15.0, 0.6]]) {
        const [sx, sy] = iso(bx, by, 0.9);
        c.beginPath();
        c.ellipse(sx, sy, 7, 3.5, 0, 0, Math.PI * 2);
        c.fillStyle = cooking && bx < 14.5 ? "#ff8a3d" : "#1b1b19";
        c.fill();
        c.strokeStyle = "#77777a";
        c.lineWidth = 1;
        c.stroke();
      }
      if (cooking) {
        const [sx, sy] = iso(14.2, 0.42, 0.93);
        c.beginPath();
        c.ellipse(sx, sy, 9, 4.5, 0, 0, Math.PI * 2);
        c.fillStyle = "#2b2b28";
        c.fill();
        steam(c, 14.2, 0.42, 1.0, sim.t);
      }
    },
  });
  out.push({
    key: 16.3 + 0.4,
    draw: () => {
      box(c, 15.5, 0.02, 17.05, 0.82, 0, 0.9, [STEEL[0], STEEL[1], STEEL[2]]);
      box(c, 15.8, 0.2, 16.6, 0.62, 0.9, 0.94, ["#f3e8bf", "#d9cfa5", "#c9be92"], LINE);
    },
  });
  out.push({ key: 17.5 + 0.4, draw: () => box(c, 17.1, 0.02, 17.95, 0.82, 0, 1.95, [STEEL[0], STEEL[1], STEEL[2]]) });

  // tables
  for (const tb of sim.tables) tableDrawables(c, tb, out, sim);

  // plants and sign
  out.push({ key: 0.6 + 11.3, draw: () => plant(c, 0.6, 11.3) });
  out.push({ key: 17.3 + 5.4, draw: () => plant(c, 17.35, 5.3, 0.9) });
  out.push({ key: 4.1 + 0.6, draw: () => plant(c, 4.1, 0.6, 1.1) });
  const open = sim.phase === "open";
  out.push({
    key: 9.4 + 12.75,
    draw: () => {
      const a = iso(9.1, 12.75, 0);
      const b = iso(9.75, 12.75, 0);
      const t1 = iso(9.1, 12.6, 0.85);
      const t2 = iso(9.75, 12.6, 0.85);
      poly(c, [t1, t2, b, a], open ? MARI : INK, INK, 1.2);
      c.save();
      c.font = "800 8px sans-serif";
      c.textAlign = "center";
      c.fillStyle = open ? INK : "#fff6d2";
      const mx = (a[0] + t2[0]) / 2;
      const my = (a[1] + t2[1]) / 2;
      c.translate(mx, my);
      c.transform(1, 0.5, 0, 1, 0, 0);
      c.fillText(open ? "OPEN" : "SHUT", 0, 2);
      c.restore();
    },
  });
  // street trees
  for (const tx of [1.2, 19.2])
    out.push({
      key: tx + 15.0,
      draw: () => {
        quad(c, tx - 0.4, 14.55, tx + 0.4, 15.15, 0, "#6f6a5c", LINE);
        box(c, tx - 0.07, 14.8, tx + 0.07, 14.94, 0, 1.5, ["#7a5230", "#7a5230", "#5e3e22"], null);
        const [sx, sy] = iso(tx, 14.87, 1.5);
        c.strokeStyle = INK;
        c.lineWidth = 1;
        for (const [dx, dy, r, col] of [[-13, -4, 15, "#3f8f4f"], [13, -6, 16, "#4a9c58"], [0, -20, 18, "#57aa62"]] as [number, number, number, string][]) {
          c.beginPath();
          c.arc(sx + dx, sy + dy, r, 0, Math.PI * 2);
          c.fillStyle = col;
          c.fill();
          c.stroke();
        }
      },
    });

  // shopfront: low wall with glass, per tile
  for (let x = 0; x < W; x += 0.5) {
    if (x >= DOOR.x0 && x < DOOR.x1) continue;
    out.push({
      key: x + 0.25 + 12.0,
      draw: () => {
        box(c, x, 11.9, x + 0.5, 12.05, 0, 0.42, ["#fff7da", "#f3e8bf", "#e2d6a8"], null);
        c.save();
        c.globalAlpha = wall;
        poly(c, [iso(x, 12.05, 1.9), iso(x + 0.5, 12.05, 1.9), iso(x + 0.5, 12.05, 0.42), iso(x, 12.05, 0.42)], "rgba(190,226,226,0.3)", null);
        c.restore();
        c.strokeStyle = INK;
        c.lineWidth = 1.2;
        c.beginPath();
        c.moveTo(...iso(x, 12.05, 0.42));
        c.lineTo(...iso(x + 0.5, 12.05, 0.42));
        c.moveTo(...iso(x, 12.05, 0));
        c.lineTo(...iso(x + 0.5, 12.05, 0));
        c.stroke();
        if (x % 3 === 0 || x + 0.5 === DOOR.x0 || x === DOOR.x1) {
          const px = x + 0.5 === DOOR.x0 ? x + 0.5 : x;
          c.lineWidth = 2;
          c.beginPath();
          c.moveTo(...iso(px, 12.05, 0));
          c.lineTo(...iso(px, 12.05, 1.9));
          c.stroke();
        }
      },
    });
  }
  for (let y = 0; y < D; y += 0.5)
    out.push({
      key: 18.0 + y + 0.25,
      draw: () => {
        box(c, 17.95, y, 18.1, y + 0.5, 0, 0.42, ["#fff7da", "#f3e8bf", "#e2d6a8"], null);
        c.strokeStyle = INK;
        c.lineWidth = 1.2;
        c.beginPath();
        c.moveTo(...iso(18.1, y, 0.42));
        c.lineTo(...iso(18.1, y + 0.5, 0.42));
        c.moveTo(...iso(18.1, y, 0));
        c.lineTo(...iso(18.1, y + 0.5, 0));
        c.stroke();
      },
    });

  // staff
  for (const s of sim.staff) out.push({ key: s.x + s.y, draw: () => drawStaff(c, s, sim) });

  // customers
  for (const cu of sim.customers) {
    const pal = CUST[cu.kind];
    const passing = cu.state === "passing";
    const body = passing ? "#c3beb0" : pal.body[cu.tint];
    const head = passing ? "#e4e0d4" : pal.head;
    const seated = (cu.state === "seated" || cu.state === "eating") && cu.table;
    const mood = moodOf(cu, sim.t);
    for (let i = 0; i < cu.size; i++) {
      let x: number;
      let y: number;
      if (seated) {
        const st = cu.table!.def.seats[i] ?? cu.table!.def.seats[0];
        x = st.x;
        y = st.y;
      } else if ((cu.state === "collecting" || cu.state === "returning") && i > 0 && cu.table) {
        const st = cu.table.def.seats[i];
        x = st.x;
        y = st.y;
      } else {
        x = cu.x + OFFS[i][0] * (cu.state === "queue" || cu.state === "ordering" ? 0.8 : 1);
        y = cu.y + OFFS[i][1];
      }
      const still = seated || ((cu.state === "collecting" || cu.state === "returning") && i > 0);
      out.push({
        key: x + y + 0.03,
        draw: () =>
          pawn(c, x, y, {
            body,
            head,
            seated: !!still,
            bob: cu.moving && !still ? Math.abs(Math.sin(cu.walked * 5 + i * 1.3)) * 2.2 : 0,
            alpha: passing ? 0.75 * fade(x) : fade(x),
            cup: cu.hasCup && i === 0,
            mood: i === 0 ? mood : null,
            small: passing,
          }),
      });
    }
  }
  return out;
}

function machine(c: Ctx, x0: number, x1: number, y0: number, y1: number, cz: number, busy: boolean, t: number) {
  box(c, x0, y0, x1, y1 - 0.1, cz + 0.12, cz + 0.52, [STEEL[0], "#2b2b28", "#1b1b19"]);
  box(c, x0, y0, x1, y1 - 0.02, cz, cz + 0.12, [STEEL[1], STEEL[1], STEEL[2]], LINE);
  // marigold badge strip on the customer side
  poly(c, [iso(x0, y1 - 0.1, cz + 0.44), iso(x1, y1 - 0.1, cz + 0.44), iso(x1, y1 - 0.1, cz + 0.34), iso(x0, y1 - 0.1, cz + 0.34)], MARI, null);
  cupsOn(c, x0 + 0.2, y0 + 0.15, cz + 0.52, 3, false);
  if (busy) steam(c, (x0 + x1) / 2, y0 + 0.1, cz + 0.6, t);
}

function drawStaff(c: Ctx, s: Staff, sim: CafeSim) {
  const working = s.state === "work";
  const ring = working && s.workEnd > s.workStart ? (sim.t - s.workStart) / (s.workEnd - s.workStart) : null;
  const base: PawnOpt = s.isOwner
    ? { body: MARI, head: "#fff1d6", apron: INK, star: true }
    : s.role === "barista"
      ? { body: "#1e1e1c", head: "#fff1d6", apron: MARI }
      : s.role === "foh"
        ? { body: "#1e1e1c", head: "#fff1d6", apron: "#ffffff" }
        : { body: "#ffffff", head: "#fff1d6", hat: true };
  pawn(c, s.x, s.y, {
    ...base,
    bob: s.moving ? Math.abs(Math.sin(s.walked * 5)) * 2.2 : working ? Math.sin(sim.t / 2.5 + s.id) * 0.8 : 0,
    alpha: fade(s.x),
    tray: s.carrying,
    ring,
  });
}

// --------------------------------------------------------------- entry point

let staticCanvas: HTMLCanvasElement | null = null;
let staticScale = 0;

export function render(c: Ctx, sim: CafeSim, scale: number) {
  if (!staticCanvas || staticScale !== scale) {
    staticCanvas = document.createElement("canvas");
    staticCanvas.width = Math.ceil(VIEW.w * scale);
    staticCanvas.height = Math.ceil(VIEW.h * scale);
    staticScale = scale;
    const sc = staticCanvas.getContext("2d")!;
    sc.scale(scale, scale);
    drawStatic(sc);
  }
  c.setTransform(1, 0, 0, 1, 0, 0);
  c.clearRect(0, 0, c.canvas.width, c.canvas.height);
  c.drawImage(staticCanvas, 0, 0);
  c.setTransform(scale, 0, 0, scale, 0, 0);
  c.lineJoin = "round";

  const scene = buildScene(c, sim, 1);
  scene.sort((a, b) => a.key - b.key);
  for (const d of scene) d.draw();

  // speech bubbles and floating takings sit above everything
  for (const cu of sim.customers) if (cu.bubble && cu.state !== "passing") bubble(c, cu.x, cu.y, cu.bubble.kind);
  c.textAlign = "center";
  c.textBaseline = "alphabetic";
  c.font = "700 12px ui-monospace, Menlo, monospace";
  for (const f of sim.fx) {
    const p = (sim.t - f.t0) / 70;
    const [sx, sy] = iso(f.x, f.y, 1.5 + p * 0.9);
    c.globalAlpha = Math.max(0, 1 - p * p);
    c.lineWidth = 3;
    c.strokeStyle = "#fffdf4";
    c.strokeText(f.text, sx, sy);
    c.fillStyle = "#17703a";
    c.fillText(f.text, sx, sy);
  }
  c.globalAlpha = 1;

  // light: cool early, warm late
  const h = sim.t / 3600;
  const early = Math.max(0, 1 - (h - 5) / 2.2);
  const late = Math.max(0, (h - 15.2) / 3);
  if (early > 0.01) {
    c.fillStyle = `rgba(60,80,150,${0.16 * Math.min(1, early)})`;
    c.fillRect(0, 0, VIEW.w, VIEW.h);
  } else if (late > 0.01) {
    c.fillStyle = `rgba(255,140,40,${0.13 * Math.min(1, late)})`;
    c.fillRect(0, 0, VIEW.w, VIEW.h);
  }
}

/** Who is under the pointer, in view coordinates. */
export function pick(sim: CafeSim, vx: number, vy: number): { kind: "staff"; s: Staff } | { kind: "cust"; c: Customer } | null {
  let best: { kind: "staff"; s: Staff } | { kind: "cust"; c: Customer } | null = null;
  let bd = 20 * 20;
  for (const s of sim.staff) {
    const [sx, sy] = iso(s.x, s.y);
    const d = (sx - vx) ** 2 + (sy - 14 - vy) ** 2;
    if (d < bd) {
      bd = d;
      best = { kind: "staff", s };
    }
  }
  for (const cu of sim.customers) {
    if (cu.state === "passing") continue;
    const seat = (cu.state === "seated" || cu.state === "eating") && cu.table ? cu.table.def.seats[0] : cu;
    const [sx, sy] = iso(seat.x, seat.y);
    const d = (sx - vx) ** 2 + (sy - 14 - vy) ** 2;
    if (d < bd) {
      bd = d;
      best = { kind: "cust", c: cu };
    }
  }
  return best;
}
