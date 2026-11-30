"use client";

import { Html } from "@react-three/drei";
import { ThreeEvent, useFrame } from "@react-three/fiber";
import { MutableRefObject, ReactNode, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import type { CafeSim } from "@/sim/engine";
import { BACK_BENCH, COUNTER, D, DOOR, FOOTPATH, TABLES, TableDef, W } from "@/sim/layout";
import { BRAND_GREEN, Mats, TEX_SIZE, boxGeometry, mats } from "./materials";

export type HotspotId = "machine" | "register" | "pastry" | "kitchen" | "menu" | "tables" | "door" | "street";
export type SimRef = MutableRefObject<CafeSim>;
/** x, y on the floor plan, then height. */
type V3 = [number, number, number];

const WH = 2.7;
const TH = 0.3;
const CZ = 0.8;

// ------------------------------------------------------------- primitives

function Blk({ a, b, m, cast = true, receive = true }: { a: V3; b: V3; m: keyof Mats | THREE.Material; cast?: boolean; receive?: boolean }) {
  const [px, py, pz] = [(a[0] + b[0]) / 2, (a[2] + b[2]) / 2, (a[1] + b[1]) / 2];
  const [w, h, d] = [b[0] - a[0], b[2] - a[2], b[1] - a[1]];
  const size = typeof m === "string" ? (TEX_SIZE.get(m) ?? 0) : 0;
  const geo = useMemo(() => boxGeometry(w, h, d, size, px, py, pz), [w, h, d, size, px, py, pz]);
  const mat = typeof m === "string" ? (mats()[m] as THREE.Material) : m;
  return <mesh geometry={geo} material={mat} position={[px, py, pz]} castShadow={cast} receiveShadow={receive} />;
}

function Cyl({ p, r, h, m, r2, seg = 20, cast = true }: { p: V3; r: number; h: number; m: keyof Mats; r2?: number; seg?: number; cast?: boolean }) {
  return (
    <mesh position={[p[0], p[2] + h / 2, p[1]]} material={mats()[m] as THREE.Material} castShadow={cast} receiveShadow>
      <cylinderGeometry args={[r2 ?? r, r, h, seg]} />
    </mesh>
  );
}

function Hot({ id, label, a, b, hover, setHover, onPick }: { id: HotspotId; label: string; a: V3; b: V3; hover: string | null; setHover: (v: string | null) => void; onPick: (id: HotspotId, x: number, y: number) => void }) {
  const key = `${id}:${a.join()}`;
  const [px, py, pz] = [(a[0] + b[0]) / 2, (a[2] + b[2]) / 2, (a[1] + b[1]) / 2];
  const [w, h, d] = [b[0] - a[0], b[2] - a[2], b[1] - a[1]];
  const edges = useMemo(() => new THREE.EdgesGeometry(new THREE.BoxGeometry(w + 0.06, h + 0.06, d + 0.06)), [w, h, d]);
  const on = hover === key;
  return (
    <group position={[px, py, pz]}>
      <mesh
        material={mats().hit}
        onPointerOver={(e: ThreeEvent<PointerEvent>) => {
          e.stopPropagation();
          setHover(key);
          document.body.style.cursor = "pointer";
        }}
        onPointerOut={() => {
          setHover(null);
          document.body.style.cursor = "";
        }}
        onClick={(e: ThreeEvent<MouseEvent>) => {
          if (e.delta > 5) return;
          e.stopPropagation();
          onPick(id, e.nativeEvent.clientX, e.nativeEvent.clientY);
        }}
      >
        <boxGeometry args={[w, h, d]} />
      </mesh>
      {on && (
        <>
          <lineSegments geometry={edges} renderOrder={10}>
            <lineBasicMaterial color={BRAND_GREEN} depthTest={false} transparent />
          </lineSegments>
          <Html position={[0, h / 2 + 0.35, 0]} center style={{ pointerEvents: "none" }} zIndexRange={[20, 0]}>
            <div className="whitespace-nowrap rounded-full bg-ink px-2.5 py-1 text-[11.5px] font-medium text-white shadow-md">{label}</div>
          </Html>
        </>
      )}
    </group>
  );
}

// ------------------------------------------------------------------ street

function fadePlane(x0: number, x1: number, y0: number, y1: number, size: number): THREE.BufferGeometry {
  const seg = Math.round(x1 - x0);
  const g = new THREE.PlaneGeometry(x1 - x0, y1 - y0, seg, 1);
  g.rotateX(-Math.PI / 2);
  g.translate((x0 + x1) / 2, 0, (y0 + y1) / 2);
  const pos = g.attributes.position;
  const col = new Float32Array(pos.count * 4);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const a = Math.max(0, Math.min(1, (x - x0) / 2.4, (x1 - x) / 2.4));
    col.set([1, 1, 1, a], i * 4);
    g.attributes.uv.setXY(i, x / size, pos.getZ(i) / size);
  }
  g.setAttribute("color", new THREE.BufferAttribute(col, 4));
  return g;
}

