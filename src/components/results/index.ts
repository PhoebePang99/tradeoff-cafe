/**
 * Results pane — the top of the right-hand column.
 *
 * Every component here is a client component with no required props: each one
 * reads the store for itself so the shell can drop it anywhere, and each one
 * designs its own not-hydrated, no-result and nothing-changed states.
 *
 * ┌──────────────────────┬──────────────────────────────┬──────────────────────────────────────────┬────────────────────────────────────┐
 * │ Component            │ Props                        │ Store slices read                        │ Actions called                     │
 * ├──────────────────────┼──────────────────────────────┼──────────────────────────────────────────┼────────────────────────────────────┤
 * │ RunControls          │ className?: string           │ status, runConfig, hydrated,             │ setRunConfig, runSimulation,       │
 * │                      │                              │ useComparisonPair (proposed result +     │ readMetrics                        │
 * │                      │                              │ proposedScenarioId)                      │                                    │
 * │ HeadlineMetrics      │ className?: string           │ status, hydrated, selectedScenarioId,    │ — (read only)                      │
 * │                      │                              │ baseline.name, scenarios[].name,         │                                    │
 * │                      │                              │ useComparisonPair                        │                                    │
 * │ PlainEnglishSummary  │ className?: string           │ status, hydrated, useComparisonPair,     │ — (read only)                      │
 * │                      │                              │ useViolations                            │                                    │
 * │ ViolationsList       │ className?: string           │ hydrated, useComparisonPair,             │ — (read only)                      │
 * │                      │                              │ useViolations                            │                                    │
 * │ StaffUtilisation     │ className?: string           │ hydrated, ownerConstraints               │ — (read only)                      │
 * │                      │                              │ .maxStaffUtilisation, useComparisonPair  │                                    │
 * │ WorkingLedger        │ className?: string           │ hydrated, baseline.name,                 │ — (read only)                      │
 * │                      │                              │ selectedScenarioId, scenarios[].name,    │                                    │
 * │                      │                              │ useComparisonPair (reads `.working`)     │                                    │
 * └──────────────────────┴──────────────────────────────┴──────────────────────────────────────────┴────────────────────────────────────┘
 *
 * Suggested order in the results column: RunControls, HeadlineMetrics,
 * WorkingLedger, PlainEnglishSummary, ViolationsList, StaffUtilisation.
 *
 * `WorkingLedger` prints the profit and loss line by line from
 * `SimulationResult.working`. It performs no arithmetic of its own — see the
 * note at the top of the file — and remembers only whether it is open, in
 * localStorage under `tradeoff-cafe:ui:working-open:v1`.
 *
 * Shared reading helpers live in `./metrics` and are exported for the sibling
 * comparison area: they never compute a café number, they only decide which
 * figures are meaningful and how a delta is spoken.
 */

export { HeadlineMetrics } from "./HeadlineMetrics";
export type { HeadlineMetricsProps } from "./HeadlineMetrics";

export { PlainEnglishSummary } from "./PlainEnglishSummary";
export type { PlainEnglishSummaryProps } from "./PlainEnglishSummary";

export { RunControls } from "./RunControls";
export type { RunControlsProps } from "./RunControls";

export { StaffUtilisation, UTILISATION_GUIDANCE } from "./StaffUtilisation";
export type { StaffUtilisationProps } from "./StaffUtilisation";

export { ViolationsList } from "./ViolationsList";
export type { ViolationsListProps } from "./ViolationsList";

export { WorkingLedger } from "./WorkingLedger";
export type { WorkingLedgerProps } from "./WorkingLedger";

export {
  displayDelta,
  isMeasured,
  isSameAsBaseline,
  likelyRange,
  metricText,
  useMetricDeltas,
  useTradeoffs,
} from "./metrics";
export type { DisplayDelta, MetricDeltas } from "./metrics";
