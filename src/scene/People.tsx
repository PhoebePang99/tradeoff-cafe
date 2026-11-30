"use client";

import { useFrame, useThree } from "@react-three/fiber";
import { MutableRefObject, useEffect, useRef } from "react";
import * as THREE from "three";
import type { CafeSim, Customer, Fx, Staff } from "@/sim/engine";
import { FOOTPATH } from "@/sim/layout";
import { BRAND_GREEN } from "./materials";

export type PersonHit = { kind: "staff"; s: Staff } | { kind: "cust"; c: Customer };
export interface Pointer {
  /** Pointer position inside the canvas, in CSS pixels, or null when outside. */
  pos: { x: number; y: number } | null;
  onPerson: (hit: PersonHit | null, x: number, y: number) => void;
}

export const PEOPLE = {
  takeaway: ["#5c7486", "#667e90", "#526a7c", "#6f8798"],
  dinein: ["#b2705a", "#bb7a63", "#a66651", "#c08570"],
  passing: "#c9c5bd",
  staff: "#3a3835",
  owner: BRAND_GREEN,
  barista: "#d9cdb8",
  foh: "#f1eee8",
  cook: "#f2f0eb",
  good: "#5d9470",
  warn: "#d4a23f",
  bad: "#c25744",
};
const SKIN = ["#e8c9a8", "#d9b08c", "#c69472", "#a87453", "#f0d5bb", "#8d5f43"];
const HAIR = ["#2e2a26", "#4a3528", "#6b4a2f", "#8a8580", "#1f1d1b", "#a3774a"];

// --------------------------------------------------------- shared resources

interface Kit {
  torso: THREE.BufferGeometry;
  leg: THREE.BufferGeometry;
  arm: THREE.BufferGeometry;
  head: THREE.BufferGeometry;
  hair: THREE.BufferGeometry;
  apron: THREE.BufferGeometry;
  hat: THREE.BufferGeometry;
  cup: THREE.BufferGeometry;
  tray: THREE.BufferGeometry;
  dot: THREE.BufferGeometry;
  ring: THREE.BufferGeometry;
  white: THREE.Material;
  dark: THREE.Material;
  ringMat: THREE.Material;
  colour: (hex: string) => THREE.Material;
  flat: (hex: string) => THREE.Material;
}
let kit: Kit | null = null;
function getKit(): Kit {
  if (kit) return kit;
  const cache = new Map<string, THREE.Material>();
  const flats = new Map<string, THREE.Material>();
  const leg = new THREE.CapsuleGeometry(0.055, 0.3, 4, 8);
  leg.translate(0, -0.2, 0);
  const arm = new THREE.CapsuleGeometry(0.045, 0.26, 4, 8);
  arm.translate(0, -0.15, 0);
  const ring = new THREE.RingGeometry(0.26, 0.31, 32);
  ring.rotateX(-Math.PI / 2);
  kit = {
    torso: new THREE.CapsuleGeometry(0.15, 0.24, 6, 14),
    leg,
    arm,
    head: new THREE.SphereGeometry(0.125, 16, 12),
    hair: new THREE.SphereGeometry(0.134, 16, 8, 0, Math.PI * 2, 0, Math.PI * 0.5),
    apron: new THREE.BoxGeometry(0.24, 0.36, 0.03),
    hat: new THREE.CylinderGeometry(0.1, 0.09, 0.13, 14),
    cup: new THREE.CylinderGeometry(0.04, 0.032, 0.1, 10),
    tray: new THREE.BoxGeometry(0.3, 0.015, 0.2),
    dot: new THREE.SphereGeometry(0.055, 10, 8),
    ring,
    white: new THREE.MeshStandardMaterial({ color: "#f4f2ed", roughness: 0.5 }),
    dark: new THREE.MeshStandardMaterial({ color: "#2f2d2a", roughness: 0.7 }),
    ringMat: new THREE.MeshBasicMaterial({ color: BRAND_GREEN, transparent: true, opacity: 0.9 }),
    colour: (hex) => {
      let m = cache.get(hex);
      if (!m) cache.set(hex, (m = new THREE.MeshStandardMaterial({ color: hex, roughness: 0.85 })));
      return m;
    },
    flat: (hex) => {
      let m = flats.get(hex);
      if (!m) flats.set(hex, (m = new THREE.MeshBasicMaterial({ color: hex })));
      return m;
    },
  };
  return kit;
}

