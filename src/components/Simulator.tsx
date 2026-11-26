"use client";

import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { CafeSim, finance } from "@/sim/engine";
import { Config, DAYS, DEFAULT_CONFIG, Role, STREET, WAGES, WEATHER, arrivalsPerHour, dayInfo, fmtClock, fmtTime, money } from "@/sim/data";
import type { DayResult } from "@/sim/insights";
import { Scenario, dayKey, describeChanges, runDay, samePlan } from "@/sim/scenario";
import type { DragMode, HotspotId, PersonHit, Pointer, SceneApi } from "@/scene/CafeScene";
import ConfigPanel, { HotspotCard, PanelTab } from "./Controls";
import Insights, { Snapshot } from "./Insights";
import { ResultsSheet, SourcesSheet, diffText } from "./Report";
import { Button, Delta, Icon, Segmented } from "./ui";

const CafeScene = lazy(() => import("@/scene/CafeScene"));

const SPEEDS = [
  { value: 30, label: "0.5×" },
  { value: 60, label: "1×" },
  { value: 180, label: "3×" },
  { value: 600, label: "10×" },
];
const STORE = "tradeoff.plans.v1";

function snapshot(sim: CafeSim): Snapshot {
  const st = sim.stats;
  const f = finance(sim);
  const onShift = {} as Record<Role, number>;
  for (const r of ["barista", "foh", "kitchen"] as Role[]) onShift[r] = sim.staff.filter((s) => s.role === r && s.state !== "leaving").length;
  let seatsUsed = 0;
  let waiting = 0;
  for (const c of sim.customers) {
    if (c.state === "seated" || c.state === "eating") seatsUsed += c.size;
    if (c.state === "waitPickup" || c.state === "seated") waiting += c.size;
  }
  return {
    clock: sim.clock,
    t: sim.t,
    phase: sim.phase,
    takings: f.takings,
    profit: f.profit,
    people: st.people,
    arrived: st.arrivedPeople,
    avgWait: f.avgWait,
    queue: sim.queue.reduce((a, c) => a + c.size, 0),
    expectedWait: sim.expectedWaitMin(),
    waiting,
    seatsUsed,
    seats: sim.tables.reduce((a, t) => a + t.def.seats.length, 0),
    dirty: sim.tables.filter((t) => t.state === "dirty").length,
    lost: f.lostPeople,
    onShift,
    startH: sim.startT / 3600,
    openH: sim.openT / 3600,
    closeH: sim.closeT / 3600,
    queueSeries: st.queueSeries,
    lastEvent: sim.log[sim.log.length - 1] ?? null,
  };
}

const over = (sim: CafeSim) => sim.phase === "done";

/** Wind a day forward to clock time `t`, a second at a time like the forecast. */
function wind(sim: CafeSim, t: number): CafeSim {
  let guard = 0;
  while (!over(sim) && sim.t < t && guard++ < 200000) sim.step(1);
  return sim;
}
const simAt = (cfg: Config, t: number) => wind(new CafeSim(cfg), t);

