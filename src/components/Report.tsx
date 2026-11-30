"use client";

import { useEffect, useMemo, useState } from "react";
import { BENCHMARKS, Config, DAYS, SOURCES, dayInfo, money } from "@/sim/data";
import type { DayResult } from "@/sim/insights";
import { Scenario, Totals, WEEK, describeChanges, planKey, samePlan, totals } from "@/sim/scenario";
import { Button, Delta, Segmented } from "./ui";

function Shell({ title, sub, onClose, children, footer, wide }: { title: string; sub?: string; onClose: () => void; children: React.ReactNode; footer?: React.ReactNode; wide?: boolean }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-ink/35 p-4 backdrop-blur-[2px]" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-label={title} onClick={(e) => e.stopPropagation()} className={`flex max-h-[92vh] w-full ${wide ? "max-w-[1000px]" : "max-w-[760px]"} flex-col overflow-hidden rounded-2xl border border-line bg-canvas shadow-[0_30px_80px_-20px_rgba(42,41,39,0.45)]`}>
        <header className="flex items-start justify-between gap-4 border-b border-line bg-paper px-6 py-4">
          <div>
            <h2 className="text-[20px] font-semibold leading-tight tracking-[-0.01em]">{title}</h2>
            {sub && <p className="mt-1 max-w-[72ch] text-[13px] text-char">{sub}</p>}
          </div>
          <Button variant="ghost" icon="close" title="Close" onClick={onClose} />
        </header>
        <div className="thin-scroll overflow-y-auto px-6 py-5">{children}</div>
        {footer && <footer className="flex flex-wrap items-center gap-2 border-t border-line bg-paper px-6 py-3">{footer}</footer>}
      </div>
    </div>
  );
}