function Street() {
  const m = mats();
  const [path, kerb, road] = useMemo(() => [fadePlane(FOOTPATH.x0, FOOTPATH.x1, D, 15.2, 2), fadePlane(FOOTPATH.x0, FOOTPATH.x1, 15.2, 15.5, 1), fadePlane(FOOTPATH.x0, FOOTPATH.x1, 15.5, 17.4, 3)], []);
  return (
    <group>
      <mesh geometry={path} material={m.paver} receiveShadow position={[0, 0.002, 0]} />
      <mesh geometry={kerb} material={m.kerb} receiveShadow position={[0, 0.004, 0]} />
      <mesh geometry={road} material={m.asphalt} receiveShadow position={[0, 0.001, 0]} />
    </group>
  );
}

function Plant({ x, y, s = 1 }: { x: number; y: number; s?: number }) {
  const m = mats();
  return (
    <group position={[x, 0, y]} scale={s}>
      <mesh position={[0, 0.2, 0]} material={m.pot} castShadow receiveShadow>
        <cylinderGeometry args={[0.2, 0.15, 0.4, 16]} />
      </mesh>
      {(
        [
          [-0.12, 0.62, 0.05, 0.24, 0],
          [0.14, 0.7, -0.06, 0.26, 1],
          [0, 0.95, 0.04, 0.27, 2],
          [-0.06, 1.2, -0.02, 0.18, 1],
        ] as const
      ).map(([dx, dy, dz, r, k], i) => (
        <mesh key={i} position={[dx, dy, dz]} material={m.leaf[k]} castShadow>
          <icosahedronGeometry args={[r, 1]} />
        </mesh>
      ))}
    </group>
  );
}

function Tree({ x }: { x: number }) {
  const m = mats();
  return (
    <group position={[x, 0, 14.87]}>
      <mesh position={[0, 0.006, 0]} rotation={[-Math.PI / 2, 0, 0]} material={m.rubber}>
        <planeGeometry args={[0.8, 0.6]} />
      </mesh>
      <mesh position={[0, 0.8, 0]} material={m.bark} castShadow>
        <cylinderGeometry args={[0.06, 0.09, 1.6, 10]} />
      </mesh>
      {(
        [
          [-0.4, 1.75, 0.1, 0.55, 0],
          [0.42, 1.85, -0.1, 0.6, 1],
          [0, 2.3, 0, 0.65, 2],
        ] as const
      ).map(([dx, dy, dz, r, k], i) => (
        <mesh key={i} position={[dx, dy, dz]} material={m.leaf[k]} castShadow>
          <icosahedronGeometry args={[r, 1]} />
        </mesh>
      ))}
    </group>
  );
}

// ----------------------------------------------------------------- shell

const WINDOWS = [1.0, 4.6, 8.2];
const WIN = { w: 2.6, z0: 0.9, z1: 2.25 };

function LeftWall() {
  const piers: [number, number][] = [];
  let y = 0;
  for (const w of WINDOWS) {
    piers.push([y, w]);
    y = w + WIN.w;
  }
  piers.push([y, D]);
  return (
    <>
      <Blk a={[-TH, 0, 0]} b={[0, D, WIN.z0]} m="concrete" />
      <Blk a={[-TH, 0, WIN.z1]} b={[0, D, WH]} m="concrete" />
      {piers.map(([p0, p1]) => (
        <Blk key={p0} a={[-TH, p0, WIN.z0]} b={[0, p1, WIN.z1]} m="concrete" />
      ))}
      {WINDOWS.map((w) => (
        <group key={w}>
          <Blk a={[-0.17, w, WIN.z0]} b={[-0.14, w + WIN.w, WIN.z1]} m="glass" cast={false} receive={false} />
          <Blk a={[-0.19, w, WIN.z0]} b={[-0.12, w + WIN.w, WIN.z0 + 0.05]} m="blackSteel" />
          <Blk a={[-0.19, w, WIN.z1 - 0.05]} b={[-0.12, w + WIN.w, WIN.z1]} m="blackSteel" />
          {[0, WIN.w / 2 - 0.025, WIN.w - 0.05].map((o) => (
            <Blk key={o} a={[-0.19, w + o, WIN.z0]} b={[-0.12, w + o + 0.05, WIN.z1]} m="blackSteel" />
          ))}
        </group>
      ))}
    </>
  );
}