const sprites = new Map<string, THREE.Texture>();
function spriteTex(key: string, paint: (c: CanvasRenderingContext2D, s: number) => void, w = 128, h = 128): THREE.Texture {
  let t = sprites.get(key);
  if (t) return t;
  const cv = document.createElement("canvas");
  cv.width = w;
  cv.height = h;
  paint(cv.getContext("2d")!, w);
  t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  if (sprites.size > 400) sprites.clear();
  sprites.set(key, t);
  return t;
}

function bubbleTex(kind: string): THREE.Texture {
  return spriteTex(`b:${kind}`, (c, s) => {
    c.fillStyle = kind === "balk" ? "#f6e3de" : "#ffffff";
    c.strokeStyle = "rgba(47,45,42,0.35)";
    c.lineWidth = 3;
    c.beginPath();
    c.roundRect(10, 8, s - 20, s - 38, 26);
    c.fill();
    c.stroke();
    c.beginPath();
    c.moveTo(34, s - 32);
    c.lineTo(22, s - 8);
    c.lineTo(58, s - 32);
    c.fill();
    c.textAlign = "center";
    c.textBaseline = "middle";
    const mx = s / 2;
    const my = (s - 30) / 2 + 2;
    if (kind === "order") {
      c.fillStyle = "#2f2d2a";
      c.beginPath();
      c.roundRect(mx - 22, my - 16, 34, 36, [3, 3, 12, 12]);
      c.fill();
      c.lineWidth = 6;
      c.strokeStyle = "#2f2d2a";
      c.beginPath();
      c.arc(mx + 14, my, 11, -Math.PI / 2, Math.PI / 2);
      c.stroke();
    } else {
      c.font = "700 58px system-ui, sans-serif";
      c.fillStyle = kind === "balk" || kind === "sad" ? PEOPLE.bad : kind === "happy" ? "#b2705a" : "#2f2d2a";
      c.fillText(kind === "balk" ? "✕" : kind === "happy" ? "♥" : kind === "sad" ? "☹" : "…", mx, my + 2);
    }
  });
}

function textTex(text: string): THREE.Texture {
  return spriteTex(
    `t:${text}`,
    (c) => {
      c.font = "700 40px system-ui, sans-serif";
      c.textAlign = "center";
      c.textBaseline = "middle";
      c.lineWidth = 8;
      c.strokeStyle = "rgba(255,255,255,0.95)";
      c.strokeText(text, 128, 34);
      c.fillStyle = "#2f6b47";
      c.fillText(text, 128, 34);
    },
    256,
    64,
  );
}

// ------------------------------------------------------------------ figures

interface Figure {
  root: THREE.Group;
  body: THREE.Group;
  legs: [THREE.Mesh, THREE.Mesh];
  arms: [THREE.Mesh, THREE.Mesh];
  torso: THREE.Mesh;
  cup: THREE.Mesh;
  tray: THREE.Mesh;
  dot: THREE.Mesh;
  bar: THREE.Sprite | null;
  fill: THREE.Sprite | null;
  bubble: THREE.Sprite | null;
  heading: number;
  seen: number;
  hit: PersonHit | null;
  bodyHex: string;
}

