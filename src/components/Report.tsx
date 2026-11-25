"use client";

import { useEffect } from "react";
import { BENCHMARKS, DAYS, DayKey, SOURCES, dayInfo, money } from "@/sim/data";
import type { DayResult } from "@/sim/insights";
import { Pill } from "./ui";

function Shell({ title, sub, onClose, children, footer }: { title: string; sub?: string; onClose: () => void; children: React.ReactNode; footer?: React.ReactNode }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-ink/45 p-4" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-label={title} onClick={(e) => e.stopPropagation()} className="thin-scroll flex max-h-[92vh] w-full max-w-[860px] flex-col overflow-hidden rounded-[28px] border border-ink bg-cream">
        <header className="flex items-start justify-between gap-4 border-b border-ink px-6 py-4">
          <div>
            <h2 className="slab text-[28px] leading-[1.1]">{title}</h2>
            {sub && <p className="mt-1 text-[13px] text-char">{sub}</p>}
          </div>
          <button onClick={onClose} aria-label="Close" className="grid h-8 w-8 shrink-0 place-items-center rounded-full border border-ink bg-white text-[16px] leading-none hover:bg-marigold">
            ✕
          </button>
        </header>
        <div className="thin-scroll overflow-y-auto px-6 py-5">{children}</div>
        {footer && <footer className="flex flex-wrap items-center justify-end gap-2 border-t border-ink px-6 py-3">{footer}</footer>}
      </div>
    </div>
  );
}

function Line({ label, amount, pct, bold, note, tone }: { label: string; amount: number; pct?: number; bold?: boolean; note?: string; tone?: "bad" | "good" }) {
  return (
    <div className={`flex items-baseline justify-between gap-3 py-1 ${bold ? "border-t border-ink pt-2 font-bold" : ""}`}>
      <span>
        {label}
        {note && <span className="ml-2 text-[11.5px] font-normal text-char">{note}</span>}
      </span>
      <span className="whitespace-nowrap">
        {pct !== undefined && <span className="num mr-3 text-[12px] font-normal text-char">{pct.toFixed(0)}%</span>}
        <span className={`num ${tone === "bad" ? "text-bad" : tone === "good" ? "text-good" : ""}`}>{money(amount)}</span>
      </span>
    </div>
  );
}

function Ledger({ rows }: { rows: { takings: number; revenueEx: number; cogs: number; labour: number; rent: number; otherFixed: number; cardFees: number; profit: number } }) {
  const p = (n: number) => (rows.revenueEx ? (n / rows.revenueEx) * 100 : 0);
  const band = (v: number, b: { lo: number; hi: number }) => (v > b.hi + 0.5 ? `above the usual ${b.lo}–${b.hi}%` : v < b.lo - 0.5 ? `below the usual ${b.lo}–${b.hi}%` : `usual ${b.lo}–${b.hi}%`);
  return (
    <div className="rounded-2xl border border-ink bg-paper px-4 py-3 text-[13.5px]">
      <Line label="Takings at the till" amount={rows.takings} note="GST included" />
      <Line label="Sales after GST" amount={rows.revenueEx} pct={100} />
      <Line label="Stock and waste" amount={-rows.cogs} pct={p(rows.cogs)} note={band(p(rows.cogs), BENCHMARKS.cogs)} />
      <Line label="Wages and super" amount={-rows.labour} pct={p(rows.labour)} note={band(p(rows.labour), BENCHMARKS.labour)} />
      <Line label="Rent" amount={-rows.rent} pct={p(rows.rent)} note={band(p(rows.rent), BENCHMARKS.rent)} />
      <Line label="Other bills" amount={-rows.otherFixed} pct={p(rows.otherFixed)} />
      <Line label="Card fees" amount={-rows.cardFees} pct={p(rows.cardFees)} />
      <Line label="Left for you" amount={rows.profit} pct={p(rows.profit)} bold tone={rows.profit < 0 ? "bad" : "good"} note="before paying yourself" />
    </div>
  );
}