function BackWall({ children }: { children?: ReactNode }) {
  const jars = useMemo(() => {
    const out: { x: number; z: number; h: number; m: keyof Mats }[] = [];
    for (const z of [1.5, 2.0]) for (let i = 0; i < 7; i++) out.push({ x: 10.2 + i * 0.27, z, h: 0.16 + ((i * 7 + z * 10) % 3) * 0.04, m: (["ceramic", "clay", "linen", "ceramic", "green"] as const)[(i + (z > 1.7 ? 2 : 0)) % 5] });
    return out;
  }, []);
  return (
    <>
      <Blk a={[-TH, -TH, 0]} b={[W + TH, 0, WH]} m="concrete" />
      <Blk a={[4.7, 0, 0]} b={[12.3, 0.05, WH]} m="brick" />
      <Blk a={[12.5, 0, 0.9]} b={[W, 0.025, 1.85]} m="tile" />
      {/* range hood */}
      <Blk a={[13.7, 0.02, 1.9]} b={[15.5, 0.85, 2.2]} m="steelBrushed" />
      <Blk a={[14.3, 0.02, 2.2]} b={[14.9, 0.5, WH]} m="steelBrushed" />
      {/* menu board */}
      <mesh position={[7.5, 1.93, 0.075]} material={mats().menu} castShadow>
        <boxGeometry args={[3.8, 0.86, 0.04]} />
      </mesh>
      {/* shelves */}
      {[1.45, 1.95].map((z) => (
        <Blk key={z} a={[10, 0.05, z]} b={[12, 0.34, z + 0.05]} m="oak" />
      ))}
      {jars.map((j, i) => (
        <Cyl key={i} p={[j.x, 0.2, j.z]} r={0.075} h={j.h} m={j.m} seg={12} />
      ))}
      {/* framed print */}
      <Blk a={[1.3, 0, 1.3]} b={[3.3, 0.04, 2.2]} m="blackSteel" />
      <Blk a={[1.38, 0.035, 1.38]} b={[3.22, 0.05, 2.12]} m="paper" cast={false} />
      <mesh position={[2.05, 1.8, 0.056]} material={mats().green}>
        <circleGeometry args={[0.24, 32]} />
      </mesh>
      <mesh position={[2.6, 1.62, 0.056]} material={mats().clay}>
        <circleGeometry args={[0.16, 32]} />
      </mesh>
      {children}
    </>
  );
}

function FrontWall() {
  const spans: [number, number][] = [
    [0, DOOR.x0],
    [DOOR.x1, W],
  ];
  const posts = [0, 3.5, DOOR.x0 - 0.06, DOOR.x1, 11.6, 14.8, W - 0.06];
  return (
    <>
      {spans.map(([x0, x1]) => (
        <Blk key={x0} a={[x0, 11.985, 0.3]} b={[x1, 12.015, 2.3]} m="glass" cast={false} receive={false} />
      ))}
      {posts.map((x) => (
        <Blk key={x} a={[x, 11.97, 0]} b={[x + 0.06, 12.03, 2.3]} m="blackSteel" />
      ))}
      <Blk a={[0, 11.97, 2.3]} b={[W, 12.03, 2.36]} m="blackSteel" />
      <Blk a={[-TH, 11.9, 2.36]} b={[W + TH, 12.1, WH]} m="concrete" />
    </>
  );
}

// ------------------------------------------------------------- fit-out

function Pendant({ x }: { x: number }) {
  const m = mats();
  return (
    <group position={[x, 0, 3.95]}>
      <mesh position={[0, 2.45, 0]} material={m.blackSteel}>
        <cylinderGeometry args={[0.008, 0.008, 1.1, 6]} />
      </mesh>
      <mesh position={[0, 1.82, 0]} material={m.blackSteel} castShadow>
        <cylinderGeometry args={[0.05, 0.2, 0.2, 24, 1, true]} />
      </mesh>
      <mesh position={[0, 1.76, 0]} material={m.bulb}>
        <sphereGeometry args={[0.055, 12, 12]} />
      </mesh>
      <pointLight position={[0, 1.6, 0]} color="#ffd9a8" intensity={2.2} distance={4.5} decay={2} />
    </group>
  );
}

