/**
 * Procedural materials for the cafe model. Every texture is painted onto a
 * canvas at start-up, so the scene needs no image files and no network.
 */

import * as THREE from "three";

function rand(seed: number) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type Paint = (c: CanvasRenderingContext2D, s: number, r: () => number) => void;

function tex(size: number, seed: number, paint: Paint, colour = true): THREE.CanvasTexture {
  const cv = document.createElement("canvas");
  cv.width = cv.height = size;
  const c = cv.getContext("2d")!;
  paint(c, size, rand(seed));
  const t = new THREE.CanvasTexture(cv);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  if (colour) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function shade(hex: string, k: number): string {
  const n = parseInt(hex.slice(1), 16);
  const f = (v: number) => Math.max(0, Math.min(255, Math.round(v * k)));
  return `rgb(${f(n >> 16)},${f((n >> 8) & 255)},${f(n & 255)})`;
}

function speckle(c: CanvasRenderingContext2D, s: number, r: () => number, n: number, alpha: number) {
  for (let i = 0; i < n; i++) {
    const v = r() < 0.5 ? 0 : 255;
    c.fillStyle = `rgba(${v},${v},${v},${r() * alpha})`;
    const d = 1 + r() * 2.5;
    c.fillRect(r() * s, r() * s, d, d);
  }
}

/** Timber boards running along u. `rows` boards across the tile. */
const timber = (base: string, rows: number, vary: number): Paint => (c, s, r) => {
  const h = s / rows;
  for (let i = 0; i < rows; i++) {
    let x = -r() * s * 0.5;
    while (x < s) {
      const w = s * (0.45 + r() * 0.5);
      c.fillStyle = shade(base, 1 - vary / 2 + r() * vary);
      c.fillRect(x, i * h, w, h);
      // grain
      for (let g = 0; g < 14; g++) {
        c.fillStyle = `rgba(70,45,20,${0.02 + r() * 0.05})`;
        c.fillRect(x + r() * w, i * h + r() * h, w * (0.2 + r() * 0.5), 1);
      }
      c.fillStyle = "rgba(60,40,20,0.28)";
      c.fillRect(x + w - 1, i * h, 1.5, h);
      x += w;
    }
    c.fillStyle = "rgba(60,40,20,0.30)";
    c.fillRect(0, i * h, s, 1.5);
  }
};

const concrete = (base: string, panels: boolean): Paint => (c, s, r) => {
  c.fillStyle = base;
  c.fillRect(0, 0, s, s);
  for (let i = 0; i < 60; i++) {
    const g = c.createRadialGradient(r() * s, r() * s, 0, r() * s, r() * s, s * (0.1 + r() * 0.25));
    const v = r() < 0.5 ? 255 : 0;
    g.addColorStop(0, `rgba(${v},${v},${v},${0.03 + r() * 0.04})`);
    g.addColorStop(1, `rgba(${v},${v},${v},0)`);
    c.fillStyle = g;
    c.fillRect(0, 0, s, s);
  }
  speckle(c, s, r, 5000, 0.07);
  if (panels) {
    // formwork joints and tie holes, one panel per tile
    c.fillStyle = "rgba(40,36,30,0.16)";
    c.fillRect(0, 0, s, 2);
    c.fillRect(0, 0, 2, s);
    c.fillRect(0, s / 2, s, 1.5);
    for (const [u, v] of [[0.25, 0.25], [0.75, 0.25], [0.25, 0.75], [0.75, 0.75]]) {
      c.fillStyle = "rgba(40,36,30,0.30)";
      c.beginPath();
      c.arc(u * s, v * s, s * 0.012, 0, Math.PI * 2);
      c.fill();
    }
  }
};

const brick: Paint = (c, s, r) => {
  c.fillStyle = "#cbbcab";
  c.fillRect(0, 0, s, s);
  const rows = 12;
  const h = s / rows;
  const w = s / 4;
  for (let j = 0; j < rows; j++)
    for (let i = -1; i < 5; i++) {
      const x = i * w + (j % 2 ? w / 2 : 0);
      c.fillStyle = shade(["#a8705a", "#9c6650", "#b17a62", "#a36b56", "#94604d"][Math.floor(r() * 5)], 0.94 + r() * 0.14);
      c.fillRect(x + 2, j * h + 2, w - 4, h - 4);
    }
  speckle(c, s, r, 3500, 0.08);
};

const grid = (base: string, n: number, joint: string, lw: number, noise: number): Paint => (c, s, r) => {
  c.fillStyle = base;
  c.fillRect(0, 0, s, s);
  const d = s / n;
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      c.fillStyle = `rgba(${r() < 0.5 ? "0,0,0" : "255,255,255"},${r() * noise})`;
      c.fillRect(i * d, j * d, d, d);
    }
  speckle(c, s, r, 2500, 0.05);
  c.fillStyle = joint;
  for (let i = 0; i <= n; i++) {
    c.fillRect(i * d - lw / 2, 0, lw, s);
    c.fillRect(0, i * d - lw / 2, s, lw);
  }
};

