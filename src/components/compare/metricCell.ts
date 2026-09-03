/**
 * Rendering one metric of one scenario.
 *
 * Nothing here computes a metric: it reads the value the engine put in
 * `MetricsSummary` and the delta the `compareScenarios` operation put in
 * `MetricDelta`, decides whether the figure is a measurement at all, and hands
 * both to `src/lib/format.ts`.
 */

import {
  EM_DASH,
  deltaUnitForMetric,
  displayedDelta,
  formatMetric,
  metricDisplayScale,
} from "@/lib/format";
import type { DeltaUnit } from "@/lib/format";
import { METRIC_LABELS } from "@/lib/model/types";
import type { MetricKey, MetricsSummary } from "@/lib/model/types";
import { RATIO_DENOMINATOR } from "./theme";
import type { ComparisonSeries } from "./useComparison";

/**
 * A ratio whose denominator is 0 is stored as 0 — a placeholder for
 * "undefined", not a measurement. A week that took nothing has no operating
 * margin, so the cell must read as an em dash instead of a confident 0.0%.
 */
export function isMeasured(summary: MetricsSummary, metric: MetricKey): boolean {
  const denominator = RATIO_DENOMINATOR[metric];
  if (denominator === undefined) return Number.isFinite(summary[metric]);
  return Number.isFinite(summary[metric]) && summary[denominator] !== 0;
}

export function metricText(summary: MetricsSummary, metric: MetricKey): string {
  return isMeasured(summary, metric) ? formatMetric(summary[metric], METRIC_LABELS[metric]) : EM_DASH;
}

/**
 * Utilisations are stored 0–1 but spoken in percentage points, which is the unit
 * `deltaUnitForMetric` reports for them, so the raw delta is scaled to match.
 */
export function displayScale(metric: MetricKey): number {
  return metricDisplayScale(METRIC_LABELS[metric]);
}

/**
 * The delta as the `<Delta>` primitive wants it: already in its display unit,
 * and derived from the two ends *as the table prints them*. The chip sits in
 * the same column as the candidate's figure and one column from the reference's,
 * so it has to be exactly the difference between those two printed numbers
 * rather than the difference of the unrounded means behind them.
 */
export function metricDeltaValue(series: ComparisonSeries, metric: MetricKey): number {
  const delta = series.deltas.get(metric);
  if (delta === undefined) return 0;
  return displayedDelta(delta.reference, delta.candidate, METRIC_LABELS[metric]);
}

/** Whether a delta is worth drawing at all — both ends have to be measurements. */
export function hasComparableDelta(
  reference: MetricsSummary,
  series: ComparisonSeries,
  metric: MetricKey,
): boolean {
  return (
    series.deltas.has(metric) &&
    isMeasured(reference, metric) &&
    isMeasured(series.summary, metric)
  );
}

/** The unit a metric's delta carries; `format.ts` owns the mapping. */
export function deltaUnitFor(metric: MetricKey): DeltaUnit {
  return deltaUnitForMetric(METRIC_LABELS[metric]);
}