function Machine({ x0, x1, groups, simRef, first }: { x0: number; x1: number; groups: number; simRef: SimRef; first: number }) {
  const steam = useRef<(THREE.Group | null)[]>([]);
  const m = mats();
  useFrame(() => {
    const sim = simRef.current;
    for (let g = 0; g < groups; g++) {
      const el = steam.current[g];
      if (!el) continue;
      const st = sim.stations[first + g];
      el.visible = !!st && st.state === "work";
      if (el.visible)
        el.children.forEach((puff, i) => {
          const p = (((sim.t / 9 + i / 3 + g * 0.17) % 1) + 1) % 1;
          puff.position.set(Math.sin(p * 5 + i) * 0.05, p * 0.5, 0);
          puff.scale.setScalar(0.5 + p);
        });
    }
  });
  const gx = (g: number) => x0 + ((g + 0.5) / groups) * (x1 - x0);
  return (
    <group>
      <Blk a={[x0, 0.12, 0.9]} b={[x1, 0.4, 1.14]} m="blackSteel" />
      <Blk a={[x0, 0.1, 1.14]} b={[x1, 0.64, 1.4]} m="steel" />
      <Blk a={[x0, 0.4, 0.9]} b={[x1, 0.68, 0.94]} m="steelBrushed" />
      <Blk a={[x0 - 0.02, 0.1, 0.9]} b={[x0, 0.64, 1.4]} m="blackSteel" />
      <Blk a={[x1, 0.1, 0.9]} b={[x1 + 0.02, 0.64, 1.4]} m="blackSteel" />
      {Array.from({ length: groups }, (_, g) => (
        <group key={g}>
          <Cyl p={[gx(g), 0.54, 1.06]} r={0.055} h={0.08} m="steelBrushed" seg={14} />
          <Blk a={[gx(g) - 0.02, 0.56, 1.03]} b={[gx(g) + 0.02, 0.78, 1.06]} m="blackSteel" />
          <Cyl p={[gx(g) - 0.12, 0.3, 1.4]} r={0.045} h={0.07} m="ceramic" seg={10} />
          <Cyl p={[gx(g) + 0.1, 0.34, 1.4]} r={0.045} h={0.07} m="ceramic" seg={10} />
          <group
            ref={(el) => {
              steam.current[g] = el;
            }}
            position={[gx(g), 1.45, 0.5]}
            visible={false}
          >
            {[0, 1, 2].map((i) => (
              <mesh key={i} material={m.steam}>
                <sphereGeometry args={[0.07, 8, 8]} />
              </mesh>
            ))}
          </group>
        </group>
      ))}
    </group>
  );
}

function BackBench({ three, simRef }: { three: boolean; simRef: SimRef }) {
  return (
    <group>
      <Blk a={[BACK_BENCH.x0, 0.05, 0]} b={[BACK_BENCH.x1, 0.72, 0.85]} m="walnut" />
      <Blk a={[BACK_BENCH.x0, 0.05, 0.85]} b={[BACK_BENCH.x1, 0.76, 0.9]} m="oak" />
      {/* sink */}
      <Blk a={[6.2, 0.18, 0.895]} b={[6.8, 0.6, 0.91]} m="steel" />
      <Blk a={[6.48, 0.14, 0.9]} b={[6.52, 0.18, 1.15]} m="steel" />
      {/* canisters */}
      {[5.25, 5.52, 5.79, 11.4, 11.67, 11.94].map((x, i) => (
        <Cyl key={x} p={[x, 0.3, 0.9]} r={0.09} h={0.22 + (i % 2) * 0.08} m={i % 2 ? "linen" : "ceramic"} seg={14} />
      ))}
      {/* grinder */}
      <group position={[three ? -0.95 : 0, 0, 0]}>
        <Blk a={[8.52, 0.2, 0.9]} b={[8.8, 0.5, 1.22]} m="blackSteel" />
        <Cyl p={[8.66, 0.35, 1.22]} r={0.1} h={0.24} r2={0.13} m="glass" seg={14} cast={false} />
      </group>
      {three ? <Machine x0={8.15} x1={10.9} groups={3} simRef={simRef} first={0} /> : <Machine x0={9.1} x1={10.9} groups={2} simRef={simRef} first={0} />}
    </group>
  );
}