function Line({ label, amount, pct, bold, note, tone }: { label: string; amount: number; pct?: number; bold?: boolean; note?: string; tone?: "bad" | "good" }) {
  return (
    <div className={`flex items-baseline justify-between gap-3 py-1 ${bold ? "mt-1 border-t border-line pt-2 font-semibold" : ""}`}>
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

function Ledger({ t }: { t: Totals }) {
  const p = (n: number) => (t.revenueEx ? (n / t.revenueEx) * 100 : 0);
  const band = (v: number, b: { lo: number; hi: number }) => (v > b.hi + 0.5 ? `above the usual ${b.lo}–${b.hi}%` : v < b.lo - 0.5 ? `below the usual ${b.lo}–${b.hi}%` : `usual ${b.lo}–${b.hi}%`);
  return (
    <div className="rounded-xl border border-line bg-paper px-4 py-3 text-[13px]">
      <Line label="Revenue at the till" amount={t.takings} note="GST included" />
      <Line label="Sales after GST" amount={t.revenueEx} pct={100} />
      <Line label="Stock and waste" amount={-t.cogs} pct={p(t.cogs)} note={band(p(t.cogs), BENCHMARKS.cogs)} />
      <Line label="Wages and super" amount={-t.labour} pct={p(t.labour)} note={band(p(t.labour), BENCHMARKS.labour)} />
      <Line label="Rent" amount={-t.rent} pct={p(t.rent)} note={band(p(t.rent), BENCHMARKS.rent)} />
      <Line label="Other bills" amount={-t.otherFixed} pct={p(t.otherFixed)} />
      <Line label="Card fees" amount={-t.cardFees} pct={p(t.cardFees)} />
      <Line label="Operating profit" amount={t.profit} pct={p(t.profit)} bold tone={t.profit < 0 ? "bad" : "good"} note="before paying yourself" />
    </div>
  );
}

// --------------------------------------------------------------- comparing

type Fmt = "money" | "count" | "min" | "pct" | "hours";
const METRICS: { label: string; get: (t: Totals) => number; fmt: Fmt; better: 1 | -1 | 0 }[] = [
  { label: "Revenue", get: (t) => t.takings, fmt: "money", better: 1 },
  { label: "Operating profit", get: (t) => t.profit, fmt: "money", better: 1 },
  { label: "Profit margin", get: (t) => t.marginPct, fmt: "pct", better: 1 },
  { label: "Customers served", get: (t) => t.people, fmt: "count", better: 1 },
  { label: "Walked away", get: (t) => t.lost, fmt: "count", better: -1 },
  { label: "Average wait", get: (t) => t.avgWait, fmt: "min", better: -1 },
  { label: "Wages, share of sales", get: (t) => t.labourPct, fmt: "pct", better: -1 },
  { label: "Paid staff hours", get: (t) => t.paidHours, fmt: "hours", better: 0 },
];

function show(v: number, f: Fmt): string {
  return f === "money" ? money(v) : f === "count" ? Math.round(v).toLocaleString("en-AU") : f === "min" ? `${v.toFixed(1)} min` : f === "pct" ? `${v.toFixed(0)}%` : `${v.toFixed(0)} h`;
}
/** A signed difference, or null when it rounds to nothing. */
export function diffText(d: number, f: Fmt): string | null {
  const sign = d > 0 ? "+" : "−";
  const a = Math.abs(d);
  if (f === "money") return a < 0.5 ? null : `${sign}$${Math.round(a).toLocaleString("en-AU")}`;
  if (f === "count") return a < 0.5 ? null : `${sign}${Math.round(a)}`;
  if (f === "min") return a < 0.05 ? null : `${sign}${a.toFixed(1)} min`;
  if (f === "pct") return a < 0.5 ? null : `${sign}${a.toFixed(0)} pts`;
  return a < 0.5 ? null : `${sign}${a.toFixed(0)} h`;
}

interface Column {
  id: string;
  name: string;
  cfg: Config;
  kind: "baseline" | "current" | "saved";
}

export function ResultsSheet({ cfg, baseline, saved, getDay, onClose, onSave, onRemove, onLoad, onSetBaseline, onRevert }: { cfg: Config; baseline: Config; saved: Scenario[]; getDay: (c: Config) => DayResult; onClose: () => void; onSave: (name: string) => void; onRemove: (id: string) => void; onLoad: (c: Config) => void; onSetBaseline: () => void; onRevert: () => void }) {
  const [scope, setScope] = useState<"day" | "week">("day");
  const [data, setData] = useState<Record<string, DayResult[]>>({});
  const [naming, setNaming] = useState<string | null>(null);
  const edited = !samePlan(cfg, baseline);
  const day = dayInfo(cfg.day);

  const cols = useMemo<Column[]>(() => {
    const out: Column[] = [{ id: "baseline", name: "Baseline", cfg: baseline, kind: "baseline" }];
    if (edited) out.push({ id: "current", name: "This plan", cfg, kind: "current" });
    for (const s of saved) if (!samePlan(s.cfg, cfg) && !samePlan(s.cfg, baseline)) out.push({ id: s.id, name: s.name, cfg: s.cfg, kind: "saved" });
    return out;
  }, [baseline, cfg, saved, edited]);
  const keyOf = (c: Column) => `${scope}|${scope === "day" ? cfg.day : ""}|${planKey(c.cfg)}`;
  const want = cols.map(keyOf).join("\n");

  // run whatever has not been run yet, one day at a time so the page stays live
  useEffect(() => {
    let dead = false;
    (async () => {
      for (const col of cols) {
        const key = `${scope}|${scope === "day" ? cfg.day : ""}|${planKey(col.cfg)}`;
        const out: DayResult[] = [];
        for (const d of scope === "week" ? WEEK : [cfg.day]) {
          await new Promise((r) => setTimeout(r, 0));
          if (dead) return;
          out.push(getDay({ ...col.cfg, day: d }));
        }
        setData((p) => (p[key] ? p : { ...p, [key]: out }));
      }
    })();
    return () => {
      dead = true;
    };
    // `want` names every run this view needs
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [want]);

  const results = cols.map((c) => data[keyOf(c)]);
  const tots = results.map((r) => (r ? totals(r) : null));
  const base = tots[0];
  const focus = edited ? 1 : 0;
  const ft = tots[focus];
  const per = scope === "day" ? `on a ${day.long}` : "a week";
  const gain = ft && base ? ft.profit - base.profit : 0;
  const changes = edited ? describeChanges(baseline, cfg) : [];

  const title = !ft ? "Running the numbers" : !edited ? `${money(ft.profit)} operating profit ${per}` : Math.abs(gain) < 0.5 ? `This plan makes no difference to profit ${per}` : `This plan ${gain > 0 ? "adds" : "costs"} ${money(Math.abs(gain))} ${per}`;
  const sub = !ft ? undefined : `${ft.people.toLocaleString("en-AU")} customers served from ${ft.arrived.toLocaleString("en-AU")} who came to the door. The same crowd turns up for every plan, so differences come from your decisions and not from luck.`;

  return (
    <Shell
      wide
      title={title}
      sub={sub}
      onClose={onClose}
      footer={
        naming !== null ? (
          <form
            className="flex w-full flex-wrap items-center gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              if (naming.trim()) onSave(naming.trim());
              setNaming(null);
            }}
          >
            <label htmlFor="scn" className="text-[13px] font-medium">
              Name this scenario
            </label>
            <input id="scn" autoFocus value={naming} onChange={(e) => setNaming(e.target.value)} maxLength={28} placeholder="Second barista, $6 coffee" className="h-8 min-w-[220px] flex-1 rounded-full border border-oat bg-white px-3 text-[13px]" />
            <Button type="submit" variant="primary" disabled={!naming.trim()}>
              Save
            </Button>
            <Button variant="ghost" onClick={() => setNaming(null)}>
              Cancel
            </Button>
          </form>
        ) : (
          <>
            {edited && (
              <>
                <Button onClick={() => setNaming("")} title="Keep this plan to compare with others">
                  Save as a scenario
                </Button>
                <Button onClick={onSetBaseline} title="Compare future changes against this plan">
                  Make this the baseline
                </Button>
                <Button variant="ghost" onClick={onRevert}>
                  Revert to baseline
                </Button>
              </>
            )}
            <span className="ml-auto" />
            <Button variant="primary" onClick={onClose}>
              Back to the café
            </Button>
          </>
        )
      }
    >
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <Segmented
          label="Period"
          value={scope}
          onChange={setScope}
          options={[
            { value: "day", label: day.long },
            { value: "week", label: "Whole week" },
          ]}
        />
        {!edited && cols.length === 1 && <p className="text-[12.5px] text-char">Change a setting and it will appear here next to the baseline.</p>}
      </div>

      <div className="overflow-x-auto rounded-xl border border-line bg-paper">
        <table className="w-full min-w-[520px] text-[13px]">
          <thead>
            <tr className="border-b border-line text-left">
              <th className="px-4 py-2.5 text-[11px] font-semibold uppercase tracking-[0.08em] text-char">{scope === "day" ? "One day" : "Seven days"}</th>
              {cols.map((c) => (
                <th key={c.id} className={`px-3 py-2.5 text-right align-top font-semibold ${c.kind === "current" ? "bg-green-soft/60" : ""}`}>
                  {c.name}
                  {c.kind === "saved" && (
                    <div className="mt-0.5 flex justify-end gap-2 text-[11px] font-normal text-char">
                      <button className="underline decoration-oat underline-offset-2 hover:text-ink" onClick={() => onLoad(c.cfg)}>
                        Open
                      </button>
                      <button className="underline decoration-oat underline-offset-2 hover:text-ink" onClick={() => onRemove(c.id)}>
                        Remove
                      </button>
                    </div>
                  )}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {METRICS.map((m) => (
              <tr key={m.label} className="border-b border-line last:border-0">
                <td className="px-4 py-2 text-char">{m.label}</td>
                {cols.map((c, i) => {
                  const t = tots[i];
                  const d = t && base && i > 0 ? diffText(m.get(t) - m.get(base), m.fmt) : null;
                  const delta = t && base ? m.get(t) - m.get(base) : 0;
                  return (
                    <td key={c.id} className={`px-3 py-2 text-right ${c.kind === "current" ? "bg-green-soft/60" : ""}`}>
                      {t ? (
                        <div className="flex items-center justify-end gap-2">
                          {d && <Delta text={d} better={m.better === 0 ? null : delta * m.better > 0} />}
                          <span className="num min-w-[4.5rem] font-medium">{show(m.get(t), m.fmt)}</span>
                        </div>
                      ) : (
                        <span className="text-oat">…</span>
                      )}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="mt-5 grid gap-5 md:grid-cols-2">
        <div>
          <h3 className="mb-2 text-[11px] font-semibold uppercase tracking-[0.08em] text-char">{edited ? "This plan's ledger" : "The ledger"}</h3>
          {ft ? <Ledger t={ft} /> : <div className="rounded-xl border border-line bg-paper px-4 py-8 text-center text-[13px] text-char">Running…</div>}
        </div>
        <div className="space-y-5">
          {edited && (
            <div>
              <h3 className="mb-2 text-[11px] font-semibold uppercase tracking-[0.08em] text-char">What this plan changes</h3>
              <ul className="rounded-xl border border-line bg-paper px-4 py-2 text-[13px]">
                {changes.map((c) => (
                  <li key={c.label} className="flex items-baseline justify-between gap-3 border-b border-line py-1.5 last:border-0">
                    <span>{c.label}</span>
                    <span className="num whitespace-nowrap">
                      <span className="text-char">{c.from}</span>
                      <span className="mx-1.5 text-oat">→</span>
                      <span className="font-medium">{c.to}</span>
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {scope === "day" && results[focus] && (
            <div>
              <h3 className="mb-2 text-[11px] font-semibold uppercase tracking-[0.08em] text-char">What the day is telling you</h3>
              <ul className="space-y-2">
                {results[focus]![0].insights.map((i, k) => (
                  <li key={k} className="flex gap-2.5 rounded-xl border border-line bg-paper px-3.5 py-2.5">
                    <span aria-hidden className={`mt-[5px] h-2 w-2 shrink-0 rounded-full ${i.tone === "good" ? "bg-green" : i.tone === "bad" ? "bg-bad" : "bg-oat"}`} />
                    <div>
                      <div className="text-[13px] font-semibold leading-snug">{i.title}</div>
                      <p className="mt-0.5 text-[12px] leading-snug text-char">{i.body}</p>
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {scope === "week" && results[focus] && (
            <div>
              <h3 className="mb-2 text-[11px] font-semibold uppercase tracking-[0.08em] text-char">Day by day</h3>
              <table className="w-full rounded-xl border border-line bg-paper text-[13px]">
                <tbody>
                  {results[focus]!.map((r, i) => {
                    const b = results[0]?.[i];
                    const d = edited && b ? diffText(r.f.profit - b.f.profit, "money") : null;
                    return (
                      <tr key={r.day} className="border-b border-line last:border-0">
                        <td className="px-4 py-1.5 font-medium">{DAYS[i].short}</td>
                        <td className="num px-2 py-1.5 text-right text-char">{money(r.f.takings)}</td>
                        <td className="px-2 py-1.5 text-right">{d && <Delta text={d} better={r.f.profit > b!.f.profit} />}</td>
                        <td className={`num px-4 py-1.5 text-right font-medium ${r.f.profit < 0 ? "text-bad" : ""}`}>{money(r.f.profit)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              <p className="mt-2 text-[12px] text-char">Revenue, then operating profit. Weekend penalty rates are the usual reason a busy day earns less.</p>
            </div>
          )}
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
          <li key={s.label} className="rounded-xl border border-line bg-paper px-4 py-3">
            <a href={s.url} target="_blank" rel="noreferrer" className="text-[13.5px] font-semibold underline decoration-green decoration-2 underline-offset-2 hover:text-good">
              {s.label}
            </a>
            <p className="mt-1 max-w-[70ch] text-[13px] text-char">{s.detail}</p>
          </li>
        ))}
      </ul>
      <p className="mt-4 max-w-[70ch] text-[12.5px] text-char">People walk more slowly on screen than in life so you can follow them; that adds under a minute to each visit. The owner&rsquo;s own time is not costed, so operating profit is what remains before you pay yourself.</p>
    </Shell>
  );
}
