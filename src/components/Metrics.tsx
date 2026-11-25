"use client";

import type { Finance, HourStat } from "@/sim/engine";
import { BENCHMARKS, Role, WAGES, fmtTime, money } from "@/sim/data";

export interface Snapshot {
  clock: string;
  t: number;
  phase: "setup" | "open" | "closing" | "done";
  f: Finance;
  people: number;
  arrived: number;
  coffees: number;
  plates: number;
  pastries: number;
  pastryLeft: number;
  pastryStock: number;
  queue: number;
  expectedWait: number;
  waiting: number;
  seatsUsed: number;
  seats: number;
  dirty: number;
  lost: { queue: number; gaveUp: number; noTable: number };
  util: Record<Role, number | null>;
  onShift: Record<Role, number>;
  hours: HourStat[];
  openH: number;
  closeH: number;
  under5: number;
}

function Tile({ label, value, sub, tone }: { label: string; value: string; sub?: string; tone?: "good" | "bad" }) {
  return (
    <div className="rounded-2xl border border-ink bg-paper px-3 py-2.5">
      <div className="text-[12px] text-char">{label}</div>
      <div className={`num text-[24px] leading-tight ${tone === "bad" ? "text-bad" : tone === "good" ? "text-good" : ""}`}>{value}</div>
      {sub && <div className="text-[11.5px] leading-snug text-char">{sub}</div>}
    </div>
  );
}

/** A share-of-sales bar with the usual industry band marked on the track. */
function Band({ label, pct, lo, hi, amount, live }: { label: string; pct: number; lo: number; hi: number; amount: number; live: boolean }) {
  const max = 60;
  const x = (v: number) => `${Math.min(100, (v / max) * 100)}%`;
  const state = !live ? "none" : pct > hi + 0.5 ? "over" : pct < lo - 0.5 ? "under" : "in";
  return (
    <div>
      <div className="flex items-baseline justify-between text-[13px]">
        <span className="font-medium">{label}</span>
        <span>
          <span className="num">{live ? `${pct.toFixed(0)}%` : "–"}</span>
          <span className="num ml-2 text-[11.5px] text-char">{money(amount)}</span>
        </span>
      </div>
      <div className="relative mt-1 h-3.5 rounded-full border border-ink bg-white">
        <div className="absolute inset-y-0 bg-marigold/45" style={{ left: x(lo), width: `calc(${x(hi)} - ${x(lo)})` }} title={`Usual range ${lo}–${hi}%`} />
        {live && <div className={`absolute top-[-3px] h-[18px] w-[5px] -translate-x-1/2 rounded-full border border-ink ${state === "over" ? "bg-bad" : "bg-ink"}`} style={{ left: x(pct) }} />}
      </div>
      <div className="mt-0.5 flex justify-between text-[11px] text-char">
        <span>
          Usual {lo}–{hi}%
        </span>
        <span className={state === "over" ? "font-bold text-bad" : ""}>{state === "over" ? "Above the usual range" : state === "under" ? "Below the usual range" : state === "in" ? "In range" : ""}</span>
      </div>
    </div>
  );
}

function Hourly({ s }: { s: Snapshot }) {
  const h0 = Math.floor(s.openH);
  const h1 = Math.ceil(s.closeH);
  const hrs = Array.from({ length: h1 - h0 }, (_, i) => h0 + i);
  const max = Math.max(200, ...hrs.map((h) => s.hours[h].revenue));
  const top = Math.ceil(max / 100) * 100;
  const now = s.t / 3600;
  return (
    <div>
      <div className="flex items-end gap-[3px]" style={{ height: 92 }}>
        {hrs.map((h) => {
          const v = s.hours[h];
          const future = h > now;
          return (
            <div key={h} className="group relative flex h-full flex-1 flex-col justify-end" title={`${fmtTime(h)}: ${money(v.revenue)} from ${v.served} people${v.lost ? `, ${v.lost} walked away` : ""}`}>
              {v.lost > 0 && <div className="num mb-0.5 text-center text-[10px] font-medium leading-none text-bad">−{v.lost}</div>}
              <div className={`w-full rounded-t-[3px] border border-b-0 border-ink ${future ? "border-dashed border-oat bg-transparent" : h === Math.floor(now) && s.phase !== "done" ? "bg-marigold" : "bg-ink"}`} style={{ height: `${Math.max(future ? 0 : 2, (v.revenue / top) * 74)}px` }} />
            </div>
          );
        })}
      </div>
      <div className="flex gap-[3px] border-t border-ink pt-0.5">
        {hrs.map((h) => (
          <div key={h} className="num flex-1 text-center text-[10px] text-char">
            {((h + 11) % 12) + 1}
          </div>
        ))}
      </div>
      <div className="mt-1 flex justify-between text-[11px] text-char">
        <span>Takings each hour, tallest bar {money(Math.max(...hrs.map((h) => s.hours[h].revenue)))}</span>
        <span className="text-bad">Red: walked away</span>
      </div>
    </div>
  );
}