function Kitchen({ simRef }: { simRef: SimRef }) {
  const burners = useRef<(THREE.Mesh | null)[]>([]);
  const pan = useRef<THREE.Group>(null);
  const m = mats();
  useFrame(() => {
    const sim = simRef.current;
    const cooking = sim.staff.some((s) => s.role === "kitchen" && s.state === "work" && s.task?.step === 4);
    burners.current.forEach((b, i) => {
      if (b) b.material = cooking && i % 2 === 0 ? m.burnerOn : m.burnerOff;
    });
    if (pan.current) pan.current.visible = cooking;
  });
  return (
    <group>
      <Blk a={[12.55, 0.03, 0]} b={[13.7, 0.8, 0.9]} m="steel" />
      {/* stove */}
      <Blk a={[13.8, 0.03, 0]} b={[15.4, 0.82, 0.88]} m="steelBrushed" />
      <Blk a={[13.8, 0.03, 0.88]} b={[15.4, 0.82, 0.9]} m="blackSteel" />
      {[
        [14.2, 0.25],
        [15.0, 0.25],
        [14.2, 0.6],
        [15.0, 0.6],
      ].map(([x, y], i) => (
        <mesh
          key={i}
          ref={(el) => {
            burners.current[i] = el;
          }}
          position={[x, 0.905, y]}
          material={m.burnerOff}
        >
          <cylinderGeometry args={[0.13, 0.13, 0.012, 20]} />
        </mesh>
      ))}
      <group ref={pan} position={[14.2, 0.92, 0.42]} visible={false}>
        <mesh material={m.blackSteel} castShadow>
          <cylinderGeometry args={[0.2, 0.17, 0.06, 20]} />
        </mesh>
        <mesh material={m.blackSteel} position={[0.3, 0.02, 0]}>
          <boxGeometry args={[0.26, 0.02, 0.04]} />
        </mesh>
      </group>
      {/* prep bench with board, then the fridge */}
      <Blk a={[15.5, 0.03, 0]} b={[17.05, 0.82, 0.9]} m="steel" />
      <Blk a={[15.8, 0.2, 0.9]} b={[16.6, 0.62, 0.93]} m="oak" />
      <Blk a={[17.1, 0.03, 0]} b={[17.95, 0.82, 1.95]} m="steel" />
      <Blk a={[17.5, 0.82, 0.15]} b={[17.54, 0.85, 1.8]} m="blackSteel" />
    </group>
  );
}