const asphalt: Paint = (c, s, r) => {
  c.fillStyle = "#8f8d89";
  c.fillRect(0, 0, s, s);
  speckle(c, s, r, 14000, 0.16);
};

function label(text: string, bg: string, fg: string): THREE.CanvasTexture {
  const cv = document.createElement("canvas");
  cv.width = 256;
  cv.height = 320;
  const c = cv.getContext("2d")!;
  c.fillStyle = bg;
  c.fillRect(0, 0, 256, 320);
  c.strokeStyle = fg;
  c.lineWidth = 5;
  c.strokeRect(18, 18, 220, 284);
  c.fillStyle = fg;
  c.textAlign = "center";
  c.textBaseline = "middle";
  c.font = "600 30px system-ui, sans-serif";
  c.fillText("COFFEE", 128, 110);
  c.font = "700 62px system-ui, sans-serif";
  c.fillText(text, 128, 190);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function menuBoard(): THREE.CanvasTexture {
  const cv = document.createElement("canvas");
  cv.width = 1024;
  cv.height = 232;
  const c = cv.getContext("2d")!;
  c.fillStyle = "#2b2a28";
  c.fillRect(0, 0, 1024, 232);
  const cols = [
    ["COFFEE", "Flat white", "Long black", "Cappuccino", "Piccolo"],
    ["COLD", "Iced latte", "Cold brew", "Fresh juice", "Kombucha"],
    ["KITCHEN", "Eggs on toast", "Avocado, feta", "Granola bowl", "Toastie"],
  ];
  cols.forEach((col, i) => {
    const x = 50 + i * 330;
    col.forEach((line, j) => {
      c.fillStyle = j === 0 ? "#f1ede4" : "rgba(241,237,228,0.78)";
      c.font = j === 0 ? "700 26px system-ui, sans-serif" : "400 22px system-ui, sans-serif";
      c.fillText(line, x, 52 + j * 40);
      if (j > 0) {
        c.fillStyle = "rgba(241,237,228,0.35)";
        c.fillRect(x + 200, 46 + j * 40, 60, 2);
      }
    });
    c.fillStyle = "#7fa489";
    c.fillRect(x, 64, 70, 3);
  });
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

const std = (o: THREE.MeshStandardMaterialParameters) => new THREE.MeshStandardMaterial(o);

export const BRAND_GREEN = "#4c7a5c";

function build() {
  const oakFloorT = tex(1024, 11, timber("#d6c1a2", 12, 0.08));
  const oakT = tex(512, 12, timber("#cdb08a", 4, 0.07));
  const walnutT = tex(512, 13, timber("#7a5a40", 4, 0.14));
  const concT = tex(1024, 14, concrete("#c2beb6", true));
  const concPlainT = tex(512, 15, concrete("#cdc9c1", false));
  const brickT = tex(1024, 16, brick);
  const paverT = tex(512, 17, grid("#d6d3cc", 2, "rgba(60,56,50,0.22)", 3, 0.035));
  const tileT = tex(512, 18, grid("#f1efe9", 6, "rgba(90,88,84,0.30)", 3, 0.02));
  const kitchenT = tex(512, 19, grid("#cfcdc6", 4, "rgba(60,58,54,0.22)", 3, 0.04));
  const asphaltT = tex(512, 20, asphalt);

  return {
    oakFloor: std({ map: oakFloorT, roughness: 0.62 }),
    oak: std({ map: oakT, roughness: 0.55 }),
    walnut: std({ map: walnutT, roughness: 0.6 }),
    concrete: std({ map: concT, roughness: 0.92 }),
    concretePlain: std({ map: concPlainT, roughness: 0.95 }),
    brick: std({ map: brickT, roughness: 0.9 }),
    paver: std({ map: paverT, roughness: 0.95, transparent: true, vertexColors: true }),
    asphalt: std({ map: asphaltT, roughness: 1, transparent: true, vertexColors: true }),
    kerb: std({ color: "#bdbab3", roughness: 0.95, transparent: true, vertexColors: true }),
    tile: std({ map: tileT, roughness: 0.25 }),
    kitchenFloor: std({ map: kitchenT, roughness: 0.5 }),
    steel: std({ color: "#c9cbca", metalness: 0.92, roughness: 0.32 }),
    steelBrushed: std({ color: "#b4b7b6", metalness: 0.85, roughness: 0.5 }),
    blackSteel: std({ color: "#2a2927", metalness: 0.55, roughness: 0.5 }),
    stone: std({ color: "#45423e", roughness: 0.38, metalness: 0.05 }),
    rubber: std({ color: "#3b3936", roughness: 1 }),
    coir: std({ color: "#8c7f69", roughness: 1 }),
    glass: new THREE.MeshPhysicalMaterial({ color: "#dfeceb", roughness: 0.04, metalness: 0, transparent: true, opacity: 0.16, depthWrite: false, side: THREE.DoubleSide }),
    ceramic: std({ color: "#f3f1ec", roughness: 0.35 }),
    ceramicUsed: std({ color: "#d3cdbf", roughness: 0.6 }),
    lid: std({ color: "#33312e", roughness: 0.6 }),
    pastry: std({ color: "#c28a45", roughness: 0.75 }),
    pastryDark: std({ color: "#a86f33", roughness: 0.75 }),
    food: std({ color: "#c9a04a", roughness: 0.8 }),
    paper: std({ color: "#f0ece3", roughness: 0.9 }),
    clay: std({ color: "#b9806a", roughness: 0.85 }),
    linen: std({ color: "#d9cdb8", roughness: 0.9 }),
    pot: std({ color: "#55524d", roughness: 0.9 }),
    leaf: [std({ color: "#5f7f5c", roughness: 0.9 }), std({ color: "#6d8c68", roughness: 0.9 }), std({ color: "#7c9a76", roughness: 0.9 })],
    bark: std({ color: "#6b5544", roughness: 1 }),
    green: std({ color: BRAND_GREEN, roughness: 0.7 }),
    menu: std({ map: menuBoard(), roughness: 0.9 }),
    screen: std({ color: "#1d1f1e", emissive: "#9fc7ae", emissiveIntensity: 0.55, roughness: 0.3 }),
    burnerOff: std({ color: "#1d1c1b", roughness: 0.6 }),
    burnerOn: std({ color: "#3a1c10", emissive: "#ff7a2e", emissiveIntensity: 2.2 }),
    bulb: std({ color: "#fff3dc", emissive: "#ffd9a0", emissiveIntensity: 3 }),
    signOpen: std({ map: label("OPEN", "#2f2d2a", "#f1ede4"), roughness: 0.9 }),
    signShut: std({ map: label("CLOSED", "#d9d5cc", "#5d5a55"), roughness: 0.9 }),
    steam: new THREE.MeshBasicMaterial({ color: "#ffffff", transparent: true, opacity: 0.35, depthWrite: false }),
    hit: new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false }),
  };
}

