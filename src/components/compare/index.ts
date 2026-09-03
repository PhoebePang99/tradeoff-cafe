/**
 * Comparison area — baseline vs proposed, in charts, a table and sentences.
 *
 * Everything below reads the store through `useComparison`, which calls the
 * `compareScenarios` operation (the same pure function the store action and the
 * future WebMCP tool call). No component in this directory subtracts one
 * summary from another, formats a number itself, or writes to the store.
 *
 * ┌──────────────────────────────────────────────────────────────────────────┐
 * │ ComparisonPanel — the top-level surface. Compose this one.                │
 * │   props: { className?: string }                                           │
 * │   reads: hydrated, status, version, cafe, baseline, scenarios, draft,     │
 * │          results, locks, ownerConstraints, runConfig, selectedScenarioId, │
 * │          compareIds                                                       │
 * │   calls: no store actions — the panel is read-only. It relies on the      │
 * │          store's debounced auto-simulation to keep `results` fresh.       │
 * ├──────────────────────────────────────────────────────────────────────────┤
 * │ ComparisonCharts                                                          │
 * │   props: { reference, candidates, series, waitLimitMinutes?, className? } │
 * │   reads/calls: nothing — pure presentation of the props above.            │
 * │   Four figures: weekly P&L, customers served vs lost, average wait by     │
 * │   cell (with the owner's wait limit as a dotted rule), waste by group.    │
 * ├──────────────────────────────────────────────────────────────────────────┤
 * │ ComparisonTable                                                           │
 * │   props: { reference, candidates, className? }                            │
 * │   reads/calls: nothing. Every `MetricsSummary` key as a row; candidates   │
 * │   as columns; deltas rendered with the <Delta> primitive.                 │
 * ├──────────────────────────────────────────────────────────────────────────┤
 * │ TradeoffsList                                                             │
 * │   props: { reference, candidates, recommendation?, className? }           │
 * │   reads/calls: nothing. The operation's own trade-off sentences and       │
 * │   recommendation, plus hard/owner/award violations of each candidate.     │
 * ├──────────────────────────────────────────────────────────────────────────┤
 * │ useComparison(): ComparisonView — the hook the three surfaces share.      │
 * │   reads: the slices listed under ComparisonPanel.                         │
 * │   calls: `compareScenarios` from @/lib/operations (pure, read-only).      │
 * └──────────────────────────────────────────────────────────────────────────┘
 */

export { ComparisonPanel } from "./ComparisonPanel";
export type { ComparisonPanelProps } from "./ComparisonPanel";

export { ComparisonCharts } from "./ComparisonCharts";
export type { ComparisonChartsProps } from "./ComparisonCharts";

export { ComparisonTable } from "./ComparisonTable";
export type { ComparisonTableProps } from "./ComparisonTable";

export { TradeoffsList } from "./TradeoffsList";
export type { TradeoffsListProps } from "./TradeoffsList";

export { useComparison } from "./useComparison";
export type { ComparisonSeries, ComparisonStatus, ComparisonView, SeriesRole } from "./useComparison";

export { CANDIDATE_STYLES, METRIC_GROUPS, REFERENCE_STYLE } from "./theme";
export type { MetricGroup, SeriesStyle } from "./theme";