function Counter({ simRef }: { simRef: SimRef }) {
  const m = mats();
  const pastries = useRef<(THREE.Mesh | null)[]>([]);
  const cups = useRef<(THREE.Group | null)[]>([]);
  const plates = useRef<(THREE.Group | null)[]>([]);
  useFrame(() => {
    const sim = simRef.current;
    const show = sim.cfg.pastryStock ? Math.round((sim.pastryLeft / sim.cfg.pastryStock) * 12) : 0;
    pastries.current.forEach((p, i) => p && (p.visible = i < show));
    const readyCoffee = sim.coffeeTickets.reduce((a, tk) => a + (tk.ready && !tk.delivered ? tk.total : 0), 0);
    const readyMeals = sim.mealTickets.reduce((a, tk) => a + (tk.ready && !tk.delivered ? tk.total : 0), 0);
    cups.current.forEach((p, i) => p && (p.visible = i < readyCoffee));
    plates.current.forEach((p, i) => p && (p.visible = i < readyMeals));
  });
  const y0 = COUNTER.y0 + 0.05;
  const y1 = COUNTER.y1 - 0.05;
  return (
    <group>
      <Blk a={[COUNTER.x0, y0, 0]} b={[13, y1, CZ - 0.06]} m="brick" />
      <Blk a={[13, y0, 0]} b={[COUNTER.x1, y1, CZ - 0.06]} m="steelBrushed" />
      <Blk a={[COUNTER.x0 - 0.06, COUNTER.y0 - 0.04, CZ - 0.06]} b={[COUNTER.x1 + 0.06, COUNTER.y1 + 0.06, CZ]} m="stone" />

      {/* register */}
      <Blk a={[5.42, 3.85, CZ]} b={[5.58, 4.0, CZ + 0.2]} m="blackSteel" />
      <mesh position={[5.5, CZ + 0.3, 3.96]} rotation={[0.35, 0, 0]} material={m.screen} castShadow>
        <boxGeometry args={[0.42, 0.3, 0.025]} />
      </mesh>

      {/* pastry case */}
      <Blk a={[6.1, 3.66, CZ]} b={[7.9, 4.24, CZ + 0.04]} m="ceramic" />
      {Array.from({ length: 12 }, (_, i) => (
        <mesh
          key={i}
          ref={(el) => {
            pastries.current[i] = el;
          }}
          position={[6.3 + (i % 6) * 0.28, CZ + 0.085, 3.82 + Math.floor(i / 6) * 0.26]}
          scale={[1, 0.55, 0.75]}
          material={i % 2 ? m.pastry : m.pastryDark}
        >
          <sphereGeometry args={[0.095, 12, 8]} />
        </mesh>
      ))}
      <Blk a={[6.1, 3.66, CZ + 0.04]} b={[7.9, 4.24, CZ + 0.5]} m="glass" cast={false} receive={false} />
      <Blk a={[6.1, 3.66, CZ + 0.5]} b={[7.9, 4.24, CZ + 0.52]} m="blackSteel" />

      {/* takeaway cups */}
      {[0, 1, 2].map((k) => (
        <Cyl key={k} p={[9.3 + k * 0.2, 3.8, CZ]} r={0.065} h={0.32 - k * 0.07} m="ceramic" seg={12} />
      ))}

      {/* coffee pass */}
      <Blk a={[11.12, 3.62, CZ]} b={[11.95, 4.28, CZ + 0.025]} m="walnut" />
      {Array.from({ length: 8 }, (_, i) => (
        <group
          key={i}
          ref={(el) => {
            cups.current[i] = el;
          }}
          position={[11.25 + (i % 4) * 0.19, CZ + 0.025, 3.82 + Math.floor(i / 4) * 0.24]}
          visible={false}
        >
          <mesh position={[0, 0.07, 0]} material={m.ceramic} castShadow>
            <cylinderGeometry args={[0.055, 0.042, 0.14, 12]} />
          </mesh>
          <mesh position={[0, 0.147, 0]} material={m.lid}>
            <cylinderGeometry args={[0.058, 0.058, 0.015, 12]} />
          </mesh>
        </group>
      ))}

      {/* water */}
      <Cyl p={[12.45, 3.9, CZ]} r={0.09} h={0.3} m="glass" seg={14} cast={false} />
      <Cyl p={[12.68, 4.05, CZ]} r={0.04} h={0.11} m="glass" seg={10} cast={false} />

      {/* heated pass */}
      {[14.05, 15.65].map((x) => (
        <Blk key={x} a={[x, 3.74, CZ]} b={[x + 0.04, 3.78, CZ + 0.62]} m="steel" />
      ))}
      <Blk a={[14, 3.66, CZ + 0.62]} b={[15.74, 3.9, CZ + 0.66]} m="steel" />
      {Array.from({ length: 8 }, (_, i) => (
        <group
          key={i}
          ref={(el) => {
            plates.current[i] = el;
          }}
          position={[14.25 + (i % 4) * 0.36, CZ, 3.82 + Math.floor(i / 4) * 0.3]}
          visible={false}
        >
          <mesh position={[0, 0.012, 0]} material={m.ceramic} castShadow>
            <cylinderGeometry args={[0.14, 0.1, 0.024, 20]} />
          </mesh>
          <mesh position={[0, 0.04, 0]} scale={[1, 0.45, 1]} material={m.food}>
            <sphereGeometry args={[0.075, 10, 8]} />
          </mesh>
        </group>
      ))}
    </group>
  );
}

function Chair({ x, y, rot }: { x: number; y: number; rot: number }) {
  const m = mats();
  return (
    <group position={[x, 0, y]} rotation={[0, rot, 0]}>
      <mesh position={[0, 0.34, 0]} material={m.blackSteel} castShadow receiveShadow>
        <boxGeometry args={[0.36, 0.035, 0.36]} />
      </mesh>
      {[
        [-0.15, -0.15],
        [0.15, -0.15],
        [-0.15, 0.15],
        [0.15, 0.15],
      ].map(([dx, dz], i) => (
        <mesh key={i} position={[dx, dz < 0 ? 0.36 : 0.17, dz]} material={m.blackSteel} castShadow>
          <boxGeometry args={[0.025, dz < 0 ? 0.72 : 0.34, 0.025]} />
        </mesh>
      ))}
      <mesh position={[0, 0.66, -0.15]} material={m.blackSteel} castShadow>
        <boxGeometry args={[0.33, 0.1, 0.02]} />
      </mesh>
    </group>
  );
}