function describe(sim: CafeSim, hit: PersonHit): { title: string; body: string } {
  if (hit.kind === "staff") {
    const s = hit.s;
    const who = s.isOwner ? `You, ${s.role === "foh" ? "on the register" : "on the machine"}` : WAGES[s.role].label;
    const t = s.task;
    const doing = s.state === "arriving" ? "Arriving for a shift" : s.state === "leaving" ? "Heading home" : !t ? "Free right now" : t.type === "order" ? "Taking an order" : t.type === "coffee" ? "Making coffee" : t.type === "meal" ? (t.step <= 2 ? "Prepping a plate" : t.step <= 4 ? "Cooking" : "Plating up") : t.type === "deliver" ? "Running an order to a table" : "Clearing a table";
    const busy = s.shiftSec > 120 ? ` Busy ${Math.round((s.busySec / s.shiftSec) * 100)}% of the shift.` : "";
    return { title: who, body: doing + "." + busy };
  }
  const c = hit.c;
  const mins = Math.max(0, (sim.t - c.tJoin) / 60).toFixed(0);
  const who = `${c.kind === "takeaway" ? "Takeaway" : "Dining in"}${c.size > 1 ? `, party of ${c.size}` : ""}`;
  const items = [c.order.coffee && `${c.order.coffee} coffee${c.order.coffee > 1 ? "s" : ""}`, c.order.drinks && `${c.order.drinks} cold drink${c.order.drinks > 1 ? "s" : ""}`, c.order.pastry && `${c.order.pastry} pastr${c.order.pastry > 1 ? "ies" : "y"}`, c.order.meal && `${c.order.meal} plate${c.order.meal > 1 ? "s" : ""}`].filter(Boolean).join(", ");
  const body =
    c.state === "arriving" ? "Walking up to the door." : c.state === "balking" ? "Took one look and is leaving." : c.state === "queue" ? `In line for ${mins} min.` : c.state === "ordering" ? "Ordering now." : c.state === "waitPickup" ? `Waiting on ${items}. ${mins} min so far.` : c.state === "toTable" ? "Heading to a table." : c.state === "seated" || c.state === "collecting" || c.state === "returning" ? `Waiting at the table for ${items}. ${mins} min so far.` : c.state === "eating" ? `Enjoying ${items}. Spent ${money(c.spend, 2)}.` : c.spend ? `Leaving. Spent ${money(c.spend, 2)}.` : "Leaving without buying.";
  return { title: who, body };
}

const noop = () => () => {};

