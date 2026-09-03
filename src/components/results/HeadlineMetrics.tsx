"use client";

/**
 * The nine figures an owner actually decides on, with the change against their
 * current week attached to each one.
 *
 * Every number is read straight off `SimulationResult.summary`; every change is
 * a `MetricDelta` produced by the engine. Nothing is added, divided or rounded
 * here.
 */

import type { ReactNode } from "react";

import { Card, Delta, EmptyState, Skeleton, SkeletonStat, Stat } from "@/components/ui";
import { formatCount } from "@/lib/format";
import { METRIC_LABELS } from "@/lib/model";
import type { MetricKey } from "@/lib/model";
import { BASELINE_ID, DRAFT_ID } from "@/lib/operations";
import { useAppStore, useHydrated } from "@/store/appStore";
import { selectHasHardViolation, useComparisonPair } from "@/store/selectors";

import {
  type MetricDeltas,
  displayDelta,
  isMeasured,
  isSameAsBaseline,
  likelyRange,
  metricText,
  useMetricDeltas,
} from "./metrics";

export interface HeadlineMetricsProps {
  className?: string;
}

/** Reads the name of whichever scenario is on screen as "proposed". */
function useProposedName(): string {
  return useAppStore((state) => {
    const id = state.selectedScenarioId;
    if (id === null || id === DRAFT_ID) return "Working draft";
    if (id === BASELINE_ID) return state.baseline.name;
    return state.scenarios.find((scenario) => scenario.id === id)?.name ?? "Working draft";
  });
}