function Table({ def, simRef }: { def: TableDef; simRef: SimRef }) {
  const m = mats();
  const plates = useRef<(THREE.Group | null)[]>([]);
  useFrame(() => {
    const tb = simRef.current.tables.find((t) => t.def === def);
    const used = !!tb && (tb.state === "dirty" || (tb.state === "taken" && tb.served));
    const n = !tb || !used ? 0 : tb.state === "dirty" ? Math.min(3, def.seats.length) : Math.min(def.seats.length, tb.party?.size ?? 1);
    plates.current.forEach((p, i) => {
      if (!p) return;
      p.visible = i < n;
      if (!p.visible || !tb) return;
      const dirty = tb.state === "dirty";
      const meal = tb.party ? tb.party.order.meal > i : i % 2 === 0;
      (p.children[0] as THREE.Mesh).material = dirty ? m.ceramicUsed : m.ceramic;
      p.children[0].scale.setScalar(meal ? 1 : 0.55);
      p.children[1].visible = meal && !dirty;
    });
  });
  const top = 0.6;
  return (
    <group>
      <mesh position={[def.cx, top - 0.02, def.cy]} material={m.oak} castShadow receiveShadow>
        <boxGeometry args={[def.half * 2, 0.04, def.half * 2]} />
      </mesh>
      <mesh position={[def.cx, top / 2 - 0.02, def.cy]} material={m.blackSteel} castShadow>
        <cylinderGeometry args={[0.035, 0.035, top - 0.04, 10]} />
      </mesh>
      <mesh position={[def.cx, 0.012, def.cy]} material={m.blackSteel} castShadow>
        <cylinderGeometry args={[0.2, 0.22, 0.024, 20]} />
      </mesh>
      {def.seats.map((s, i) => (
        <Chair key={i} x={s.x} y={s.y} rot={Math.atan2(s.x - def.cx, s.y - def.cy) + Math.PI} />
      ))}
      {def.seats.map((s, i) => (
        <group
          key={i}
          ref={(el) => {
            plates.current[i] = el;
          }}
          position={[def.cx + (s.x - def.cx) * 0.32, top, def.cy + (s.y - def.cy) * 0.32]}
          visible={false}
        >
          <mesh position={[0, 0.01, 0]} material={m.ceramic}>
            <cylinderGeometry args={[0.12, 0.085, 0.02, 18]} />
          </mesh>
          <mesh position={[0, 0.032, 0]} scale={[1, 0.45, 1]} material={m.food}>
            <sphereGeometry args={[0.06, 10, 8]} />
          </mesh>
        </group>
      ))}
    </group>
  );
}

function Sign({ simRef }: { simRef: SimRef }) {
  const m = mats();
  const a = useRef<THREE.Mesh>(null);
  const b = useRef<THREE.Mesh>(null);
  useFrame(() => {
    const mat = simRef.current.phase === "open" ? m.signOpen : m.signShut;
    if (a.current) a.current.material = mat;
    if (b.current) b.current.material = mat;
  });
  return (
    <group position={[9.45, 0, 12.75]}>
      <mesh ref={a} position={[0, 0.4, 0.09]} rotation={[-0.2, 0, 0]} castShadow>
        <boxGeometry args={[0.6, 0.8, 0.025]} />
      </mesh>
      <mesh ref={b} position={[0, 0.4, -0.09]} rotation={[0.2, Math.PI, 0]} castShadow>
        <boxGeometry args={[0.6, 0.8, 0.025]} />
      </mesh>
    </group>
  );
}

// ------------------------------------------------------------- the model

const hidden = { back: false, left: false, front: true, right: true };