export default function Simulator() {
  const mounted = useSyncExternalStore(
    noop,
    () => true,
    () => false,
  );
  const [cfg, setCfg] = useState<Config>(DEFAULT_CONFIG);
  const [applied, setApplied] = useState<Config>(DEFAULT_CONFIG);
  const [baseline, setBaseline] = useState<Config>(DEFAULT_CONFIG);
  const [saved, setSaved] = useState<Scenario[]>([]);
  const [firstSim] = useState(() => new CafeSim(DEFAULT_CONFIG));
  const simRef = useRef<CafeSim>(firstSim);
  const [snap, setSnap] = useState<Snapshot>(() => snapshot(firstSim));
  const [playing, setPlaying] = useState(true);
  const [speed, setSpeed] = useState(60);
  const [forecast, setForecast] = useState<{ key: string; plan: DayResult; base: DayResult } | null>(null);
  const [left, setLeft] = useState<PanelTab | null>(null);
  const [right, setRight] = useState(false);
  const [modal, setModal] = useState<null | "results" | "sources">(null);
  const [mode, setMode] = useState<DragMode>("rotate");
  const [tip, setTip] = useState<null | { x: number; y: number; title: string; body: string }>(null);
  const [pop, setPop] = useState<null | { id: HotspotId; x: number; y: number }>(null);

  const live = useRef({ playing, speed, applied });
  useEffect(() => {
    live.current = { playing, speed, applied };
  }, [playing, speed, applied]);
  const api = useRef<SceneApi | null>(null);
  const stage = useRef<HTMLDivElement>(null);
  const pointer = useRef<Pointer>({ pos: null, onPerson: () => {} });
  useEffect(() => {
    pointer.current.onPerson = (hit, x, y) => {
      if (!hit) return setTip((p) => (p ? null : p));
      const d = describe(simRef.current, hit);
      setTip((p) => (p && p.title === d.title && p.body === d.body && Math.abs(p.x - x) < 3 && Math.abs(p.y - y) < 3 ? p : { x, y, ...d }));
    };
  }, []);

  // ---------------------------------------------------- saved plans

  const loaded = useRef(false);
  useEffect(() => {
    try {
      const raw = JSON.parse(localStorage.getItem(STORE) ?? "null");
      // eslint-disable-next-line react-hooks/set-state-in-effect -- read once after hydration
      if (raw?.baseline?.roster) setBaseline({ ...DEFAULT_CONFIG, ...raw.baseline, day: DEFAULT_CONFIG.day });
      if (Array.isArray(raw?.saved)) setSaved(raw.saved.filter((s: Scenario) => s?.cfg?.roster && s.name));
    } catch {
      // storage is unavailable inside some embeds; plans then last for the session
    }
    loaded.current = true;
  }, []);
  useEffect(() => {
    if (!loaded.current) return;
    try {
      localStorage.setItem(STORE, JSON.stringify({ baseline, saved }));
    } catch {}
  }, [baseline, saved]);

  // -------------------------------------------------- full-day forecast

  const cache = useRef(new Map<string, DayResult>());
  const getDay = useCallback((c: Config): DayResult => {
    const key = dayKey(c);
    let r = cache.current.get(key);
    if (!r) {
      if (cache.current.size > 150) cache.current.clear();
      cache.current.set(key, (r = runDay(c)));
    }
    return r;
  }, []);

  const wantKey = `${dayKey(applied)}#${dayKey({ ...baseline, day: applied.day })}`;
  useEffect(() => {
    const id = setTimeout(() => setForecast({ key: wantKey, plan: getDay(applied), base: getDay({ ...baseline, day: applied.day }) }), 0);
    return () => clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- wantKey covers applied and baseline
  }, [wantKey, getDay]);

  // ------------------------------------------------------- the replay

  useEffect(() => {
    let raf = 0;
    let last = performance.now();
    let acc = 0;
    let lastSnap = 0;
    const frame = (now: number) => {
      const L = live.current;
      const sim = simRef.current;
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      if (sim.phase === "done") sim.step(dt * 60);
      else if (L.playing) {
        // whole seconds only, so the replay matches the forecast to the dollar
        acc += dt * L.speed;
        let n = Math.floor(acc);
        acc -= n;
        while (n-- > 0 && !over(sim)) sim.step(1);
      }
      if (now - lastSnap > 200) {
        lastSnap = now;
        setSnap(snapshot(sim));
        if (sim.phase === "done" && L.playing) setPlaying(false);
      }
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, []);

  const seek = useCallback((t: number) => {
    const sim = simRef.current;
    if (!over(sim) && t >= sim.t) wind(sim, t);
    else simRef.current = simAt(live.current.applied, t);
    setSnap(snapshot(simRef.current));
  }, []);

  // a changed plan replays the same moment of the day under the new settings
  const firstRun = useRef(true);
  useEffect(() => {
    if (firstRun.current) {
      firstRun.current = false;
      return;
    }
    const prev = simRef.current;
    const ended = over(prev);
    simRef.current = simAt(applied, ended ? 0 : prev.t);
    setSnap(snapshot(simRef.current));
    if (ended) setPlaying(true);
  }, [applied]);

  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const change = useCallback((next: Config) => {
    setCfg(next);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setApplied(next), 160);
  }, []);

  const restart = () => {
    simRef.current = new CafeSim(applied);
    setSnap(snapshot(simRef.current));
    setPlaying(true);
  };

  // ------------------------------------------------------------ derived

  const edited = !samePlan(cfg, baseline);
  const changes = useMemo(() => (edited ? describeChanges(baseline, cfg) : []), [edited, baseline, cfg]);
  const fresh = forecast && forecast.key === wantKey && cfg === applied ? forecast : null;
  const shown = forecast;
  const done = snap.phase === "done";
  const phaseLabel = snap.phase === "setup" ? `Setting up, doors open ${fmtTime(snap.openH)}` : snap.phase === "open" ? `Open until ${fmtTime(snap.closeH)}` : snap.phase === "closing" ? "Doors closed, last orders" : "Closed for the day";

  const conditions = `${applied.weather !== "sunny" ? `, ${WEATHER[applied.weather].label.toLowerCase()}` : ""}${applied.street !== "normal" ? `, ${STREET[applied.street].label.toLowerCase()}` : ""}`;
  const finding = shown ? (shown.plan.insights.find((i) => i.tone === "bad") ?? shown.plan.insights[0]) : undefined;
  const recent = snap.lastEvent && snap.t - snap.lastEvent.t < 900 && !done ? snap.lastEvent : null;

  const tiles: { label: string; value: string; delta: string | null; better: boolean; sub: string }[] = shown
    ? [
        { label: "Revenue", value: money(shown.plan.f.takings), delta: diffText(shown.plan.f.takings - shown.base.f.takings, "money"), better: shown.plan.f.takings > shown.base.f.takings, sub: `${money(snap.takings)} by ${snap.clock}` },
        { label: "Operating profit", value: money(shown.plan.f.profit), delta: diffText(shown.plan.f.profit - shown.base.f.profit, "money"), better: shown.plan.f.profit > shown.base.f.profit, sub: `${money(snap.profit)} by ${snap.clock}` },
        { label: "Customers", value: String(shown.plan.people), delta: diffText(shown.plan.people - shown.base.people, "count"), better: shown.plan.people > shown.base.people, sub: `${snap.people} served by ${snap.clock}` },
        { label: "Average wait", value: `${shown.plan.f.avgWait.toFixed(1)}m`, delta: diffText(shown.plan.f.avgWait - shown.base.f.avgWait, "min"), better: shown.plan.f.avgWait < shown.base.f.avgWait, sub: snap.people ? `${snap.avgWait.toFixed(1)} min so far` : "No orders yet" },
      ]
    : [
        { label: "Revenue", value: "–", delta: null, better: true, sub: "" },
        { label: "Operating profit", value: "–", delta: null, better: true, sub: "" },
        { label: "Customers", value: "–", delta: null, better: true, sub: "" },
        { label: "Average wait", value: "–", delta: null, better: true, sub: "" },
      ];

  return (
    <div className="flex h-screen min-h-[620px] flex-col overflow-hidden bg-canvas">
      <header className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b border-line bg-paper px-4 py-2">
        <div className="flex items-baseline gap-3">
          <div className="text-[17px] font-semibold tracking-[-0.02em]">tradeoff.</div>
          <h1 className="text-[13px] text-char">
            <span className="hidden lg:inline">Workspace / </span>
            <span className="text-ink">Surry Hills café</span>
          </h1>
        </div>
        <div className="flex items-center gap-2">
          <div className="hidden md:block">
            <Segmented label="Day of the week" size="sm" value={cfg.day} onChange={(v) => change({ ...cfg, day: v })} options={DAYS.map((d) => ({ value: d.key, label: d.short }))} />
          </div>
          <select aria-label="Day of the week" value={cfg.day} onChange={(e) => change({ ...cfg, day: e.target.value as Config["day"] })} className="rounded-full border border-oat bg-white px-2 py-1 text-[12.5px] md:hidden">
            {DAYS.map((d) => (
              <option key={d.key} value={d.key}>
                {d.long}
              </option>
            ))}
          </select>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="ghost" size="sm" icon="info" title="Where the numbers come from" onClick={() => setModal("sources")} />
          <Button icon="sliders" pressed={left === "plan"} onClick={() => setLeft(left === "plan" ? null : "plan")}>
            Configure
          </Button>
          <Button variant="primary" icon="chart" onClick={() => setModal("results")} title="This plan against your baseline, for the day and the whole week">
            Compare
          </Button>
        </div>
      </header>

      <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 border-b border-line bg-paper px-4 pb-1.5 pt-2.5" aria-label="Time of day">
        <div className="flex items-center gap-2.5">
          <button onClick={() => (done ? restart() : setPlaying((p) => !p))} aria-label={done ? "Replay the day" : playing ? "Pause" : "Play"} className="grid h-9 w-9 place-items-center rounded-full bg-ink text-white hover:bg-black">
            <Icon name={done ? "restart" : playing ? "pause" : "play"} size={16} fill={!done} />
          </button>
          <div className="w-[172px]">
            <div className="num text-[20px] font-semibold leading-none tracking-[-0.01em]">
              {snap.clock.replace(/(am|pm)/, " $1")}
              <span className="ml-1.5 text-[12.5px] font-normal text-char">{dayInfo(applied.day).long}</span>
            </div>
            <div className="mt-1 truncate text-[11.5px] text-char" title={phaseLabel + conditions}>
              {phaseLabel}
              {conditions}
            </div>
          </div>
        </div>
        <div className="order-last w-full md:order-none md:w-auto md:min-w-0 md:flex-1">
          <Timeline day={applied.day} snap={snap} onSeek={seek} hours={shown?.plan.hours} />
        </div>
        <div className="ml-auto flex items-center">
          <button onClick={() => setSpeed(SPEEDS[(SPEEDS.findIndex((s) => s.value === speed) + 1) % SPEEDS.length].value)} className="num rounded-full px-2 py-1 text-[12.5px] text-char hover:bg-ink/5 hover:text-ink" title="Change the playback speed">
            {SPEEDS.find((s) => s.value === speed)?.label} speed
          </button>
          <Button variant="ghost" size="sm" icon="skip" title="Skip to close" disabled={done} onClick={() => seek(1e9)} />
        </div>
      </div>

      <dl className={`grid grid-cols-2 border-b border-line bg-paper md:grid-cols-4 ${fresh ? "" : "[&_dd]:opacity-50"}`} aria-label="Full-day forecast for this plan">
        {tiles.map((t, i) => (
          <div key={t.label} className={`px-4 py-2 ${i > 0 ? "md:border-l" : ""} ${i % 2 ? "border-l" : ""} ${i > 1 ? "border-t md:border-t-0" : ""} border-line`}>
            <dt className="flex items-baseline justify-between text-[12px] text-char">
              {t.label}
              {i === 0 && <span className="text-[11px] text-oat">full-day forecast</span>}
              {i === 2 && shown && shown.plan.f.lostPeople > 0 && <span className="num text-[11px] text-bad">{shown.plan.f.lostPeople} walk away</span>}
            </dt>
            <dd className="mt-0.5 flex items-center gap-2 transition-opacity">
              <span className="num text-[21px] font-semibold leading-tight tracking-[-0.01em]">{t.value}</span>
              {edited && t.delta && <Delta text={t.delta} better={t.better} />}
            </dd>
            <div className="num text-[11.5px] text-char">{t.sub || " "}</div>
          </div>
        ))}
      </dl>

      <main className="relative flex min-h-0 flex-1">
        {left && (
          <aside className="absolute inset-y-0 left-0 z-20 w-[min(328px,90vw)] border-r border-line bg-paper shadow-xl lg:static lg:shadow-none" aria-label="Settings">
            <ConfigPanel cfg={cfg} onChange={change} getDay={getDay} tab={left} setTab={setLeft} onClose={() => setLeft(null)} onSources={() => setModal("sources")} />
          </aside>
        )}

        <section
          ref={stage}
          className="relative min-w-0 flex-1 overflow-hidden bg-stage"
          aria-label={`The café at ${snap.clock}: ${snap.queue} in line, ${snap.seatsUsed} seated, ${snap.people} served so far.`}
          onPointerMove={(e) => {
            const r = stage.current!.getBoundingClientRect();
            pointer.current.pos = { x: e.clientX - r.left, y: e.clientY - r.top };
          }}
          onPointerLeave={() => {
            pointer.current.pos = null;
            setTip(null);
          }}
        >
          {mounted && (
            <Suspense fallback={<div className="absolute inset-0 grid place-items-center text-[13px] text-char">Building the café…</div>}>
              <div className={`absolute inset-0 ${mode === "pan" ? "cursor-grab active:cursor-grabbing" : ""}`}>
                <CafeScene simRef={simRef} tables={applied.tables} machineGroups={applied.machineGroups} mode={mode} api={api} pointer={pointer} onPick={(id, x, y) => setPop({ id, x, y })} />
              </div>
            </Suspense>
          )}

          <div className="pointer-events-none absolute inset-x-3 top-3 flex items-start justify-between gap-2">
            <div className="pointer-events-auto flex gap-1.5">
              {!left && (
                <>
                  <Button icon="bulb" size="sm" onClick={() => setLeft("ideas")} title="Common changes and what each would do to profit">
                    What if…
                  </Button>
                  <span className="hidden sm:block">
                    <Button icon="panelLeft" size="sm" onClick={() => setLeft("assumptions")}>
                      Assumptions
                    </Button>
                  </span>
                </>
              )}
            </div>
            <div className="flex min-w-0 flex-col items-center gap-1.5">
              {edited && (
                <div className="pointer-events-auto flex items-center gap-2 rounded-full border border-line bg-paper py-1 pl-3.5 pr-1 text-[12.5px] shadow-sm" title={changes.map((c) => `${c.label}: ${c.from} → ${c.to}`).join("\n")}>
                  <span className="truncate">
                    {changes.length === 1 ? `${changes[0].label}: ${changes[0].from} → ${changes[0].to}` : `${changes.length} changes from baseline`}
                  </span>
                  {fresh && <Delta text={`${diffText(fresh.plan.f.profit - fresh.base.f.profit, "money") ?? "$0"} profit`} better={Math.abs(fresh.plan.f.profit - fresh.base.f.profit) < 1 ? null : fresh.plan.f.profit > fresh.base.f.profit} />}
                  <Button size="sm" variant="ghost" icon="undo" onClick={() => change({ ...baseline, day: cfg.day })} title="Go back to the baseline">
                    Undo
                  </Button>
                  <Button size="sm" variant="primary" onClick={() => setModal("results")}>
                    Compare
                  </Button>
                </div>
              )}
              {done && (
                <div className="pointer-events-auto flex items-center gap-2 rounded-full border border-line bg-paper py-1 pl-3.5 pr-1 text-[12.5px] shadow-sm">
                  <span>The day is done.</span>
                  {!edited && (
                    <Button size="sm" variant="primary" onClick={() => setModal("results")}>
                      See results
                    </Button>
                  )}
                  <Button size="sm" variant="ghost" icon="restart" title="Replay the day" onClick={restart} />
                </div>
              )}
            </div>
            <div className="pointer-events-auto">
              {!right && (
                <button onClick={() => setRight(true)} className="inline-flex h-7 max-w-[300px] items-center gap-1.5 rounded-full border border-oat bg-paper px-2.5 text-[12.5px] font-medium leading-none hover:border-ink" title="Open insights">
                  {finding && <span aria-hidden className={`h-2 w-2 shrink-0 rounded-full ${finding.tone === "bad" ? "bg-bad" : finding.tone === "good" ? "bg-green" : "bg-oat"}`} />}
                  <span className="hidden truncate lg:inline">{finding?.title ?? "Insights"}</span>
                  <span className="lg:hidden">Insights</span>
                  <Icon name="panelRight" size={14} />
                </button>
              )}
            </div>
          </div>

          {tip && !pop && (
            <div className="pointer-events-none absolute z-10 w-[210px] rounded-xl border border-line bg-paper px-2.5 py-1.5 text-[12px] leading-snug shadow-md" style={{ left: Math.max(4, tip.x - 105), top: tip.y + 18 }}>
              <div className="font-semibold">{tip.title}</div>
              <div className="text-char">{tip.body}</div>
            </div>
          )}

          <div className="pointer-events-none absolute inset-x-3 bottom-3 flex items-end justify-between gap-3">
            <p className={`hidden w-[220px] text-[11.5px] leading-snug xl:block ${recent?.tone === "bad" ? "text-bad" : "text-char"}`} aria-live="polite">
              {recent ? `${fmtClock(recent.t)} ${recent.text}` : "Click the machine, counter, kitchen, a table or the street to change it."}
            </p>
            <div className="pointer-events-auto mx-auto flex items-center gap-0.5 rounded-full border border-line bg-paper/95 p-1 shadow-sm xl:mx-0">
              <Button variant="ghost" size="sm" icon="move" pressed={mode === "pan"} onClick={() => setMode("pan")} title="Drag to pan">
                Pan
              </Button>
              <Button variant="ghost" size="sm" icon="orbit" pressed={mode === "rotate"} onClick={() => setMode("rotate")} title="Drag to rotate">
                Rotate
              </Button>
              <span className="mx-1 h-4 w-px bg-line" />
              <Button variant="ghost" size="sm" icon="minus" title="Zoom out" onClick={() => api.current?.zoom(1 / 1.3)} />
              <Button variant="ghost" size="sm" icon="plus" title="Zoom in" onClick={() => api.current?.zoom(1.3)} />
              <Button variant="ghost" size="sm" icon="left" title="Turn the model left" onClick={() => api.current?.rotate(-Math.PI / 4)} />
              <Button variant="ghost" size="sm" icon="right" title="Turn the model right" onClick={() => api.current?.rotate(Math.PI / 4)} />
              <Button variant="ghost" size="sm" icon="home" title="Reset the view" onClick={() => api.current?.reset()} />
            </div>
            <span className="hidden w-[220px] xl:block" />
          </div>
        </section>

        {right && (
          <aside className="absolute inset-y-0 right-0 z-20 w-[min(340px,90vw)] border-l border-line bg-paper shadow-xl lg:static lg:shadow-none" aria-label="Insights">
            <Insights r={shown?.plan ?? null} s={snap} onClose={() => setRight(false)} />
          </aside>
        )}
      </main>

      {pop && (
        <div className="fixed inset-0 z-40" onClick={() => setPop(null)}>
          <div className="absolute" style={{ left: Math.max(12, Math.min(pop.x - 150, (typeof window === "undefined" ? 1200 : window.innerWidth) - 312)), top: Math.max(12, Math.min(pop.y + 16, (typeof window === "undefined" ? 800 : window.innerHeight) - 360)) }} onClick={(e) => e.stopPropagation()}>
            <HotspotCard
              id={pop.id}
              cfg={cfg}
              onChange={change}
              onClose={() => setPop(null)}
              onMore={() => {
                setLeft(pop.id === "street" ? "assumptions" : "plan");
                setPop(null);
              }}
            />
          </div>
        </div>
      )}

      {modal === "results" && (
        <ResultsSheet
          cfg={cfg}
          baseline={baseline}
          saved={saved}
          getDay={getDay}
          onClose={() => setModal(null)}
          onSave={(name) => setSaved((p) => [...p.slice(-3), { id: `${Date.now()}`, name, cfg }])}
          onRemove={(id) => setSaved((p) => p.filter((s) => s.id !== id))}
          onLoad={(c) => change({ ...c, day: cfg.day })}
          onSetBaseline={() => setBaseline(cfg)}
          onRevert={() => change({ ...baseline, day: cfg.day })}
        />
      )}
      {modal === "sources" && <SourcesSheet onClose={() => setModal(null)} />}
    </div>
  );
}

/** The day at a glance: expected footfall, the line so far, and a playhead you can drag. */
function Timeline({ day, snap, onSeek, hours }: { day: Config["day"]; snap: Snapshot; onSeek: (t: number) => void; hours?: { lost: number }[] }) {
  const Wd = 1000;
  const H = 44;
  const t0 = snap.startH;
  const t1 = snap.closeH + 0.4;
  const x = (h: number) => ((h - t0) / (t1 - t0)) * Wd;
  const type = dayInfo(day).type;
  const curve = useMemo(() => {
    const pts: [number, number][] = [];
    for (let h = snap.openH; h <= snap.closeH + 1e-6; h += 0.25) pts.push([h, arrivalsPerHour(type, h)]);
    return pts;
  }, [type, snap.openH, snap.closeH]);
  const max = Math.max(60, ...curve.map((p) => p[1]));
  const y = (v: number) => H - 2 - (v / max) * (H - 10);
  const top = curve.map(([h, v], i) => `${i ? "L" : "M"}${x(h).toFixed(1)},${y(v).toFixed(1)}`).join(" ");
  const area = `${top} L${x(snap.closeH)},${H} L${x(snap.openH)},${H} Z`;
  const q = snap.queueSeries;
  let line = "";
  for (let i = 0; i < q.length; i += 2) line += `${line ? "L" : "M"}${x(t0 + i / 60).toFixed(1)},${(H - 2 - Math.min(1, (q[i] ?? 0) / 14) * (H - 10)).toFixed(1)} `;
  const ticks: number[] = [];
  for (let h = Math.ceil(t0); h <= t1; h++) if (h % 2 === 0) ticks.push(h);
  const now = Math.min(t1, snap.t / 3600);
  const nowY = y(now >= snap.openH && now <= snap.closeH ? arrivalsPerHour(type, now) : 0);

  const walkouts: [number, number][] = [];
  (hours ?? []).forEach((v, h) => {
    if (v.lost > 0 && h + 0.5 > t0 && h + 0.5 < t1) walkouts.push([h, v.lost]);
  });

  const box = useRef<HTMLDivElement>(null);
  const pending = useRef<number | null>(null);
  const drag = (e: React.PointerEvent) => {
    const r = box.current!.getBoundingClientRect();
    const h = t0 + Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) * (t1 - t0);
    if (pending.current === null) requestAnimationFrame(() => {
      if (pending.current !== null) onSeek(pending.current * 3600);
      pending.current = null;
    });
    pending.current = h;
  };

  return (
    <div>
      <div
        ref={box}
        role="slider"
        tabIndex={0}
        aria-label="Time of day"
        aria-valuemin={Math.round(t0 * 60)}
        aria-valuemax={Math.round(t1 * 60)}
        aria-valuenow={Math.round(now * 60)}
        aria-valuetext={snap.clock}
        className="relative cursor-ew-resize touch-none"
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          drag(e);
        }}
        onPointerMove={(e) => e.buttons === 1 && drag(e)}
        onKeyDown={(e) => {
          if (e.key === "ArrowRight") onSeek(snap.t + 900);
          if (e.key === "ArrowLeft") onSeek(Math.max(t0 * 3600, snap.t - 900));
        }}
      >
        <svg viewBox={`0 0 ${Wd} ${H}`} className="block h-[44px] w-full" preserveAspectRatio="none" aria-hidden>
          <path d={area} fill="#e3ece5" />
          <path d={top} fill="none" stroke="#4c7a5c" strokeWidth="1.5" vectorEffect="non-scaling-stroke" />
          {line && <path d={line} fill="none" stroke="#b4472f" strokeWidth="1.25" vectorEffect="non-scaling-stroke" opacity="0.85" />}
          <line x1={0} x2={Wd} y1={H - 0.5} y2={H - 0.5} stroke="#e2dfd7" strokeWidth="1" vectorEffect="non-scaling-stroke" />
          <line x1={x(now)} x2={x(now)} y1={0} y2={H} stroke="#2a2927" strokeDasharray="3 3" strokeWidth="1" vectorEffect="non-scaling-stroke" />
        </svg>
        {walkouts.map(([h, n]) => (
          <span key={h} className="num pointer-events-none absolute top-0 -translate-x-1/2 rounded-full bg-bad-soft px-1 text-[10px] font-medium leading-[14px] text-bad" style={{ left: `${(x(h + 0.5) / Wd) * 100}%` }} title={`${n} walked away around ${fmtTime(h)}`}>
            −{n}
          </span>
        ))}
        <span className="pointer-events-none absolute h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-paper bg-ink" style={{ left: `${(x(now) / Wd) * 100}%`, top: `${(nowY / H) * 100}%` }} />
      </div>
      <div className="relative mt-1 h-[15px] text-[10.5px] text-char">
        {ticks.map((h) => (
          <span key={h} className="num absolute -translate-x-1/2 whitespace-nowrap" style={{ left: `${(x(h) / Wd) * 100}%` }}>
            {((h + 11) % 12) + 1} {h >= 12 ? "pm" : "am"}
          </span>
        ))}
        <span className="absolute right-0 hidden gap-3 bg-paper pl-2 sm:flex">
          <span>
            <i className="mr-1 inline-block h-[2px] w-3 bg-green align-middle" />
            People expected
          </span>
          <span>
            <i className="mr-1 inline-block h-[2px] w-3 bg-bad align-middle" />
            Length of the line
          </span>
          {walkouts.length > 0 && (
            <span>
              <i className="mr-1 inline-block h-2 w-2 rounded-full bg-bad-soft align-middle ring-1 ring-bad/40" />
              Walked away
            </span>
          )}
        </span>
      </div>
    </div>
  );
}
