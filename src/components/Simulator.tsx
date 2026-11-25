"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { CafeSim, Customer, Staff, finance } from "@/sim/engine";
import { Config, DAYPARTS, DAYS, DEFAULT_CONFIG, DayKey, Role, STREET, WAGES, WEATHER, arrivalsPerHour, dayInfo, fmtClock, fmtTime, money } from "@/sim/data";
import { DayResult, summarise } from "@/sim/insights";
import { LEGEND, VIEW, pick, render } from "@/sim/render";
import Controls from "./Controls";
import Metrics, { Snapshot } from "./Metrics";
import { DayReport, SourcesSheet, WeekReport } from "./Report";
import { Pill, Segmented } from "./ui";

const SPEEDS = [
  { value: 20, label: "Slow" },
  { value: 60, label: "1×" },
  { value: 120, label: "2×" },
  { value: 300, label: "5×" },
];

function snapshot(sim: CafeSim): Snapshot {
  const st = sim.stats;
  const util = {} as Record<Role, number | null>;
  const onShift = {} as Record<Role, number>;
  for (const r of ["barista", "foh", "kitchen"] as Role[]) {
    util[r] = st.shiftSec[r] > 120 ? st.busySec[r] / st.shiftSec[r] : null;
    onShift[r] = sim.staff.filter((s) => s.role === r && s.state !== "leaving").length;
  }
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
    f: finance(sim),
    people: st.people,
    arrived: st.arrivedPeople,
    coffees: st.sold.coffee,
    plates: st.sold.meal,
    pastries: st.sold.pastry,
    pastryLeft: sim.pastryLeft,
    pastryStock: sim.cfg.pastryStock,
    queue: sim.queue.reduce((a, c) => a + c.size, 0),
    expectedWait: sim.expectedWaitMin(),
    waiting,
    seatsUsed,
    seats: sim.tables.reduce((a, t) => a + t.def.seats.length, 0),
    dirty: sim.tables.filter((t) => t.state === "dirty").length,
    lost: { queue: st.lostQueue, gaveUp: st.lostGaveUp, noTable: st.lostNoTable },
    util,
    onShift,
    hours: st.hours.map((h) => ({ ...h })),
    openH: sim.openT / 3600,
    closeH: sim.closeT / 3600,
    under5: st.waitUnder5,
  };
}

