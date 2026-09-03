"use client";

import { useMemo } from "react";
import { useShallow } from "zustand/react/shallow";

import {
  BASELINE_ID,
  DRAFT_ID,
  MAX_COMPARE_SCENARIOS,
  compareScenarios as compareScenariosOperation,
  isResultFresh,
  parametersEqual,
  resolveScenario,
} from "@/lib/operations";
import type { AppState, ComparisonCandidate, OperationContext } from "@/lib/operations";
import { METRIC_KEYS } from "@/lib/model/types";
import type {
  CellMetrics,
  ConstraintViolation,
  MetricDelta,
  MetricKey,
  MetricsSummary,
  ProductGroup,
} from "@/lib/model/types";
import { useAppStore } from "@/store/appStore";
import { CANDIDATE_STYLES, REFERENCE_STYLE, type SeriesStyle } from "./theme";

/* ------------------------------------------------------------------ *
 * Shapes the comparison surfaces render
 * ------------------------------------------------------------------ */

export type SeriesRole = "reference" | "proposed" | "candidate";

export interface ComparisonSeries {
  scenarioId: string;
  name: string;
  role: SeriesRole;
  /** Position in the palette; also picks the hatch pattern for "lost". */
  seriesIndex: number;
  style: SeriesStyle;
  summary: MetricsSummary;
  /** Mean cell metrics, when the engine produced them for this scenario. */
  cells: readonly CellMetrics[];
  /** What the week's waste cost in each group, straight from the engine. */
  wasteCostByGroup: Readonly<Record<ProductGroup, number>>;
  /** Empty on the reference: it is what everything else is measured against. */
  deltas: ReadonlyMap<MetricKey, MetricDelta>;
  /** Sentences from `explain.tradeoffSentences`, via `compareScenarios`. */
  tradeoffs: readonly string[];
  violations: readonly ConstraintViolation[];
  satisfiesConstraints: boolean;
}

export type ComparisonStatus = "loading" | "empty" | "error" | "ready";

export interface ComparisonView {
  status: ComparisonStatus;
  /** Set when `status` is "error" — the operation's own message, verbatim. */
  message?: string;
  reference?: ComparisonSeries;
  candidates: readonly ComparisonSeries[];
  /** All series in draw order: reference first, then proposed, then the rest. */
  series: readonly ComparisonSeries[];
  recommendation?: string;
  runs: number;
  seed: number;
  /** The owner's non-negotiable wait, for the reference line on the wait chart. */
  waitLimitMinutes?: number;
}

const NO_DELTAS: ReadonlyMap<MetricKey, MetricDelta> = new Map();
const NO_CELLS: readonly CellMetrics[] = [];
const NO_WASTE_COST: Readonly<Record<ProductGroup, number>> = Object.freeze({
  coffee: 0,
  otherDrinks: 0,
  food: 0,
});
const NO_SERIES: readonly ComparisonSeries[] = [];

const EMPTY_VIEW: ComparisonView = {
  status: "loading",
  candidates: NO_SERIES,
  series: NO_SERIES,
  runs: 0,
  seed: 0,
};

/* ------------------------------------------------------------------ *
 * The hook
 * ------------------------------------------------------------------ */

/**
 * True when every scenario named already has a result describing its *current*
 * parameters, so reading the comparison cannot start a simulation.
 *
 * An id nothing resolves to counts as ready: there is no week to wait for, and
 * the operation turns it into the NOT_FOUND the panel reports.
 */
export function comparisonResultsReady(state: AppState, scenarioIds: readonly string[]): boolean {
  return scenarioIds.every((scenarioId) => {
    const scenario = resolveScenario(state, scenarioId);
    return scenario === undefined || isResultFresh(state.results[scenarioId], scenario.params);
  });
}

/**
 * The one place the comparison numbers come from.
 *
 * It calls the *operation* `compareScenarios` — the same pure function the store
 * action and the future WebMCP tool call — rather than subtracting summaries
 * itself, so a delta, a direction and a trade-off sentence can never disagree
 * between the table, the charts and an agent's answer.
 *
 * Two calls, threaded through the state the first one returns:
 *
 * 1. every `MetricKey`, which is what the table has rows for;
 * 2. the default headline set, whose ordering is what `tradeoffSentences` and
 *    the recommendation are written against. Asking for all thirty metrics
 *    changes which movement the trade-off sentence picks second, so the prose
 *    is taken from the call the operation is tuned for.
 *
 * The second call is nearly free: the first one has already put fresh results
 * for every scenario into the state handed to it.
 *
 * Both calls are made only once every scenario involved already has a *fresh*
 * cached result. `compareScenarios` would otherwise happily simulate a missing
 * one — twenty seeded weeks, synchronously, inside a render pass, for the very
 * scenarios whose results were just invalidated. So a stale set is reported as
 * "loading" and the store's own debounced auto-simulation fills it in; it
 * already covers the draft, the baseline, the selection, `compareIds` and every
 * saved scenario, which is exactly the set this panel asks for.
 *
 * The returned state is deliberately dropped instead of committed. The operation
 * is pure and read-only, and this is a render path.
 */