function makeFigure(k: Kit, id: number, opt: { apron?: string; hat?: boolean; owner?: boolean; staff?: boolean }): Figure {
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);
  const mesh = (g: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number, parent: THREE.Object3D = body) => {
    const o = new THREE.Mesh(g, m);
    o.position.set(x, y, z);
    o.castShadow = true;
    parent.add(o);
    return o;
  };
  const legM = opt.staff ? k.dark : k.colour("#4a4844");
  const legs: [THREE.Mesh, THREE.Mesh] = [mesh(k.leg, legM, -0.075, 0.44, 0), mesh(k.leg, legM, 0.075, 0.44, 0)];
  const torso = mesh(k.torso, k.dark, 0, 0.68, 0);
  torso.scale.set(1, 1, 0.78);
  const arms: [THREE.Mesh, THREE.Mesh] = [mesh(k.arm, k.dark, -0.19, 0.84, 0), mesh(k.arm, k.dark, 0.19, 0.84, 0)];
  mesh(k.head, k.colour(SKIN[id % SKIN.length]), 0, 1.06, 0);
  if (opt.hat) mesh(k.hat, k.white, 0, 1.22, 0);
  else {
    const hair = mesh(k.hair, k.colour(HAIR[(id * 7) % HAIR.length]), 0, 1.065, -0.012);
    hair.rotation.x = -0.25;
  }
  if (opt.apron) mesh(k.apron, k.colour(opt.apron), 0, 0.64, 0.115);
  const cup = mesh(k.cup, k.white, 0.2, 0.66, 0.12);
  const tray = mesh(k.tray, k.dark, 0, 0.78, 0.26);
  cup.visible = tray.visible = false;
  const dot = new THREE.Mesh(k.dot, k.flat(PEOPLE.good));
  dot.position.set(0, 1.36, 0);
  dot.visible = false;
  root.add(dot);
  if (opt.owner) {
    const ring = new THREE.Mesh(k.ring, k.ringMat);
    ring.position.y = 0.015;
    root.add(ring);
  }
  return { root, body, legs, arms, torso, cup, tray, dot, bar: null, fill: null, bubble: null, heading: 0, seen: 0, hit: null, bodyHex: "" };
}

const OFFS = [
  [0, 0],
  [0.34, 0.3],
  [-0.32, 0.34],
  [0.05, 0.62],
];
const fade = (x: number) => Math.max(0, Math.min(1, (x - FOOTPATH.x0 - 0.2) / 1.6, (FOOTPATH.x1 - 0.2 - x) / 1.6));

function turn(from: number, to: number, k: number) {
  let d = to - from;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return from + d * k;
}

function moodOf(c: Customer, t: number): string | null {
  if (c.state !== "queue" && c.state !== "ordering" && c.state !== "waitPickup" && c.state !== "seated" && c.state !== "toTable") return null;
  const w = (t - c.tJoin) / 60;
  const k = c.kind === "dinein" && c.state !== "queue" ? 2 : 1;
  return w < 3.5 * k ? PEOPLE.good : w < 7 * k ? PEOPLE.warn : PEOPLE.bad;
}

const v = new THREE.Vector3();