function describe(sim: CafeSim, hit: { kind: "staff"; s: Staff } | { kind: "cust"; c: Customer }): { title: string; body: string } {
  if (hit.kind === "staff") {
    const s = hit.s;
    const who = s.isOwner ? `You, ${s.role === "foh" ? "on the register" : "on the machine"}` : WAGES[s.role].label;
    const t = s.task;
    const doing =
      s.state === "arriving" ? "Arriving for a shift" : s.state === "leaving" ? "Heading home" : !t ? "Free right now" : t.type === "order" ? "Taking an order" : t.type === "coffee" ? "Making coffee" : t.type === "meal" ? (t.step <= 2 ? "Prepping a plate" : t.step <= 4 ? "Cooking" : "Plating up") : t.type === "deliver" ? "Running an order to a table" : "Clearing a table";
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

export default function Simulator() {
  const [cfg, setCfg] = useState<Config>(DEFAULT_CONFIG);
  const [sim, setSim] = useState(() => new CafeSim(DEFAULT_CONFIG));
  const [snap, setSnap] = useState<Snapshot>(() => snapshot(sim));
  const [playing, setPlaying] = useState(true);
  const [speed, setSpeed] = useState(60);
  const [results, setResults] = useState<Partial<Record<DayKey, DayResult>>>({});
  const [modal, setModal] = useState<null | { kind: "day"; day: DayKey } | { kind: "week" } | { kind: "sources" }>(null);
  const [weekBusy, setWeekBusy] = useState(false);
  const [tip, setTip] = useState<null | { x: number; y: number; title: string; body: string }>(null);
  const [logTail, setLogTail] = useState(sim.log.slice(-3));

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const live = useRef({ playing, speed, scale: 1, reported: null as CafeSim | null, mouse: null as null | { x: number; y: number } });
  useEffect(() => {
    live.current.playing = playing;
    live.current.speed = speed;
  }, [playing, speed]);

  // fit the canvas to its stage
  useEffect(() => {
    const el = stageRef.current!;
    const cv = canvasRef.current!;
    const fit = () => {
      const r = el.getBoundingClientRect();
      const css = Math.max(0.3, Math.min(r.width / VIEW.w, r.height / VIEW.h));
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      cv.style.width = `${VIEW.w * css}px`;
      cv.style.height = `${VIEW.h * css}px`;
      cv.width = Math.round(VIEW.w * css * dpr);
      cv.height = Math.round(VIEW.h * css * dpr);
      live.current.scale = css * dpr;
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // the clock
  useEffect(() => {
    let raf = 0;
    let last = performance.now();
    let lastSnap = 0;
    const frame = (now: number) => {
      const L = live.current;
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      if (L.playing || sim.phase === "done") {
        let left = dt * (sim.phase === "done" ? 60 : L.speed);
        while (left > 0) {
          const s = Math.min(1, left);
          sim.step(s);
          left -= s;
        }
      }
      const cv = canvasRef.current;
      const ctx = cv?.getContext("2d");
      if (ctx) render(ctx, sim, L.scale);
      if (now - lastSnap > 220) {
        lastSnap = now;
        setSnap(snapshot(sim));
        setLogTail(sim.log.slice(-3));
        if (L.mouse && cv) {
          const css = cv.clientWidth / VIEW.w;
          const hit = pick(sim, L.mouse.x / css, L.mouse.y / css);
          setTip(hit ? { x: L.mouse.x, y: L.mouse.y, ...describe(sim, hit) } : null);
        }
        if (sim.phase === "done" && L.reported !== sim) {
          L.reported = sim;
          const r = summarise(sim);
          setResults((p) => ({ ...p, [r.day]: r }));
          setModal({ kind: "day", day: r.day });
        }
      }
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [sim]);

  const restart = useCallback((c: Config) => {
    setSim(new CafeSim(c));
    setPlaying(true);
    setModal(null);
  }, []);

  const change = useCallback(
    (next: Config) => {
      setCfg(next);
      if (next.day !== cfg.day || next.openAt !== cfg.openAt || sim.phase === "done") restart(next);
      else sim.setConfig(next);
    },
    [cfg, sim, restart],
  );

  const runWeek = () => {
    setWeekBusy(true);
    setPlaying(false);
    setTimeout(() => {
      const out: Partial<Record<DayKey, DayResult>> = {};
      for (const d of DAYS) {
        const s = new CafeSim({ ...cfg, day: d.key });
        s.runToEnd();
        out[d.key] = summarise(s);
      }
      setResults(out);
      setWeekBusy(false);
      setModal({ kind: "week" });
    }, 30);
  };

  const day = dayInfo(sim.cfg.day);
  const phaseLabel = snap.phase === "setup" ? `Setting up, doors open ${fmtTime(sim.cfg.openAt)}` : snap.phase === "open" ? `Open until ${fmtTime(sim.closeT / 3600)}` : snap.phase === "closing" ? "Doors closed, last orders" : "Closed";
  const weekDone = DAYS.filter((d) => results[d.key]).length;
  const weekProfit = DAYS.reduce((a, d) => a + (results[d.key]?.f.profit ?? 0), 0);

  return (
    <div className="flex min-h-screen flex-col lg:h-screen lg:overflow-hidden">
      <header className="flex flex-wrap items-center gap-x-5 gap-y-2 border-b border-ink bg-cream px-4 py-2.5">
        <div className="flex items-baseline gap-3">
          <h1 className="slab text-[22px] leading-none">Tradeoff Cafe Live</h1>
          <span className="hidden text-[13px] text-char sm:inline">Paperbark Coffee, a 26-seat corner cafe in Surry Hills</span>
        </div>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1" aria-label="This week so far">
            {DAYS.map((d) => {
              const r = results[d.key];
              const current = d.key === sim.cfg.day;
              return (
                <button
                  key={d.key}
                  onClick={() => (r ? setModal({ kind: "day", day: d.key }) : change({ ...cfg, day: d.key }))}
                  title={r ? `${d.long}: ${money(r.f.profit)} left for you. Open the report.` : `Run ${d.long}`}
                  className={`rounded-xl border px-2 py-1 text-center leading-tight ${current ? "border-ink bg-marigold" : r ? "border-ink bg-white hover:bg-marigold" : "border-ink/30 bg-transparent hover:border-ink"}`}
                >
                  <div className="text-[11px] font-bold">{d.short}</div>
                  <div className={`num text-[11px] ${r && r.f.profit < 0 ? "text-bad" : ""}`}>{r ? money(r.f.profit) : "–"}</div>
                </button>
              );
            })}
          </div>
          {weekDone > 1 && (
            <button onClick={() => setModal({ kind: "week" })} className="num rounded-xl border border-ink bg-white px-2 py-1 text-[11px] leading-tight hover:bg-marigold" title="Open the week report">
              <div className="font-sans font-bold">{weekDone === 7 ? "Week" : `${weekDone} days`}</div>
              {money(weekProfit)}
            </button>
          )}
          <Pill onClick={runWeek} disabled={weekBusy} title="Runs all seven days at once with the current settings">
            {weekBusy ? "Running the week" : "Run the whole week"}
          </Pill>
          <button onClick={() => setModal({ kind: "sources" })} className="text-[13px] underline decoration-marigold decoration-[3px] underline-offset-2 hover:bg-marigold">
            Where the numbers come from
          </button>
        </div>
      </header>

      <main className="grid min-h-0 flex-1 grid-cols-1 lg:grid-cols-[304px_minmax(0,1fr)_344px]">
        <aside className="thin-scroll order-2 border-ink lg:order-1 lg:overflow-y-auto lg:border-r" aria-label="Settings">
          <Controls cfg={cfg} onChange={change} />
        </aside>

        <section className="order-1 flex min-h-0 min-w-0 flex-col lg:order-2" aria-label="The cafe floor">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 pt-3">
            <div>
              <div className="slab num-clock text-[34px] leading-none">
                <span className="num font-[inherit]" style={{ fontFamily: "inherit" }}>
                  {snap.clock}
                </span>
              </div>
              <div className="mt-0.5 text-[12.5px] text-char">
                {day.long}, {WEATHER[sim.cfg.weather].label.toLowerCase()}
                {sim.cfg.street !== "normal" ? `, ${STREET[sim.cfg.street].label.toLowerCase()}` : ""}. {phaseLabel}.
              </div>
            </div>
            <div className="ml-auto flex flex-wrap items-center gap-2">
              <Pill primary onClick={() => (snap.phase === "done" ? restart(cfg) : setPlaying((p) => !p))}>{snap.phase === "done" ? "Run the day again" : playing ? "Pause" : "Play"}</Pill>
              <Segmented label="Speed" value={speed} onChange={setSpeed} options={SPEEDS} />
              <Pill
                disabled={snap.phase === "done"}
                onClick={() => {
                  sim.runToEnd();
                  setSnap(snapshot(sim));
                }}
                title="Jump straight to the end-of-day report"
              >
                Skip to close
              </Pill>
              <Pill onClick={() => restart(cfg)} title="Start this day again from set-up">
                Restart
              </Pill>
            </div>
          </div>

          <div
            ref={stageRef}
            className="relative min-h-[300px] flex-1 overflow-hidden"
            style={{ aspectRatio: undefined }}
            onMouseMove={(e) => {
              const cv = canvasRef.current!;
              const r = cv.getBoundingClientRect();
              live.current.mouse = { x: e.clientX - r.left, y: e.clientY - r.top };
            }}
            onMouseLeave={() => {
              live.current.mouse = null;
              setTip(null);
            }}
          >
            <div className="absolute inset-0 grid place-items-center">
              <div className="relative">
                <canvas ref={canvasRef} role="img" aria-label={`Live view of the cafe floor at ${snap.clock}: ${snap.queue} in line, ${snap.seatsUsed} seated, ${snap.people} served so far.`} />
                {tip && (
                  <div className="pointer-events-none absolute z-10 w-[210px] rounded-xl border border-ink bg-white px-2.5 py-1.5 text-[12px] leading-snug" style={{ left: Math.max(0, tip.x - 105), top: tip.y + 14 }}>
                    <div className="font-bold">{tip.title}</div>
                    <div className="text-char">{tip.body}</div>
                  </div>
                )}
              </div>
            </div>
            <Legend />
            {!playing && snap.phase !== "done" && (
              <div className="pointer-events-none absolute left-1/2 top-3 -translate-x-1/2 rounded-full border border-ink bg-white px-3 py-1 text-[12.5px] font-bold">Paused. Change anything, then press play.</div>
            )}
          </div>

          <div className="border-t border-ink/15 px-4 pb-3 pt-2">
            <Timeline sim={sim} snap={snap} />
            <ul className="mt-1.5 flex min-h-[18px] flex-wrap gap-x-5 gap-y-0.5 text-[12px]" aria-live="polite">
              {[...logTail].reverse().map((e, i) => (
                <li key={`${e.t}-${e.text}`} className={`${i === 0 ? "" : "text-char"} ${e.tone === "bad" && i === 0 ? "text-bad" : ""}`}>
                  <span className="num mr-1.5 text-char">{fmtClock(e.t)}</span>
                  {e.text}
                </li>
              ))}
            </ul>
          </div>
        </section>

        <aside className="thin-scroll order-3 border-ink lg:overflow-y-auto lg:border-l" aria-label="How the day is going">
          <Metrics s={snap} />
        </aside>
      </main>

      {modal?.kind === "day" && results[modal.day] && (
        <DayReport
          r={results[modal.day]!}
          onClose={() => setModal(null)}
          onReplay={() => {
            const c = { ...cfg, day: modal.day };
            setCfg(c);
            restart(c);
          }}
          onNext={() => {
            const next = DAYS[(DAYS.findIndex((x) => x.key === modal.day) + 1) % 7].key;
            const c = { ...cfg, day: next };
            setCfg(c);
            restart(c);
          }}
        />
      )}
      {modal?.kind === "week" && <WeekReport days={results} onClose={() => setModal(null)} onOpenDay={(d) => setModal({ kind: "day", day: d })} />}
      {modal?.kind === "sources" && <SourcesSheet onClose={() => setModal(null)} />}
    </div>
  );
}

function Dot({ body, apron, ring }: { body: string; apron?: string; ring?: boolean }) {
  return (
    <span className="relative inline-block h-[13px] w-[11px] rounded-t-full rounded-b-[3px] border border-ink align-[-2px]" style={{ background: body }}>
      {apron && <span className="absolute inset-x-[2px] bottom-0 top-[5px] rounded-t-[1px] border border-b-0 border-ink" style={{ background: apron }} />}
      {ring && <span className="absolute -top-[5px] left-1/2 h-[6px] w-[6px] -translate-x-1/2 rounded-full border border-ink bg-white" />}
    </span>
  );
}

function Legend() {
  const item = "flex items-center gap-1.5 whitespace-nowrap";
  return (
    <div className="absolute bottom-2 left-3 hidden max-w-[330px] flex-wrap gap-x-3 gap-y-1 rounded-2xl border border-ink/25 bg-cream/90 px-3 py-2 text-[11.5px] md:flex">
      <span className={item}>
        <Dot body={LEGEND.takeaway} /> Takeaway
      </span>
      <span className={item}>
        <Dot body={LEGEND.dinein} /> Dining in
      </span>
      <span className={item}>
        <Dot body="#ffd801" apron="#141412" /> You
      </span>
      <span className={item}>
        <Dot body="#1e1e1c" apron="#ffd801" /> Barista
      </span>
      <span className={item}>
        <Dot body="#1e1e1c" apron="#fff" /> Floor
      </span>
      <span className={item}>
        <Dot body="#fff" /> Cook
      </span>
      <span className={item}>
        <i className="inline-block h-2 w-2 rounded-full border border-ink" style={{ background: LEGEND.good }} />
        <i className="inline-block h-2 w-2 rounded-full border border-ink" style={{ background: LEGEND.warn }} />
        <i className="inline-block h-2 w-2 rounded-full border border-ink" style={{ background: LEGEND.bad }} />
        How long they have waited
      </span>
    </div>
  );
}

/** The day at a glance: expected footfall, the line so far, and the roster. */
function Timeline({ sim, snap }: { sim: CafeSim; snap: Snapshot }) {
  const Wd = 1000;
  const H = 58;
  const t0 = sim.startT / 3600;
  const t1 = sim.closeT / 3600 + 0.4;
  const x = (h: number) => ((h - t0) / (t1 - t0)) * Wd;
  const type = sim.dayType;
  const curve = useMemo(() => {
    const pts: [number, number][] = [];
    for (let h = snap.openH; h <= snap.closeH + 1e-6; h += 0.25) pts.push([h, arrivalsPerHour(type, h)]);
    return pts;
  }, [type, snap.openH, snap.closeH]);
  const max = Math.max(60, ...curve.map((p) => p[1]));
  const y = (v: number) => H - 14 - (v / max) * (H - 18);
  const area = `M${x(snap.openH)},${H - 14} ` + curve.map(([h, v]) => `L${x(h).toFixed(1)},${y(v).toFixed(1)}`).join(" ") + ` L${x(snap.closeH)},${H - 14} Z`;
  const q = sim.stats.queueSeries;
  let line = "";
  for (let i = 0; i < q.length; i += 2) {
    const h = t0 + i / 60;
    line += `${line ? "L" : "M"}${x(h).toFixed(1)},${(H - 14 - Math.min(1, (q[i] ?? 0) / 14) * (H - 18)).toFixed(1)} `;
  }
  const ticks: number[] = [];
  for (let h = Math.ceil(t0); h <= t1; h++) ticks.push(h);
  const now = Math.min(t1, snap.t / 3600);
  const parts = DAYPARTS.map((dp, i) => {
    const from = Math.max(snap.openH, i === 0 ? 0 : DAYPARTS[i - 1].until);
    const to = Math.min(snap.closeH, dp.until);
    const r = sim.cfg.roster[dp.key];
    return { key: dp.key, from, to, text: [r.barista && `${r.barista} barista${r.barista > 1 ? "s" : ""}`, r.foh && `${r.foh} floor`, r.kitchen && `${r.kitchen} cook${r.kitchen > 1 ? "s" : ""}`].filter(Boolean).join(", ") || "owner only" };
  }).filter((p) => p.to > p.from);
  return (
    <div>
      <svg viewBox={`0 0 ${Wd} ${H}`} className="block h-[58px] w-full" preserveAspectRatio="none" role="img" aria-label="Expected footfall through the day with the line length so far">
        <path d={area} fill="#ffd801" stroke="#000" strokeWidth="1" vectorEffect="non-scaling-stroke" />
        {parts.slice(1).map((p) => (
          <line key={p.key} x1={x(p.from)} x2={x(p.from)} y1={2} y2={H - 14} stroke="#000" strokeDasharray="3 3" strokeWidth="1" vectorEffect="non-scaling-stroke" />
        ))}
        {line && <path d={line} fill="none" stroke="#c22a1c" strokeWidth="1.75" vectorEffect="non-scaling-stroke" />}
        <line x1={0} x2={Wd} y1={H - 14} y2={H - 14} stroke="#000" strokeWidth="1" vectorEffect="non-scaling-stroke" />
        <rect x={x(now) - 1} y={0} width={2} height={H - 14} fill="#000" />
      </svg>
      <div className="relative h-[15px] text-[10.5px] text-char">
        {ticks.map((h) => (
          <span key={h} className="num absolute -translate-x-1/2" style={{ left: `${(x(h) / Wd) * 100}%`, top: -13 }}>
            {((h + 11) % 12) + 1}
            {h === 12 ? "pm" : ""}
          </span>
        ))}
        {parts.map((p) => (
          <span key={p.key} className="absolute truncate text-center text-ink" style={{ left: `${(x(p.from) / Wd) * 100}%`, width: `${((x(p.to) - x(p.from)) / Wd) * 100}%`, top: 1 }}>
            {p.text}
          </span>
        ))}
      </div>
      <div className="mt-0.5 flex gap-4 text-[11px] text-char">
        <span>
          <i className="mr-1 inline-block h-2 w-3 border border-ink bg-marigold align-[-1px]" />
          People expected through the door
        </span>
        <span>
          <i className="mr-1 inline-block h-[2px] w-3 bg-bad align-middle" />
          Length of the line
        </span>
      </div>
    </div>
  );
}