export default function Building({ simRef, tables, machineGroups, onPick }: { simRef: SimRef; tables: number; machineGroups: 2 | 3; onPick: (id: HotspotId, x: number, y: number) => void }) {
  const [hide, setHide] = useState(hidden);
  const [hover, setHover] = useState<string | null>(null);
  const defs = useMemo(() => TABLES.slice(0, tables), [tables]);

  // cut away whichever walls stand between the camera and the floor
  useFrame(({ camera, controls }) => {
    const t = (controls as unknown as { target?: THREE.Vector3 } | null)?.target;
    const dx = camera.position.x - (t?.x ?? 9);
    const dz = camera.position.z - (t?.z ?? 7);
    const len = Math.hypot(dx, dz) || 1;
    const next = { back: -dz / len > 0.2, left: -dx / len > 0.2, front: dz / len > 0.2, right: dx / len > 0.2 };
    if (next.back !== hide.back || next.left !== hide.left || next.front !== hide.front || next.right !== hide.right) setHide(next);
  });

  const hot = { hover, setHover, onPick };
  return (
    <group>
      <Street />
      <Tree x={1.2} />
      <Tree x={19.2} />

      {/* floor */}
      <Blk a={[0, 0, -0.02]} b={[W, D, 0]} m="oakFloor" cast={false} />
      <Blk a={[12.1, 0, 0]} b={[W, 3.5, 0.006]} m="kitchenFloor" cast={false} />
      <Blk a={[COUNTER.x0, 2.3, 0]} b={[12.1, 3.5, 0.012]} m="rubber" cast={false} />
      <Blk a={[DOOR.x0 + 0.1, 11.1, 0]} b={[DOOR.x1 - 0.1, 11.85, 0.012]} m="coir" cast={false} />

      {/* low kerbs stay when a wall is cut away */}
      <Blk a={[-TH + 0.01, -TH + 0.01, 0]} b={[W + TH - 0.01, -0.01, 0.28]} m="concretePlain" />
      <Blk a={[-TH + 0.01, 0, 0]} b={[-0.01, D, 0.28]} m="concretePlain" />
      <Blk a={[W + 0.01, 0, 0]} b={[W + TH - 0.01, D, 0.28]} m="concretePlain" />
      <Blk a={[0, 11.93, 0]} b={[DOOR.x0, 12.07, 0.3]} m="concretePlain" />
      <Blk a={[DOOR.x1, 11.93, 0]} b={[W, 12.07, 0.3]} m="concretePlain" />

      <group visible={!hide.back}>
        <BackWall>{!hide.back && <Hot id="menu" label="Menu board · prices" a={[5.6, 0.04, 1.5]} b={[9.4, 0.12, 2.36]} {...hot} />}</BackWall>
      </group>
      <group visible={!hide.left}>
        <LeftWall />
      </group>
      <group visible={!hide.front}>
        <FrontWall />
      </group>
      <group visible={!hide.right}>
        <Blk a={[W, -TH, 0]} b={[W + TH, D, WH]} m="concrete" />
      </group>

      <Counter simRef={simRef} />
      <BackBench three={machineGroups === 3} simRef={simRef} />
      <Kitchen simRef={simRef} />
      {[6.5, 8.6, 10.7].map((x) => (
        <Pendant key={x} x={x} />
      ))}
      {defs.map((def) => (
        <Table key={def.id} def={def} simRef={simRef} />
      ))}
      <Plant x={0.6} y={11.3} />
      <Plant x={17.35} y={5.3} s={0.9} />
      <Plant x={4.1} y={0.6} s={1.1} />
      <Sign simRef={simRef} />

      {/* things you can click to change */}
      <Hot id="machine" label="Espresso machine · baristas" a={[machineGroups === 3 ? 7.4 : 8.4, 0.05, 0.9]} b={[11, 0.76, 1.5]} {...hot} />
      <Hot id="register" label="Register · floor staff" a={[5.05, 3.6, CZ]} b={[5.95, 4.3, CZ + 0.5]} {...hot} />
      <Hot id="pastry" label="Pastry case · daily order" a={[6.08, 3.64, CZ]} b={[7.92, 4.26, CZ + 0.54]} {...hot} />
      <Hot id="kitchen" label="Kitchen · cooks" a={[12.55, 0.03, 0]} b={[17.95, 0.84, 1.1]} {...hot} />
      <Hot id="door" label="Front door · opening hours" a={[9.1, 12.55, 0]} b={[9.8, 12.95, 0.85]} {...hot} />
      <Hot id="street" label="Street · trading conditions" a={[-1.5, 14.45, 0]} b={[20, 15.2, 0.03]} {...hot} />
      {defs.map((def) => (
        <Hot key={def.id} id="tables" label="Tables · seating" a={[def.cx - def.half, def.cy - def.half, 0.5]} b={[def.cx + def.half, def.cy + def.half, 0.64]} {...hot} />
      ))}
    </group>
  );
}
