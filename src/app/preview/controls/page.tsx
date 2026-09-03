"use client";

import { useEffect } from "react";

import { LeversPanel } from "@/components/controls";
import { SectionHeader } from "@/components/layout";
import { Card, Stat } from "@/components/ui";
import { EM_DASH, deltaUnitForMetric, formatMetric } from "@/lib/format";
import { METRIC_LABELS } from "@/lib/model";
import type { MetricKey } from "@/lib/model";
import { hydrateAppStore, useAppStore, useHydrated } from "@/store/appStore";
import { selectBaselineResult, selectDraftResult } from "@/store/selectors";

/** A thin read-out so the levers can be seen moving something. Not the results pane. */
const WATCHED: readonly MetricKey[] = [
  "operatingProfit",
  "avgWaitMinutes",
  "customersLostPercent",
  "labourPercentOfRevenue",
  "wastePercentOfCostOfSales",
  "staffHours",
];

function Readout() {
  const draft = useAppStore(selectDraftResult);
  const baseline = useAppStore(selectBaselineResult);
  const hydrated = useHydrated();

  if (!hydrated || !draft) {
    return (
      <Card eyebrow="Preview" title="Waiting for the first run">
        <p className="text-[13px] text-char" style={{ margin: 0 }}>
          The store simulates the draft as soon as it hydrates.
        </p>
      </Card>
    );
  }

  const noTrade = draft.summary.revenueExGst === 0;

  return (
    <div className="flex flex-col gap-6">
      <Card eyebrow="Preview" title="Draft, straight from the store">
        <div className="grid grid-cols-2 gap-6">
          {WATCHED.map((metric) => {
            const label = METRIC_LABELS[metric];
            const ratio = label.format === "percent" || label.format === "ratio";
            return (
              <Stat
                key={metric}
                compact
                label={label.label}
                value={
                  ratio && noTrade ? EM_DASH : formatMetric(draft.summary[metric], label)
                }
                delta={
                  baseline
                    ? {
                        value: draft.summary[metric] - baseline.summary[metric],
                        unit: deltaUnitForMetric(label),
                        sense: label.betterWhen,
                        suffix: "vs baseline",
                      }
                    : undefined
                }
              />
            );
          })}
        </div>
        <p className="caption" style={{ margin: "20px 0 0" }}>
          {draft.runs} runs · seed {draft.seed} · {draft.violations.length} violation
          {draft.violations.length === 1 ? "" : "s"}
        </p>
      </Card>

      <Card eyebrow="Preview" title="Draft parameters">
        <details>
          <summary className="cursor-pointer text-[13px]">Show the raw parameter tree</summary>
          <pre className="num mt-3 overflow-x-auto text-[11px] leading-relaxed">
            {JSON.stringify(draft.params, null, 2)}
          </pre>
        </details>
      </Card>
    </div>
  );
}

export default function ControlsPreviewPage() {
  useEffect(() => {
    void hydrateAppStore();
  }, []);

  return (
    <div className="min-h-screen" style={{ background: "var(--canvas)" }}>
      <div className="mx-auto w-full max-w-[1280px] px-5 py-8 md:px-8">
        <SectionHeader
          eyebrow="Preview route"
          title="Controls pane"
          description="src/components/controls — the same store, the same actions, no shell. The right column is a stub so the levers can be seen moving a number."
          className="mb-8"
        />
        <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-12">
          <div className="flex flex-col gap-6 lg:col-span-5">
            <LeversPanel />
          </div>
          <div className="flex flex-col gap-6 lg:col-span-7">
            <Readout />
          </div>
        </div>
      </div>
    </div>
  );
}
