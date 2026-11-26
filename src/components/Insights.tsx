"use client";

import { BENCHMARKS, Role, WAGES, fmtTime, money } from "@/sim/data";
import type { DayResult } from "@/sim/insights";
import { PEOPLE } from "@/scene/CafeScene";
import { Button } from "./ui";

/** What the floor looks like at this moment of the replay. */
export interface Snapshot {
  clock: string;
  t: number;
  phase: "setup" | "open" | "closing" | "done";
  takings: number;
  profit: number;
  people: number;
  arrived: number;
  avgWait: number;
  queue: number;
  expectedWait: number;
  waiting: number;
  seatsUsed: number;
  seats: number;
  dirty: number;
  lost: number;
  onShift: Record<Role, number>;
  startH: number;
  openH: number;
  closeH: number;
  queueSeries: number[];
  lastEvent: { t: number; text: string; tone: "info" | "good" | "bad" } | null;
}

function Heading({ children }: { children: React.ReactNode }) {
  return <h3 className="text-[11px] font-semibold uppercase tracking-[0.08em] text-char">{children}</h3>;
}

/** A share-of-sales bar with the usual industry band marked on the track. */
function Band({ label, pct, lo, hi, amount }: { label: string; pct: number; lo: number; hi: number; amount: number }) {
  const max = 60;
  const x = (v: number) => `${Math.min(100, (v / max) * 100)}%`;
  const state = pct > hi + 0.5 ? "over" : pct < lo - 0.5 ? "under" : "in";
  return (
    <div>
      <div className="flex items-baseline justify-between text-[13px]">
        <span className="font-medium">{label}</span>
        <span>
          <span className="num">{pct.toFixed(0)}%</span>
          <span className="num ml-2 text-[11.5px] text-char">{money(amount)}</span>
        </span>
      </div>
      <div className="relative mt-1.5 h-2 rounded-full bg-ink/8">
        <div className="absolute inset-y-0 rounded-full bg-green/30" style={{ left: x(lo), width: `calc(${x(hi)} - ${x(lo)})` }} title={`Usual range ${lo}–${hi}%`} />
        <div className={`absolute top-[-3px] h-[14px] w-[3px] -translate-x-1/2 rounded-full ${state === "over" ? "bg-bad" : "bg-ink"}`} style={{ left: x(pct) }} />
      </div>
      <div className="mt-1 flex justify-between text-[11px] text-char">
        <span>
          Usual {lo}–{hi}%
        </span>
        <span className={state === "over" ? "font-medium text-bad" : ""}>{state === "over" ? "Above the usual range" : state === "under" ? "Below the usual range" : "In range"}</span>
      </div>
    </div>
  );
}

function Hourly({ r, now }: { r: DayResult; now: number }) {
  const h0 = Math.floor(r.cfg.openAt);
  const h1 = Math.ceil(r.cfg.closeAt);
  const hrs = Array.from({ length: Math.max(1, h1 - h0) }, (_, i) => h0 + i);
  const top = Math.ceil(Math.max(200, ...hrs.map((h) => r.hours[h].revenue)) / 100) * 100;
  return (
    <div>
      <div className="flex items-end gap-[3px]" style={{ height: 84 }}>
        {hrs.map((h) => {
          const v = r.hours[h];
          return (
            <div key={h} className="flex h-full flex-1 flex-col justify-end" title={`${fmtTime(h)}: ${money(v.revenue)} from ${v.served} people${v.lost ? `, ${v.lost} walked away` : ""}`}>
              {v.lost > 0 && <div className="num mb-0.5 text-center text-[10px] font-medium leading-none text-bad">−{v.lost}</div>}
              <div className={`w-full rounded-t-[3px] ${h === Math.floor(now) ? "bg-green" : h < now ? "bg-ink/70" : "bg-ink/20"}`} style={{ height: `${Math.max(2, (v.revenue / top) * 66)}px` }} />
            </div>
          );
        })}
      </div>
      <div className="flex gap-[3px] border-t border-line pt-1">
        {hrs.map((h) => (
          <div key={h} className="num flex-1 text-center text-[10px] text-char">
            {((h + 11) % 12) + 1}
          </div>
        ))}
      </div>
      <p className="mt-1.5 text-[11px] text-char">
        Revenue each hour. <span className="text-bad">Red numbers</span> are people who walked away.
      </p>
    </div>
  );
}

function Dot({ body, apron }: { body: string; apron?: string }) {
  return (
    <span className="relative inline-block h-[13px] w-[10px] rounded-t-full rounded-b-[3px] align-[-2px]" style={{ background: body }}>
      {apron && <span className="absolute inset-x-[2px] bottom-0 top-[5px] rounded-t-[1px]" style={{ background: apron }} />}
    </span>
  );
}