export function HeadlineMetrics({ className = "" }: HeadlineMetricsProps) {
  const hydrated = useHydrated();
  const running = useAppStore((state) => state.status === "running");
  const { baseline, proposed, proposedScenarioId } = useComparisonPair();
  const deltas = useMetricDeltas(baseline, proposed);
  const proposedName = useProposedName();
  const unrunnable = useAppStore(selectHasHardViolation);

  const sameAsBaseline = isSameAsBaseline(baseline, proposed, proposedScenarioId);

  if (!hydrated) {
    return (
      <Card
        className={className}
        eyebrow="This week"
        title="Headline numbers"
        aria-busy="true"
        aria-live="polite"
      >
        <div className="flex flex-col gap-6">
          <SkeletonStat />
          <div className="grid grid-cols-2 gap-6 md:grid-cols-3">
            {Array.from({ length: 6 }, (_, index) => (
              <SkeletonStat key={index} />
            ))}
          </div>
          <Skeleton height={12} width="70%" />
        </div>
      </Card>
    );
  }

  if (!proposed) {
    return (
      <Card className={className} eyebrow="This week" title="Headline numbers">
        <EmptyState
          mark="○"
          title="No week simulated yet"
          description="Move a price, an hour or a person on the roster and the week runs itself. You can also press “Run again” on the run bar."
        />
      </Card>
    );
  }

  const summary = proposed.summary;
  const useDeltas = deltas !== null && !sameAsBaseline;

  return (
    <Card
      className={className}
      eyebrow={`${proposedName} · ${formatCount(proposed.runs)} simulated week${proposed.runs === 1 ? "" : "s"}`}
      title="Headline numbers"
      actions={
        sameAsBaseline ? (
          <span className="tag tag-soft">This is your current week</span>
        ) : deltas === null ? (
          <span className="tag tag-soft">Baseline still running</span>
        ) : (
          <span className="tag">vs your current week</span>
        )
      }
      aria-busy={running || undefined}
    >
      <div className="flex flex-col gap-6">
        {/* The engine simulates an impossible week anyway, so it must be labelled. */}
        {unrunnable ? (
          <p
            className="text-[13px] leading-snug"
            style={{
              margin: 0,
              border: "1.5px dashed var(--ink)",
              borderRadius: "var(--radius-input)",
              padding: "10px 14px",
              background:
                "repeating-linear-gradient(135deg, transparent 0 7px, rgba(0,0,0,0.05) 7px 8px)",
            }}
          >
            <span aria-hidden="true">✕ </span>
            This week cannot run as written. The figures below are what it would do if it could —
            see “Your limits and the rules” for what is broken.
          </p>
        ) : null}

        {/* Hero: the one number the whole page exists to move. */}
        <Stat
          label={METRIC_LABELS.operatingProfit.label}
          value={metricText(summary, "operatingProfit")}
          unit="per week"
          emphasis="accent"
          delta={useDeltas ? deltaFor(deltas, "operatingProfit") : undefined}
          footnote={
            <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <Band text={likelyRange(proposed, "operatingProfit")} />
              <span>
                {isMeasured(summary, "operatingMarginPercent")
                  ? `${metricText(summary, "operatingMarginPercent")} operating margin`
                  : "no revenue, so no margin to quote"}
              </span>
            </span>
          }
        />

        <div className="hairline-soft" />

        <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 xl:grid-cols-3">
          <Stat
            compact
            label={METRIC_LABELS.revenueExGst.label}
            value={metricText(summary, "revenueExGst")}
            delta={useDeltas ? deltaFor(deltas, "revenueExGst") : undefined}
            footnote={<Band text={likelyRange(proposed, "revenueExGst")} />}
          />

          <Stat
            compact
            label={METRIC_LABELS.labourCost.label}
            value={metricText(summary, "labourCost")}
            delta={useDeltas ? deltaFor(deltas, "labourCost") : undefined}
            footnote={
              <ShareFootnote
                text={
                  isMeasured(summary, "labourPercentOfRevenue")
                    ? `${metricText(summary, "labourPercentOfRevenue")} of revenue`
                    : "share of revenue unavailable"
                }
                deltas={useDeltas ? deltas : null}
                metric="labourPercentOfRevenue"
              />
            }
          />

          <Stat
            compact
            label={METRIC_LABELS.customersServed.label}
            value={metricText(summary, "customersServed")}
            delta={useDeltas ? deltaFor(deltas, "customersServed") : undefined}
            footnote={
              <span className="num">{`${metricText(summary, "customersArrived")} walked up`}</span>
            }
          />

          <Stat
            compact
            label={METRIC_LABELS.customersLostPercent.label}
            value={metricText(summary, "customersLostPercent")}
            delta={useDeltas ? deltaFor(deltas, "customersLostPercent") : undefined}
            footnote={
              <span className="num">{`${metricText(summary, "customersLost")} people a week`}</span>
            }
          />

          <Stat
            compact
            label={METRIC_LABELS.avgWaitMinutes.label}
            value={metricText(summary, "avgWaitMinutes")}
            delta={useDeltas ? deltaFor(deltas, "avgWaitMinutes") : undefined}
            footnote={
              <ShareFootnote
                text={`9 in 10 served inside ${metricText(summary, "p90WaitMinutes")}`}
                deltas={useDeltas ? deltas : null}
                metric="p90WaitMinutes"
              />
            }
          />

          <Stat
            compact
            label={METRIC_LABELS.wasteCost.label}
            value={metricText(summary, "wasteCost")}
            delta={useDeltas ? deltaFor(deltas, "wasteCost") : undefined}
            footnote={
              <ShareFootnote
                text={
                  isMeasured(summary, "wastePercentOfCostOfSales")
                    ? `${metricText(summary, "wastePercentOfCostOfSales")} of cost of sales`
                    : "nothing bought in to compare it with"
                }
                deltas={useDeltas ? deltas : null}
                metric="wastePercentOfCostOfSales"
              />
            }
          />
        </div>

        <p className="text-[13px] leading-relaxed text-char" style={{ margin: 0 }}>
          {sameAsBaseline
            ? "Nothing has been changed yet, so there is nothing to compare — these are the numbers your café makes today."
            : "▲ and ▼ show the change against your current week. A solid chip is an improvement, a dashed and hatched chip is a cost."}{" "}
          Figures are the mean of {formatCount(proposed.runs)} seeded weeks; the likely range is the
          10th to 90th percentile across those weeks.
        </p>
      </div>
    </Card>
  );
}

/** The p10–p90 band, or nothing at all when a single run produced no spread. */
function Band({ text }: { text: string | null }) {
  return text === null ? null : <span className="num">{text}</span>;
}

/** Turns an engine delta into the props `<Stat>` hands to `<Delta>`. */
function deltaFor(deltas: MetricDeltas, metric: MetricKey) {
  const delta = deltas.byMetric[metric];
  if (!delta) return undefined;
  return displayDelta(delta);
}

/**
 * A footnote that carries its own small delta chip — used where a tile shows an
 * amount but the owner thinks in the ratio underneath it (labour share, waste
 * share, the ninety-ninth customer's wait).
 */
function ShareFootnote({
  text,
  deltas,
  metric,
}: {
  text: ReactNode;
  deltas: MetricDeltas | null;
  metric: MetricKey;
}) {
  const delta = deltas?.byMetric[metric];
  return (
    <span className="flex flex-wrap items-center gap-2">
      <span className="num">{text}</span>
      {delta ? <Delta size="sm" {...displayDelta(delta)} /> : null}
    </span>
  );
}
