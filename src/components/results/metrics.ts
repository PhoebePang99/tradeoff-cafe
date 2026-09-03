"use client";

/**
 * Shared reading helpers for the results pane.
 *
 * Nothing here computes a café number. Every figure comes out of
 * `SimulationResult` / `MetricsSummary`, every delta comes out of the engine's
 * `describeDeltas`, and everything is rendered through `src/lib/format.ts`.
 * What this file adds is presentation logic the components must not each invent
 * for themselves: which metrics are meaningful, how a 0–1 ratio is spoken in
 * percentage points, and the p10–p90 band's wording.
 */

import { useMemo } from "react";

import type { DeltaSense } from "@/components/ui";
import { describeDeltas, tradeoffSentences } from "@/lib/engine";
import {
  EM_DASH,
  type DeltaUnit,
  deltaUnitForMetric,
  displayedDelta,
  formatMetric,
  formatMetricRange,
} from "@/lib/format";
import { METRIC_LABELS } from "@/lib/model";
import type {
  ConstraintViolation,
  MetricDelta,
  MetricKey,
  MetricsSummary,
  SimulationResult,
} from "@/lib/model";
import { BASELINE_ID, parametersEqual } from "@/lib/operations";

/**
 * Ratio metrics are stored as 0 when their denominator is 0 — a placeholder for
 * "undefined", not a measurement (see the note on `MetricsSummary`). A week with
 * no revenue has no labour share, so the tile shows an em dash instead of a
 * confident 0.0%.
 */
const RATIO_DENOMINATOR: Partial<Record<MetricKey, MetricKey>> = {
  operatingMarginPercent: "revenueExGst",
  labourPercentOfRevenue: "revenueExGst",
  customersLostPercent: "customersArrived",
  wastePercentOfCostOfSales: "costOfSales",
  revenuePerLabourHour: "staffHours",
  utilisationOverall: "staffHours",
  utilisationBarista: "staffHoursBarista",
  utilisationFrontOfHouse: "staffHoursFrontOfHouse",
  utilisationKitchen: "staffHoursKitchen",
};

/** False when the metric's denominator is zero, so the figure means nothing. */
export function isMeasured(summary: MetricsSummary, metric: MetricKey): boolean {
  const denominator = RATIO_DENOMINATOR[metric];
  if (denominator === undefined) return Number.isFinite(summary[metric]);
  return Number.isFinite(summary[denominator]) && summary[denominator] > 0;
}

/** The metric as the owner should read it, or an em dash when it is undefined. */
export function metricText(summary: MetricsSummary, metric: MetricKey): string {
  return isMeasured(summary, metric) ? formatMetric(summary[metric], METRIC_LABELS[metric]) : EM_DASH;
}

export interface DisplayDelta {
  value: number;
  unit: DeltaUnit;
  sense: DeltaSense;
}

/**
 * A `MetricDelta` in the units the `<Delta>` chip speaks. Utilisations are held
 * 0–1 and moved in percentage points, so they are scaled the way `explain.ts`
 * scales them for its sentences.
 *
 * The chip is computed from the delta's two *rounded* ends rather than from
 * `delta.delta`, because the chip sits beside two tiles that each rounded
 * themselves: an owner reading "2,254" and "2,251" must find "−3" on the chip,
 * not the mean difference of −3.5 that the engine measured. The engine's own
 * sentences still quote the unrounded movement, which is the honest figure to
 * speak in prose.
 */
export function displayDelta(delta: MetricDelta): DisplayDelta {
  const label = METRIC_LABELS[delta.metric];
  return {
    value: displayedDelta(delta.reference, delta.candidate, label),
    unit: deltaUnitForMetric(label),
    sense: label.betterWhen,
  };
}

/** "likely range $379–$2,513", or null when the run produced no band. */
export function likelyRange(result: SimulationResult, metric: MetricKey): string | null {
  const low = result.p10[metric];
  const high = result.p90[metric];
  if (low === undefined || high === undefined) return null;
  if (!Number.isFinite(low) || !Number.isFinite(high)) return null;
  return `likely range ${formatMetricRange(low, high, METRIC_LABELS[metric])}`;
}

export interface MetricDeltas {
  /** Every headline metric, in the engine's stable order. */
  list: readonly MetricDelta[];
  byMetric: Partial<Record<MetricKey, MetricDelta>>;
}

/**
 * The proposed week measured against the baseline week. Null until both results
 * exist, which is the honest state while the store is still simulating.
 */
export function useMetricDeltas(
  baseline: SimulationResult | undefined,
  proposed: SimulationResult | undefined,
): MetricDeltas | null {
  return useMemo(() => {
    if (!baseline || !proposed) return null;
    const list = describeDeltas(baseline.summary, proposed.summary);
    const byMetric: Partial<Record<MetricKey, MetricDelta>> = {};
    for (const delta of list) byMetric[delta.metric] = delta;
    return { list, byMetric };
  }, [baseline, proposed]);
}

/** The engine's "what you gain, what it costs you" sentences. */
export function useTradeoffs(
  deltas: MetricDeltas | null,
  violations: readonly ConstraintViolation[],
): readonly string[] {
  return useMemo(
    () => (deltas === null ? [] : tradeoffSentences(deltas.list, violations)),
    [deltas, violations],
  );
}

/**
 * True when the scenario on screen is the owner's current week — either because
 * they are looking at the baseline itself, or because the draft has been edited
 * back to exactly the baseline's parameters. Deltas against yourself are noise.
 */
export function isSameAsBaseline(
  baseline: SimulationResult | undefined,
  proposed: SimulationResult | undefined,
  proposedScenarioId: string,
): boolean {
  if (proposedScenarioId === BASELINE_ID) return true;
  if (!baseline || !proposed) return false;
  return parametersEqual(baseline.params, proposed.params);
}