export default function Metrics({ s }: { s: Snapshot }) {
  const f = s.f;
  const live = f.revenueEx > 150;
  const lost = f.lostPeople;
  const stars = f.rating;
  return (
    <div className="space-y-4 px-4 py-4">
      <div className="grid grid-cols-2 gap-2">
        <Tile label="Takings today" value={money(f.takings)} sub={`${money(f.avgSpendPerson, 2)} a head, GST included`} />
        <Tile label="Left for you so far" value={money(f.profit)} tone={f.profit < 0 ? "bad" : "good"} sub="After stock, wages, rent and bills" />
        <Tile label="People served" value={String(s.people)} sub={`${s.arrived} came to the door`} />
        <Tile label="Average wait" value={s.people ? `${f.avgWait.toFixed(1)} min` : "–"} tone={f.avgWait > 6.5 ? "bad" : undefined} sub={s.people ? `${Math.round((s.under5 / Math.max(1, s.people)) * 100)}% served quickly` : "Line to order in hand"} />
      </div>

      <div className={`rounded-2xl border border-ink px-3 py-2.5 ${lost > 0 ? "bg-[#ffe3de]" : "bg-paper"}`}>
        <div className="flex items-baseline justify-between">
          <h3 className="slab text-[15px]">Walked away</h3>
          <div className="num text-[15px]">
            {lost} {lost === 1 ? "person" : "people"}, about {money(f.lostRevenue)}
          </div>
        </div>
        <div className="mt-0.5 text-[12px] text-char">
          {lost === 0 ? "Nobody has left without buying." : [s.lost.queue && `${s.lost.queue} saw the line and kept walking`, s.lost.gaveUp && `${s.lost.gaveUp} gave up in the line`, s.lost.noTable && `${s.lost.noTable} found no table`].filter(Boolean).join(", ") + "."}
        </div>
      </div>

      <div>
        <h3 className="slab text-[15px]">Right now</h3>
        <dl className="mt-1.5 grid grid-cols-3 gap-2 text-center">
          {[
            [String(s.queue), "in line"],
            [String(s.waiting), "waiting on orders"],
            [`${s.seatsUsed}/${s.seats}`, "seats taken"],
          ].map(([v, l]) => (
            <div key={l} className="rounded-xl border border-ink/25 bg-paper py-1.5">
              <dd className="num text-[18px] leading-tight">{v}</dd>
              <dt className="text-[11px] text-char">{l}</dt>
            </div>
          ))}
        </dl>
        <p className="mt-1.5 text-[12px] text-char">
          Someone joining now would wait about <span className="num text-ink">{s.expectedWait.toFixed(1)} min</span> for a coffee.{s.dirty > 0 ? ` ${s.dirty} ${s.dirty === 1 ? "table needs" : "tables need"} clearing.` : ""}
        </p>
      </div>

      <div className="space-y-2.5">
        <h3 className="slab text-[15px]">Where each dollar of sales goes</h3>
        <Band label="Stock and waste" pct={f.cogsPct} lo={BENCHMARKS.cogs.lo} hi={BENCHMARKS.cogs.hi} amount={f.cogs} live={live} />
        <Band label="Wages and super" pct={f.labourPct} lo={BENCHMARKS.labour.lo} hi={BENCHMARKS.labour.hi} amount={f.labour} live={live} />
        <Band label="Rent" pct={f.rentPct} lo={BENCHMARKS.rent.lo} hi={BENCHMARKS.rent.hi} amount={f.rent} live={live} />
        <p className="text-[11px] text-char">Usual ranges are the tax office benchmarks for coffee shops turning over more than $600k.</p>
      </div>

      <div>
        <h3 className="slab text-[15px]">Through the day</h3>
        <div className="mt-2">
          <Hourly s={s} />
        </div>
      </div>

      <div>
        <h3 className="slab text-[15px]">How busy your staff are</h3>
        <div className="mt-1.5 space-y-1.5">
          {(Object.keys(WAGES) as Role[]).map((r) => {
            const u = s.util[r];
            return (
              <div key={r} className="grid grid-cols-[104px_1fr_40px] items-center gap-2 text-[12.5px]">
                <span>
                  {WAGES[r].label} <span className="num text-char">×{s.onShift[r]}</span>
                </span>
                <div className="h-2.5 overflow-hidden rounded-full border border-ink bg-white">
                  <div className={`h-full ${u !== null && u > 0.85 ? "bg-bad" : "bg-ink"}`} style={{ width: `${Math.round((u ?? 0) * 100)}%` }} />
                </div>
                <span className="num text-right">{u === null ? "–" : `${Math.round(u * 100)}%`}</span>
              </div>
            );
          })}
        </div>
        <p className="mt-1 text-[11px] text-char">Share of time on shift spent on a task. Under 30% is slack; over 85% means no breathing room.</p>
      </div>

      <div className="grid grid-cols-2 gap-x-4 gap-y-1 border-t border-ink/15 pt-3 text-[12.5px]">
        {[
          ["Coffees made", String(s.coffees)],
          ["Beans used", `${f.beansKg.toFixed(1)} kg`],
          ["Plates from the kitchen", String(s.plates)],
          ["Pastries left", `${s.pastryLeft} of ${s.pastryStock}`],
          ["Average sale", money(f.avgTicket, 2)],
          ["Customer rating", stars ? `${stars.toFixed(1)} of 5` : "–"],
        ].map(([l, v]) => (
          <div key={l} className="flex justify-between gap-2">
            <span className="text-char">{l}</span>
            <span className="num">{v}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