export function useComparison(): ComparisonView {
  const hydrated = useAppStore((state) => state.hydrated);

  // `useShallow` hands back the previous object whenever every slice is
  // reference-equal, so this memo re-runs only when something it actually reads
  // has changed — not on every `status` flip during a run.
  const slices = useAppStore(
    useShallow((state) => ({
      version: state.version,
      cafe: state.cafe,
      baseline: state.baseline,
      scenarios: state.scenarios,
      draft: state.draft,
      results: state.results,
      locks: state.locks,
      ownerConstraints: state.ownerConstraints,
      runConfig: state.runConfig,
      selectedScenarioId: state.selectedScenarioId,
      compareIds: state.compareIds,
    })),
  );

  return useMemo<ComparisonView>(() => {
    if (!hydrated) return EMPTY_VIEW;

    const proposedId = slices.selectedScenarioId ?? DRAFT_ID;
    const referenceId = BASELINE_ID;

    const candidateIds = [proposedId, ...slices.compareIds]
      .filter((id, index, all) => all.indexOf(id) === index)
      .filter((id) => id !== referenceId)
      .slice(0, MAX_COMPARE_SCENARIOS);

    // Nothing has been changed yet: the draft still is the baseline and no saved
    // scenario has been put beside it.
    if (
      candidateIds.length === 1 &&
      candidateIds[0] === DRAFT_ID &&
      parametersEqual(slices.draft.params, slices.baseline.params)
    ) {
      return { ...EMPTY_VIEW, status: "empty" };
    }

    // `compareScenarios` wants at least two ids. With a single candidate the
    // reference joins the field, which also lets the recommendation say the
    // honest thing when the change is not worth making: keep trading as you are.
    const scenarioIds =
      candidateIds.length >= 2 ? candidateIds : [referenceId, ...candidateIds];

    const state: AppState = { ...slices, activity: [], pendingApprovals: [], status: "idle" };

    // An id that resolves to nothing is left to the operation, which names it in
    // a NOT_FOUND the panel can show; an id that resolves but has no current
    // result means the store is still catching up.
    if (!comparisonResultsReady(state, [referenceId, ...candidateIds])) {
      return { ...EMPTY_VIEW, status: "loading" };
    }

    const ctx: OperationContext = {
      now: new Date(0).toISOString(),
      idGen: () => "compare",
      source: "ui",
    };

    const detailed = compareScenariosOperation(
      state,
      { scenarioIds, against: referenceId, metrics: [...METRIC_KEYS] },
      ctx,
    );
    if (!detailed.result.ok) {
      return { ...EMPTY_VIEW, status: "error", message: detailed.result.error.message };
    }

    const headline = compareScenariosOperation(
      detailed.state,
      { scenarioIds, against: referenceId },
      ctx,
    );
    const prose = headline.result.ok ? headline.result.data : undefined;
    const proseById = new Map(
      (prose?.candidates ?? []).map((candidate) => [candidate.scenarioId, candidate]),
    );

    const data = detailed.result.data;
    const cellsFor = (scenarioId: string): readonly CellMetrics[] =>
      detailed.state.results[scenarioId]?.meanCells ?? NO_CELLS;
    const wasteCostFor = (scenarioId: string): Readonly<Record<ProductGroup, number>> =>
      detailed.state.results[scenarioId]?.wasteCostByGroup ?? NO_WASTE_COST;

    const reference: ComparisonSeries = {
      scenarioId: data.reference.scenarioId,
      name: data.reference.name,
      role: "reference",
      seriesIndex: 0,
      style: REFERENCE_STYLE,
      summary: data.reference.summary,
      cells: cellsFor(data.reference.scenarioId),
      wasteCostByGroup: wasteCostFor(data.reference.scenarioId),
      deltas: NO_DELTAS,
      tradeoffs: [],
      violations: data.reference.violations,
      satisfiesConstraints: data.reference.violations.every(
        (violation) => violation.severity !== "hard",
      ),
    };

    const toSeries = (candidate: ComparisonCandidate, index: number): ComparisonSeries => ({
      scenarioId: candidate.scenarioId,
      name: candidate.name,
      role: index === 0 ? "proposed" : "candidate",
      seriesIndex: index + 1,
      style: CANDIDATE_STYLES[Math.min(index, CANDIDATE_STYLES.length - 1)],
      summary: candidate.summary,
      cells: cellsFor(candidate.scenarioId),
      wasteCostByGroup: wasteCostFor(candidate.scenarioId),
      deltas: new Map(candidate.deltas.map((delta) => [delta.metric, delta])),
      tradeoffs: proseById.get(candidate.scenarioId)?.tradeoffs ?? candidate.tradeoffs,
      violations: candidate.violations,
      satisfiesConstraints: candidate.satisfiesConstraints,
    });

    // The padded reference is a device for the operation's two-id minimum; it is
    // never drawn as a candidate.
    const candidates = data.candidates
      .filter((candidate) => candidate.scenarioId !== referenceId)
      .map(toSeries);

    if (candidates.length === 0) return { ...EMPTY_VIEW, status: "empty" };

    return {
      status: "ready",
      reference,
      candidates,
      series: [reference, ...candidates],
      recommendation: prose?.recommendation ?? data.recommendation,
      runs: data.runs,
      seed: data.seed,
      waitLimitMinutes: slices.ownerConstraints.maxAverageWaitMinutes,
    };
  }, [hydrated, slices]);
}