export default function Insights({ r, s, onClose }: { r: DayResult | null; s: Snapshot; onClose: () => void }) {
  return (
    <div className="flex h-full flex-col">
      <header className="flex items-center justify-between border-b border-line py-2.5 pl-4 pr-3">
        <h2 className="text-[13.5px] font-semibold">Insights</h2>
        <Button variant="ghost" size="sm" icon="close" title="Close insights" onClick={onClose} />
      </header>
      <div className="thin-scroll min-h-0 flex-1 space-y-5 overflow-y-auto px-4 py-4">
        <div>
          <Heading>On the floor at {s.clock}</Heading>
          <dl className="mt-2 grid grid-cols-3 gap-2 text-center">
            {[
              [String(s.queue), "in line"],
              [String(s.waiting), "waiting on orders"],
              [`${s.seatsUsed}/${s.seats}`, "seats taken"],
            ].map(([v, l]) => (
              <div key={l} className="rounded-xl bg-ink/[0.045] py-2">
                <dd className="num text-[18px] font-medium leading-tight">{v}</dd>
                <dt className="text-[11px] text-char">{l}</dt>
              </div>
            ))}
          </dl>
          <p className="mt-2 text-[12px] leading-snug text-char">
            {s.phase === "open" ? (
              <>
                Someone joining now would wait about <span className="num text-ink">{s.expectedWait.toFixed(1)} min</span> for a coffee.
              </>
            ) : s.phase === "setup" ? (
              "Staff are setting up before the doors open."
            ) : (
              "The doors are closed."
            )}
            {s.dirty > 0 ? ` ${s.dirty} ${s.dirty === 1 ? "table needs" : "tables need"} clearing.` : ""}
            {s.lost > 0 ? ` ${s.lost} ${s.lost === 1 ? "person has" : "people have"} walked away so far.` : ""}
          </p>
        </div>

        {r && (
          <>
            <div>
              <Heading>What this plan is telling you</Heading>
              <ul className="mt-2 space-y-2">
                {r.insights.map((i, k) => (
                  <li key={k} className="flex gap-2.5 rounded-xl border border-line bg-white px-3 py-2.5">
                    <span aria-hidden className={`mt-[5px] h-2 w-2 shrink-0 rounded-full ${i.tone === "good" ? "bg-green" : i.tone === "bad" ? "bg-bad" : "bg-oat"}`} />
                    <div>
                      <div className="text-[13px] font-semibold leading-snug">{i.title}</div>
                      <p className="mt-0.5 text-[12px] leading-snug text-char">{i.body}</p>
                    </div>
                  </li>
                ))}
              </ul>
            </div>

            <div className="space-y-3">
              <Heading>Where each dollar of sales goes</Heading>
              <Band label="Stock and waste" pct={r.f.cogsPct} lo={BENCHMARKS.cogs.lo} hi={BENCHMARKS.cogs.hi} amount={r.f.cogs} />
              <Band label="Wages and super" pct={r.f.labourPct} lo={BENCHMARKS.labour.lo} hi={BENCHMARKS.labour.hi} amount={r.f.labour} />
              <Band label="Rent" pct={r.f.rentPct} lo={BENCHMARKS.rent.lo} hi={BENCHMARKS.rent.hi} amount={r.f.rent} />
              <p className="text-[11px] leading-snug text-char">Usual ranges are the tax office benchmarks for coffee shops turning over more than $600k.</p>
            </div>

            <div>
              <Heading>Through the day</Heading>
              <div className="mt-2">
                <Hourly r={r} now={s.t / 3600} />
              </div>
            </div>

            <div>
              <Heading>How busy your staff are</Heading>
              <div className="mt-2 space-y-1.5">
                {(Object.keys(WAGES) as Role[]).map((role) => {
                  const u = r.util[role];
                  return (
                    <div key={role} className="grid grid-cols-[92px_1fr_36px] items-center gap-2 text-[12.5px]">
                      <span>
                        {WAGES[role].label} <span className="num text-char">×{s.onShift[role]}</span>
                      </span>
                      <div className="h-2 overflow-hidden rounded-full bg-ink/8">
                        <div className={`h-full rounded-full ${u > 0.85 ? "bg-bad" : "bg-ink/70"}`} style={{ width: `${Math.round(u * 100)}%` }} />
                      </div>
                      <span className="num text-right">{Math.round(u * 100)}%</span>
                    </div>
                  );
                })}
              </div>
              <p className="mt-1.5 text-[11px] leading-snug text-char">Share of paid time spent on a task. Under 30% is slack; over 85% means no breathing room.</p>
            </div>

            <div className="grid grid-cols-2 gap-x-4 gap-y-1 border-t border-line pt-3 text-[12.5px]">
              {[
                ["Coffees made", String(r.sold.coffee)],
                ["Beans used", `${r.f.beansKg.toFixed(1)} kg`],
                ["Kitchen plates", String(r.sold.meal)],
                ["Pastries binned", String(r.pastryLeft)],
                ["Average sale", money(r.f.avgTicket, 2)],
                ["Customer rating", r.f.rating ? `${r.f.rating.toFixed(1)} of 5` : "–"],
              ].map(([l, v]) => (
                <div key={l} className="flex justify-between gap-2">
                  <span className="text-char">{l}</span>
                  <span className="num">{v}</span>
                </div>
              ))}
            </div>
          </>
        )}

        <div className="border-t border-line pt-3">
          <Heading>Who is who</Heading>
          <div className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1.5 text-[12px]">
            <span>
              <Dot body={PEOPLE.takeaway[0]} /> Takeaway
            </span>
            <span>
              <Dot body={PEOPLE.dinein[0]} /> Dining in
            </span>
            <span>
              <Dot body={PEOPLE.staff} apron={PEOPLE.owner} /> You
            </span>
            <span>
              <Dot body={PEOPLE.staff} apron={PEOPLE.barista} /> Barista
            </span>
            <span>
              <Dot body={PEOPLE.staff} apron={PEOPLE.foh} /> Floor
            </span>
            <span>
              <Dot body={PEOPLE.cook} /> Cook
            </span>
          </div>
          <p className="mt-2 flex items-center gap-1.5 text-[12px] text-char">
            <i className="inline-block h-2 w-2 rounded-full" style={{ background: PEOPLE.good }} />
            <i className="inline-block h-2 w-2 rounded-full" style={{ background: PEOPLE.warn }} />
            <i className="inline-block h-2 w-2 rounded-full" style={{ background: PEOPLE.bad }} />
            How long a customer has waited
          </p>
        </div>
      </div>
    </div>
  );
}