export default function People({ simRef, pointer }: { simRef: MutableRefObject<CafeSim>; pointer: MutableRefObject<Pointer> }) {
  const group = useRef<THREE.Group>(null);
  const figs = useRef(new Map<string, Figure>());
  const fxs = useRef(new Map<Fx, THREE.Sprite>());
  const frame = useRef(0);
  const size = useThree((s) => s.size);

  useEffect(() => {
    const g = group.current;
    const f = figs.current;
    const x = fxs.current;
    return () => {
      g?.clear();
      f.clear();
      x.clear();
    };
  }, []);

  useFrame(({ camera }, dt) => {
    const g = group.current;
    if (!g) return;
    const sim = simRef.current;
    const k = getKit();
    const n = ++frame.current;
    const ease = 1 - Math.exp(-dt * 18);

    const place = (key: string, make: () => Figure, x: number, y: number, o: { seated: boolean; moving: boolean; walked: number; face?: number; scale: number; hit: PersonHit | null }) => {
      let f = figs.current.get(key);
      if (!f) {
        f = make();
        f.root.position.set(x, 0, y);
        figs.current.set(key, f);
        g.add(f.root);
      }
      f.seen = n;
      f.hit = o.hit;
      const p = f.root.position;
      const dx = x - p.x;
      const dz = y - p.z;
      const far = dx * dx + dz * dz > 6;
      if (o.face !== undefined) f.heading = turn(f.heading, o.face, far ? 1 : ease * 0.6);
      else if (dx * dx + dz * dz > 1e-5) f.heading = turn(f.heading, Math.atan2(dx, dz), far ? 1 : ease * 0.7);
      if (far) p.set(x, 0, y);
      else {
        p.x += dx * ease;
        p.z += dz * ease;
      }
      f.root.rotation.y = f.heading;
      f.root.scale.setScalar(Math.max(0.001, o.scale));
      const sw = o.moving && !o.seated ? Math.sin(o.walked * 5) : 0;
      f.legs[0].rotation.x = o.seated ? -1.45 : sw * 0.55;
      f.legs[1].rotation.x = o.seated ? -1.45 : -sw * 0.55;
      f.arms[0].rotation.x = o.seated ? -0.5 : -sw * 0.45;
      f.arms[1].rotation.x = o.seated ? -0.5 : f.cup.visible || f.tray.visible ? -0.9 : sw * 0.45;
      if (f.tray.visible) f.arms[0].rotation.x = -0.9;
      f.body.position.y = o.seated ? -0.08 : Math.abs(sw) * 0.025;
      return f;
    };

    // staff
    for (const s of sim.staff) {
      const working = s.state === "work";
      const face = s.moving ? undefined : working && s.task ? (s.task.type === "order" ? 0 : s.task.type === "coffee" || s.task.type === "meal" ? Math.PI : undefined) : s.y < 3.5 ? 0 : undefined;
      const f = place(
        `s${s.id}`,
        () => {
          const fig = makeFigure(k, s.id + 3, { staff: true, owner: s.isOwner, hat: s.role === "kitchen" && !s.isOwner, apron: s.isOwner ? PEOPLE.owner : s.role === "barista" ? PEOPLE.barista : s.role === "foh" ? PEOPLE.foh : undefined });
          const tone = k.colour(s.role === "kitchen" && !s.isOwner ? PEOPLE.cook : PEOPLE.staff);
          fig.torso.material = tone;
          fig.arms[0].material = fig.arms[1].material = tone;
          return fig;
        },
        s.x,
        s.y,
        { seated: false, moving: s.moving, walked: s.walked, face, scale: fade(s.x), hit: { kind: "staff", s } },
      );
      f.tray.visible = s.carrying;
      // progress on the task in hand
      const prog = working && s.workEnd > s.workStart ? Math.max(0.04, Math.min(1, (sim.t - s.workStart) / (s.workEnd - s.workStart))) : null;
      if (prog !== null && !f.bar) {
        f.bar = new THREE.Sprite(new THREE.SpriteMaterial({ color: "#ffffff", depthTest: false, transparent: true, opacity: 0.92 }));
        f.fill = new THREE.Sprite(new THREE.SpriteMaterial({ color: BRAND_GREEN, depthTest: false }));
        f.bar.center.set(0, 0.5);
        f.fill.center.set(0, 0.5);
        f.bar.renderOrder = 20;
        f.fill.renderOrder = 21;
        g.add(f.bar, f.fill);
      }
      if (f.bar && f.fill) {
        f.bar.visible = f.fill.visible = prog !== null;
        if (prog !== null) {
          // anchor the bar's left end so it grows to the right on screen
          v.set(1, 0, 0).applyQuaternion(camera.quaternion);
          const bx = f.root.position.x - v.x * 0.24;
          const bz = f.root.position.z - v.z * 0.24;
          f.bar.position.set(bx, 1.5, bz);
          f.fill.position.set(bx, 1.5, bz);
          f.bar.scale.set(0.48, 0.075, 1);
          f.fill.scale.set(0.48 * prog, 0.075, 1);
        }
      }
    }

    // customers, one figure per person in the party
    for (const cu of sim.customers) {
      const passing = cu.state === "passing";
      const seated = (cu.state === "seated" || cu.state === "eating") && cu.table;
      const mood = moodOf(cu, sim.t);
      const hex = passing ? PEOPLE.passing : PEOPLE[cu.kind][cu.tint];
      for (let i = 0; i < cu.size; i++) {
        let x: number;
        let y: number;
        const stays = (cu.state === "collecting" || cu.state === "returning") && i > 0 && cu.table;
        if (seated || stays) {
          const st = cu.table!.def.seats[i] ?? cu.table!.def.seats[0];
          x = st.x;
          y = st.y;
        } else {
          x = cu.x + OFFS[i][0] * (cu.state === "queue" || cu.state === "ordering" ? 0.8 : 1);
          y = cu.y + OFFS[i][1];
        }
        const still = !!(seated || stays);
        const f = place(`c${cu.id}_${i}`, () => makeFigure(k, cu.id * 4 + i, {}), x, y, {
          seated: still,
          moving: cu.moving,
          walked: cu.walked + i * 0.26,
          face: still ? Math.atan2(cu.table!.def.cx - x, cu.table!.def.cy - y) : undefined,
          scale: fade(x) * (passing ? 0.94 : 1),
          hit: passing ? null : { kind: "cust", c: cu },
        });
        if (f.bodyHex !== hex) {
          f.bodyHex = hex;
          const tone = k.colour(hex);
          f.torso.material = tone;
          f.arms[0].material = f.arms[1].material = tone;
        }
        f.cup.visible = cu.hasCup && i === 0;
        f.dot.visible = i === 0 && !!mood;
        if (f.dot.visible) f.dot.material = k.flat(mood!);
        const b = i === 0 && cu.bubble && !passing ? cu.bubble.kind : null;
        if (b && !f.bubble) {
          f.bubble = new THREE.Sprite(new THREE.SpriteMaterial({ depthTest: false, transparent: true }));
          f.bubble.scale.set(0.62, 0.62, 1);
          f.bubble.center.set(0.15, 0);
          f.bubble.renderOrder = 22;
          g.add(f.bubble);
        }
        if (f.bubble) {
          f.bubble.visible = !!b;
          if (b) {
            const map = bubbleTex(b);
            if (f.bubble.material.map !== map) {
              f.bubble.material.map = map;
              f.bubble.material.needsUpdate = true;
            }
            f.bubble.position.set(f.root.position.x, 1.5, f.root.position.z);
          }
        }
      }
    }

    // whoever has left the floor
    for (const [key, f] of figs.current)
      if (f.seen !== n) {
        g.remove(f.root);
        if (f.bar) g.remove(f.bar);
        if (f.fill) g.remove(f.fill);
        if (f.bubble) g.remove(f.bubble);
        figs.current.delete(key);
      }

    // takings floating up from the register
    const live = new Set(sim.fx);
    for (const fx of sim.fx) {
      let s = fxs.current.get(fx);
      if (!s) {
        s = new THREE.Sprite(new THREE.SpriteMaterial({ map: textTex(fx.text), depthTest: false, transparent: true }));
        s.scale.set(1.5, 0.375, 1);
        s.renderOrder = 23;
        fxs.current.set(fx, s);
        g.add(s);
      }
      const p = (sim.t - fx.t0) / 70;
      s.position.set(fx.x, 1.7 + p * 0.9, fx.y);
      s.material.opacity = Math.max(0, 1 - p * p);
    }
    for (const [fx, s] of fxs.current)
      if (!live.has(fx)) {
        g.remove(s);
        s.material.dispose();
        fxs.current.delete(fx);
      }

    // who is under the pointer
    const ptr = pointer.current;
    if (n % 6 === 0 && ptr.pos) {
      let best: Figure | null = null;
      let bd = 24 * 24;
      for (const f of figs.current.values()) {
        if (!f.hit) continue;
        v.set(f.root.position.x, 0.75, f.root.position.z).project(camera);
        const sx = (v.x * 0.5 + 0.5) * size.width;
        const sy = (-v.y * 0.5 + 0.5) * size.height;
        const d = (sx - ptr.pos.x) ** 2 + (sy - ptr.pos.y) ** 2;
        if (d < bd) {
          bd = d;
          best = f;
        }
      }
      ptr.onPerson(best?.hit ?? null, ptr.pos.x, ptr.pos.y);
    }
  });

  return <group ref={group} />;
}