export function DayReport({ r, onClose, onNext, onReplay }: { r: DayResult; onClose: () => void; onNext: () => void; onReplay: () => void }) {
  const d = dayInfo(r.day);
  const next = DAYS[(DAYS.findIndex((x) => x.key === r.day) + 1) % 7];
  return (
    <Shell
      title={`${d.long}: ${r.f.profit >= 0 ? `${money(r.f.profit)} left for you` : `a ${money(-r.f.profit)} loss`}`}
      sub={`${r.people} people served from ${r.arrived} who came to the door. ${r.sold.coffee} coffees, ${r.sold.meal} plates, ${r.sold.pastry} pastries.`}
      onClose={onClose}
      footer={
        <>
          <Pill onClick={onClose}>Back to the floor</Pill>
          <Pill onClick={onReplay}>Run {d.long} again</Pill>
          <Pill primary onClick={onNext}>
            Run {next.long}
          </Pill>
        </>
      }
    >
      <div className="grid gap-5 md:grid-cols-[1fr_1.05fr]">
        <div>
          <h3 className="slab mb-2 text-[17px]">The day&rsquo;s ledger</h3>
          <Ledger rows={r.f} />
          <dl className="mt-3 grid grid-cols-3 gap-2 text-center">
            {[
              [`${r.f.avgWait.toFixed(1)} min`, "average wait"],
              [`${r.paidHours.toFixed(0)} h`, "paid staff hours"],
              [r.f.rating ? r.f.rating.toFixed(1) : "–", "rating out of 5"],
            ].map(([v, l]) => (
              <div key={l} className="rounded-xl border border-ink/25 bg-paper py-1.5">
                <dd className="num text-[17px] leading-tight">{v}</dd>
                <dt className="text-[11px] text-char">{l}</dt>
              </div>
            ))}
          </dl>
        </div>
        <div>
          <h3 className="slab mb-2 text-[17px]">What the day is telling you</h3>
          <ul className="space-y-2">
            {r.insights.map((i, k) => (
              <li key={k} className="flex gap-3 rounded-2xl border border-ink bg-paper px-3.5 py-2.5">
                <span aria-hidden className={`mt-1 h-3 w-3 shrink-0 rounded-full border border-ink ${i.tone === "good" ? "bg-good" : i.tone === "bad" ? "bg-bad" : "bg-marigold"}`} />
                <div>
                  <div className="text-[14px] font-bold leading-snug">{i.title}</div>
                  <p className="mt-0.5 text-[12.5px] leading-snug text-char">{i.body}</p>
                </div>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </Shell>
  );
}

export function WeekReport({ days, onClose, onOpenDay }: { days: Partial<Record<DayKey, DayResult>>; onClose: () => void; onOpenDay: (d: DayKey) => void }) {
  const list = DAYS.map((d) => days[d.key]).filter(Boolean) as DayResult[];
  const sum = (f: (r: DayResult) => number) => list.reduce((a, r) => a + f(r), 0);
  const tot = {
    takings: sum((r) => r.f.takings),
    revenueEx: sum((r) => r.f.revenueEx),
    cogs: sum((r) => r.f.cogs),
    labour: sum((r) => r.f.labour),
    rent: sum((r) => r.f.rent),
    otherFixed: sum((r) => r.f.otherFixed),
    cardFees: sum((r) => r.f.cardFees),
    profit: sum((r) => r.f.profit),
  };
  const lost = sum((r) => r.f.lostPeople);
  const lostRev = sum((r) => r.f.lostRevenue);
  const beans = sum((r) => r.f.beansKg);
  const maxT = Math.max(...list.map((r) => r.f.takings), 1);
  return (
    <Shell
      title={`The week: ${tot.profit >= 0 ? `${money(tot.profit)} left for you` : `a ${money(-tot.profit)} loss`}`}
      sub={`${money(tot.takings)} through the till on ${beans.toFixed(0)} kg of coffee. Surry Hills cafes listed for sale report $15,500 to $20,000 a week on 25 to 30 kg.`}
      onClose={onClose}
      footer={<Pill onClick={onClose}>Back to the floor</Pill>}
    >
      <div className="grid gap-5 md:grid-cols-[1.15fr_1fr]">
        <div>
          <h3 className="slab mb-2 text-[17px]">Day by day</h3>
          <div className="overflow-hidden rounded-2xl border border-ink bg-paper">
            <table className="w-full text-[13px]">
              <thead>
                <tr className="border-b border-ink text-left text-[11.5px] text-char">
                  <th className="px-3 py-1.5 font-medium">Day</th>
                  <th className="px-2 py-1.5 font-medium">Takings</th>
                  <th className="px-2 py-1.5 text-right font-medium">Wages</th>
                  <th className="px-2 py-1.5 text-right font-medium">Lost</th>
                  <th className="px-3 py-1.5 text-right font-medium">Left for you</th>
                </tr>
              </thead>
              <tbody>
                {list.map((r) => (
                  <tr key={r.day} className="cursor-pointer border-b border-ink/10 last:border-0 hover:bg-marigold/30" onClick={() => onOpenDay(r.day)} title="Open this day's report">
                    <td className="px-3 py-1.5 font-bold">{dayInfo(r.day).short}</td>
                    <td className="px-2 py-1.5">
                      <div className="flex items-center gap-2">
                        <div className="h-2.5 rounded-full bg-ink" style={{ width: `${(r.f.takings / maxT) * 70}px` }} />
                        <span className="num">{money(r.f.takings)}</span>
                      </div>
                    </td>
                    <td className={`num px-2 py-1.5 text-right ${r.f.labourPct > BENCHMARKS.labour.hi + 0.5 ? "text-bad" : ""}`}>{r.f.labourPct.toFixed(0)}%</td>
                    <td className={`num px-2 py-1.5 text-right ${r.f.lostPeople > 15 ? "text-bad" : ""}`}>{r.f.lostPeople}</td>
                    <td className={`num px-3 py-1.5 text-right ${r.f.profit < 0 ? "text-bad" : ""}`}>{money(r.f.profit)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="mt-2 text-[12.5px] text-char">
            {lost} people walked away over the week, about {money(lostRev)} in sales. Wages in red are above the usual {BENCHMARKS.labour.lo}–{BENCHMARKS.labour.hi}% of sales; Sunday penalty rates are the usual cause.
          </p>
        </div>
        <div>
          <h3 className="slab mb-2 text-[17px]">The week&rsquo;s ledger</h3>
          <Ledger rows={tot} />
        </div>
      </div>
    </Shell>
  );
}

export function SourcesSheet({ onClose }: { onClose: () => void }) {
  return (
    <Shell title="Where the numbers come from" sub="Broker listings are seller-reported and benchmarks are averages. This is a model for exploring trade-offs, not financial or payroll advice." onClose={onClose}>
      <ul className="space-y-2">
        {SOURCES.map((s) => (
          <li key={s.label} className="rounded-2xl border border-ink bg-paper px-4 py-3">
            <a href={s.url} target="_blank" rel="noreferrer" className="text-[14px] font-bold underline decoration-marigold decoration-[3px] underline-offset-2 hover:bg-marigold">
              {s.label}
            </a>
            <p className="mt-1 max-w-[70ch] text-[13px] text-char">{s.detail}</p>
          </li>
        ))}
      </ul>
      <p className="mt-4 max-w-[70ch] text-[12.5px] text-char">
        People walk more slowly on screen than in life so you can follow them; that adds under a minute to each visit. The owner&rsquo;s own time is not costed, so &ldquo;left for you&rdquo; is what remains before you pay yourself.
      </p>
    </Shell>
  );
}
