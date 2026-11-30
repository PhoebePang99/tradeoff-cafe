"use client";

import { useEffect, useMemo, useState } from "react";
import { Config, dayInfo, money } from "@/sim/data";
import type { DayResult } from "@/sim/insights";
import { dayKey, ideas } from "@/sim/scenario";
import { Delta } from "./ui";

const BASE = "__plan";

/** Common what-ifs, each already run for the day on screen so the answer is visible before you tap. */
export default function Ideas({ cfg, getDay, onApply }: { cfg: Config; getDay: (c: Config) => DayResult; onApply: (c: Config) => void }) {
  const key = dayKey(cfg);
  const list = useMemo(() => ideas(cfg), [cfg]);
  const [run, setRun] = useState<{ key: string; res: Record<string, DayResult> }>({ key: "", res: {} });

  // one day at a time between frames, so the café keeps moving while these run
  useEffect(() => {
    let i = -1;
    let id: ReturnType<typeof setTimeout>;
    const next = () => {
      const name = i < 0 ? BASE : list[i].id;
      const r = getDay(i < 0 ? cfg : list[i].cfg);
      setRun((p) => ({ key, res: { ...(p.key === key ? p.res : {}), [name]: r } }));
      if (++i < list.length) id = setTimeout(next, 40);
    };
    id = setTimeout(next, 220);
    return () => clearTimeout(id);
  }, [key, list, cfg, getDay]);

  const res = run.key === key ? run.res : {};
  const base = res[BASE];
  const rows = list
    .map((idea) => {
      const r = base ? res[idea.id] : undefined;
      return { idea, r, gain: r && base ? r.f.profit - base.f.profit : null };
    })
    .sort((a, b) => (b.gain ?? -1e9) - (a.gain ?? -1e9));
  const day = dayInfo(cfg.day).long;

  return (
    <div className="px-3 py-3">
      <p className="px-1 text-[12px] leading-snug text-char">
        Common changes, already run against the same {day} crowd. Tap one to try it in the café.
      </p>
      <ul className="mt-2.5 space-y-1.5">
        {rows.map(({ idea, r, gain }) => {
          const notes: string[] = [];
          if (r && base) {
            const lost = r.f.lostPeople - base.f.lostPeople;
            const wait = r.f.avgWait - base.f.avgWait;
            if (lost) notes.push(`${Math.abs(lost)} ${lost < 0 ? "fewer" : "more"} walk away`);
            if (Math.abs(wait) >= 0.1) notes.push(`wait ${base.f.avgWait.toFixed(1)} → ${r.f.avgWait.toFixed(1)} min`);
            if (!notes.length) notes.push("Service about the same");
          }
          return (
            <li key={idea.id}>
              <button onClick={() => onApply(idea.cfg)} className="group flex w-full items-center justify-between gap-2 rounded-xl border border-line bg-white px-3 py-2 text-left transition-colors hover:border-ink">
                <span className="min-w-0">
                  <span className="block text-[13px] font-medium leading-snug">{idea.label}</span>
                  <span className="num block text-[11.5px] leading-snug text-char">{notes.join(" · ") || "Working it out…"}</span>
                </span>
                {gain !== null && <Delta text={`${gain >= 0 ? "+" : "−"}${money(Math.abs(gain))}`} better={Math.abs(gain) < 1 ? null : gain > 0} />}
              </button>
            </li>
          );
        })}
      </ul>
      <p className="mt-2.5 px-1 text-[11px] leading-snug text-char">The figure is the change in operating profit on {day}. Use Compare to see the whole week before you commit.</p>
    </div>
  );
}
