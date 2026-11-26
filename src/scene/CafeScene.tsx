"use client";

import { OrbitControls } from "@react-three/drei";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { EffectComposer, N8AO, ToneMapping } from "@react-three/postprocessing";
import { ToneMappingMode } from "postprocessing";
import { MutableRefObject, useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import type { CafeSim } from "@/sim/engine";
import type { Weather } from "@/sim/data";
import Building, { HotspotId } from "./Building";
import People, { Pointer } from "./People";

export type { HotspotId } from "./Building";
export type { PersonHit, Pointer } from "./People";
export { PEOPLE } from "./People";

export type DragMode = "rotate" | "pan";
export interface SceneApi {
  zoom: (factor: number) => void;
  rotate: (radians: number) => void;
  reset: () => void;
}

const BG = "#eceae5";
const TARGET = new THREE.Vector3(9, 0.3, 8.1);
const AZIMUTH = Math.PI / 4;
const POLAR = 0.96; // close to true isometric
const DIST = 60;

type Controls = {
  target: THREE.Vector3;
  update: () => void;
  getAzimuthalAngle: () => number;
  getPolarAngle: () => number;
  setAzimuthalAngle: (a: number) => void;
  setPolarAngle: (a: number) => void;
  minZoom: number;
  maxZoom: number;
};

/** Keeps the model framed as the stage resizes and exposes camera moves. */
function Rig({ api, mode }: { api: MutableRefObject<SceneApi | null>; mode: DragMode }) {
  const camera = useThree((s) => s.camera) as THREE.OrthographicCamera;
  const size = useThree((s) => s.size);
  const controls = useRef<Controls | null>(null);
  const fit = useRef(0);
  const goal = useRef<{ zoom?: number; az?: number; polar?: number; target?: THREE.Vector3 }>({});

  useEffect(() => {
    // the model is about 31 units across and 21 tall from this angle
    const next = Math.min(size.width / 30, size.height / 19.5);
    camera.zoom = fit.current ? (camera.zoom * next) / fit.current : next;
    fit.current = next;
    camera.updateProjectionMatrix();
    if (controls.current) {
      controls.current.minZoom = next * 0.7;
      controls.current.maxZoom = next * 5;
    }
  }, [camera, size]);

  useEffect(() => {
    api.current = {
      zoom: (f) => {
        goal.current.zoom = Math.max(fit.current * 0.7, Math.min(fit.current * 5, (goal.current.zoom ?? camera.zoom) * f));
      },
      rotate: (r) => {
        const c = controls.current;
        if (c) goal.current.az = (goal.current.az ?? c.getAzimuthalAngle()) + r;
      },
      reset: () => {
        goal.current = { zoom: fit.current, az: AZIMUTH, polar: POLAR, target: TARGET.clone() };
      },
    };
    return () => {
      api.current = null;
    };
  }, [api, camera]);

  useFrame((_, dt) => {
    const g = goal.current;
    const c = controls.current;
    const k = 1 - Math.exp(-dt * 9);
    if (g.zoom !== undefined) {
      camera.zoom += (g.zoom - camera.zoom) * k;
      if (Math.abs(g.zoom - camera.zoom) < 0.01) g.zoom = undefined;
      camera.updateProjectionMatrix();
    }
    if (!c) return;
    if (g.az !== undefined) {
      let d = g.az - c.getAzimuthalAngle();
      while (d > Math.PI) d -= Math.PI * 2;
      while (d < -Math.PI) d += Math.PI * 2;
      c.setAzimuthalAngle(c.getAzimuthalAngle() + d * k);
      if (Math.abs(d) < 0.002) g.az = undefined;
    }
    if (g.polar !== undefined) {
      const d = g.polar - c.getPolarAngle();
      c.setPolarAngle(c.getPolarAngle() + d * k);
      if (Math.abs(d) < 0.002) g.polar = undefined;
    }
    if (g.target) {
      c.target.lerp(g.target, k);
      if (c.target.distanceTo(g.target) < 0.01) g.target = undefined;
    }
  });

  const rotate = mode === "rotate";
  return (
    <OrbitControls
      ref={controls as never}
      makeDefault
      target={TARGET}
      enableDamping
      dampingFactor={0.12}
      zoomToCursor
      minPolarAngle={0.25}
      maxPolarAngle={1.35}
      mouseButtons={{ LEFT: rotate ? THREE.MOUSE.ROTATE : THREE.MOUSE.PAN, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: rotate ? THREE.MOUSE.PAN : THREE.MOUSE.ROTATE }}
      touches={{ ONE: rotate ? THREE.TOUCH.ROTATE : THREE.TOUCH.PAN, TWO: THREE.TOUCH.DOLLY_PAN }}
    />
  );
}

const SKY: Record<Weather, { sun: number; fill: number; tint: string }> = {
  sunny: { sun: 2.6, fill: 0.75, tint: "#fff3e0" },
  overcast: { sun: 0.9, fill: 1.25, tint: "#eef1f4" },
  rain: { sun: 0.45, fill: 1.3, tint: "#dfe6ee" },
  heat: { sun: 3.1, fill: 0.7, tint: "#ffe9c8" },
};

/** Daylight that tracks the simulated clock and the weather. */
function Daylight({ simRef }: { simRef: MutableRefObject<CafeSim> }) {
  const sun = useRef<THREE.DirectionalLight>(null);
  const hemi = useRef<THREE.HemisphereLight>(null);
  const scene = useThree((s) => s.scene);
  const gl = useThree((s) => s.gl);
  const tint = useMemo(() => new THREE.Color(), []);

  useEffect(() => {
    const pmrem = new THREE.PMREMGenerator(gl);
    const env = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = env;
    scene.environmentIntensity = 0.45;
    return () => {
      scene.environment = null;
      env.dispose();
      pmrem.dispose();
    };
  }, [gl, scene]);

  useFrame(() => {
    const sim = simRef.current;
    const s = sun.current;
    const h = hemi.current;
    if (!s || !h) return;
    const sky = SKY[sim.cfg.weather];
    const hour = sim.t / 3600;
    // east in the morning, west by close; low sun is warmer and weaker
    const p = Math.max(0, Math.min(1, (hour - 5.5) / 12.5));
    const height = 0.35 + Math.sin(p * Math.PI) * 0.65;
    s.position.set(9 - 16 + p * 20, 9 + height * 15, 7 + 13 - p * 5);
    const low = 1 - height;
    tint.set(sky.tint).lerp(new THREE.Color(p < 0.5 ? "#dfe6ff" : "#ffc48a"), low * 0.9);
    s.color.copy(tint);
    s.intensity = sky.sun * (0.55 + height * 0.45);
    h.intensity = sky.fill * (0.75 + height * 0.25);
  });

  return (
    <>
      <hemisphereLight ref={hemi} args={["#ffffff", "#cfc8bb", 0.8]} />
      <directionalLight ref={sun} castShadow position={[-4, 22, 18]} intensity={2.4} shadow-mapSize={[2048, 2048]} shadow-bias={-0.0004} shadow-normalBias={0.04}>
        <orthographicCamera attach="shadow-camera" args={[-22, 22, 18, -18, 1, 80]} />
      </directionalLight>
      <object3D position={[9, 0, 7]} ref={(o) => void (o && sun.current && (sun.current.target = o))} />
    </>
  );
}

export default function CafeScene({ simRef, tables, machineGroups, mode, api, pointer, onPick }: { simRef: MutableRefObject<CafeSim>; tables: number; machineGroups: 2 | 3; mode: DragMode; api: MutableRefObject<SceneApi | null>; pointer: MutableRefObject<Pointer>; onPick: (id: HotspotId, x: number, y: number) => void }) {
  const position = useMemo(() => new THREE.Vector3().setFromSphericalCoords(DIST, POLAR, AZIMUTH).add(TARGET), []);
  return (
    <Canvas orthographic shadows dpr={[1, 2]} camera={{ position, near: 0.1, far: 200, zoom: 40 }} gl={{ antialias: true, powerPreference: "high-performance" }} style={{ touchAction: "none" }}>
      <color attach="background" args={[BG]} />
      <Daylight simRef={simRef} />
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[9, -0.021, 8]} receiveShadow>
        <planeGeometry args={[240, 240]} />
        <shadowMaterial transparent opacity={0.22} />
      </mesh>
      <Building simRef={simRef} tables={tables} machineGroups={machineGroups} onPick={onPick} />
      <People simRef={simRef} pointer={pointer} />
      <Rig api={api} mode={mode} />
      <EffectComposer multisampling={4} enableNormalPass={false}>
        <N8AO aoRadius={1.1} distanceFalloff={0.6} intensity={2.4} quality="medium" halfRes color="#3a2f24" />
        <ToneMapping mode={ToneMappingMode.NEUTRAL} />
      </EffectComposer>
    </Canvas>
  );
}