export type Mats = ReturnType<typeof build>;
let cache: Mats | null = null;
export function mats(): Mats {
  return (cache ??= build());
}

/** How many world units one repeat of a material's texture covers. */
export const TEX_SIZE = new Map<keyof Mats, number>([
  ["oakFloor", 3.2],
  ["oak", 1.6],
  ["walnut", 1.6],
  ["concrete", 2.7],
  ["concretePlain", 3],
  ["brick", 1.56],
  ["paver", 2],
  ["tile", 1.2],
  ["kitchenFloor", 2],
  ["asphalt", 3],
]);

/**
 * A box whose UVs follow its real size, so a brick is the same size on a long
 * wall and a short counter. `size` is the world length of one texture repeat.
 */
export function boxGeometry(w: number, h: number, d: number, size = 0, ox = 0, oy = 0, oz = 0): THREE.BoxGeometry {
  const g = new THREE.BoxGeometry(w, h, d);
  if (size > 0) {
    const pos = g.attributes.position;
    const nor = g.attributes.normal;
    const uv = g.attributes.uv;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i) + ox;
      const y = pos.getY(i) + oy;
      const z = pos.getZ(i) + oz;
      if (Math.abs(nor.getY(i)) > 0.5) uv.setXY(i, x / size, z / size);
      else if (Math.abs(nor.getX(i)) > 0.5) uv.setXY(i, z / size, y / size);
      else uv.setXY(i, x / size, y / size);
    }
    uv.needsUpdate = true;
  }
  return g;
}
