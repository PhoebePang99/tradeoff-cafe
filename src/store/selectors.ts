/**
 * Selectors for the shared store.
 *
 * Zustand v5 re-renders whenever a selector returns a *different reference*, so
 * these are written to return either a primitive or a slice that already lives
 * in the state. Nothing here builds a fresh object or array on every call: where
 * a caller genuinely needs a tuple, there is a `useShallow`-backed hook instead
 * of a plain selector.
 */

import { useShallow } from "zustand/react/shallow";

import type {
  ConstraintViolation,
  MetricsSummary,
  Scenario,
  SimulationResult,
} from "@/lib/model/types";
import { BASELINE_ID, DRAFT_ID } from "@/lib/operations";
import type { ActivityEntry, AppState, PendingApproval } from "@/lib/operations";
import { useAppStore } from "./appStore";

/** Shared empty results, so "nothing yet" is always the same reference. */
const NO_VIOLATIONS: readonly ConstraintViolation[] = Object.freeze([]);
const NO_SCENARIOS: readonly Scenario[] = Object.freeze([]);

/* ------------------------------------------------------------------ *
 * Results
 * ------------------------------------------------------------------ */

export function selectBaselineResult(state: AppState): SimulationResult | undefined {
  return state.results[BASELINE_ID];
}

export function selectDraftResult(state: AppState): SimulationResult | undefined {
  return state.results[DRAFT_ID];
}

/**
 * What the interface calls "proposed": the saved scenario the owner picked, or
 * the working draft when they have not picked one.
 */
export function selectProposedResult(state: AppState): SimulationResult | undefined {
  const id = state.selectedScenarioId ?? DRAFT_ID;
  return state.results[id];
}

export function selectProposedScenarioId(state: AppState): string {
  return state.selectedScenarioId ?? DRAFT_ID;
}

export function selectResultById(scenarioId: string) {
  return (state: AppState): SimulationResult | undefined => state.results[scenarioId];
}

export function selectProposedSummary(state: AppState): MetricsSummary | undefined {
  return selectProposedResult(state)?.summary;
}

/* ------------------------------------------------------------------ *
 * Scenarios
 * ------------------------------------------------------------------ */

export function selectScenarioById(scenarioId: string) {
  return (state: AppState): Scenario | undefined => {
    if (scenarioId === BASELINE_ID) return state.baseline;
    return state.scenarios.find((scenario) => scenario.id === scenarioId);
  };
}

export function selectScenarios(state: AppState): readonly Scenario[] {
  return state.scenarios.length === 0 ? NO_SCENARIOS : state.scenarios;
}

export function selectSelectedScenario(state: AppState): Scenario | undefined {
  const id = state.selectedScenarioId;
  return id === null ? undefined : selectScenarioById(id)(state);
}

export function selectIsDirty(state: AppState): boolean {
  return state.draft.dirty;
}

export function selectStatus(state: AppState): AppState["status"] {
  return state.status;
}

export function selectActivity(state: AppState): readonly ActivityEntry[] {
  return state.activity;
}

/**
 * Violations of whichever scenario is on screen as "proposed". Falls back to a
 * frozen empty array so a component can map over it before the first run.
 */
export function selectViolations(state: AppState): readonly ConstraintViolation[] {
  return selectProposedResult(state)?.violations ?? NO_VIOLATIONS;
}

export function selectHasHardViolation(state: AppState): boolean {
  return selectViolations(state).some((violation) => violation.severity === "hard");
}

/* ------------------------------------------------------------------ *
 * Hooks for the shapes a selector cannot return safely
 * ------------------------------------------------------------------ */

export interface ComparisonPair {
  baseline: SimulationResult | undefined;
  proposed: SimulationResult | undefined;
  proposedScenarioId: string;
}

/**
 * The two results every comparison surface needs. Built fresh on each call, so
 * it is only ever exposed through `useShallow` — a plain selector returning this
 * object would re-render on every store write.
 */
export function selectComparisonPair(state: AppState): ComparisonPair {
  return {
    baseline: selectBaselineResult(state),
    proposed: selectProposedResult(state),
    proposedScenarioId: selectProposedScenarioId(state),
  };
}

export function useComparisonPair(): ComparisonPair {
  return useAppStore(useShallow(selectComparisonPair));
}

/** The ids in the library comparison, plus the baseline they measure against. */
export function useCompareIds(): readonly string[] {
  return useAppStore(useShallow((state) => state.compareIds));
}

export function useScenarios(): readonly Scenario[] {
  return useAppStore(useShallow(selectScenarios));
}

export function useActivity(): readonly ActivityEntry[] {
  return useAppStore(useShallow(selectActivity));
}

export function useViolations(): readonly ConstraintViolation[] {
  return useAppStore(useShallow(selectViolations));
}

/* ------------------------------------------------------------------ *
 * Owner approvals
 * ------------------------------------------------------------------ */

const NO_APPROVALS: readonly PendingApproval[] = Object.freeze([]);

export function selectPendingApprovals(state: AppState): readonly PendingApproval[] {
  return state.pendingApprovals.length === 0 ? NO_APPROVALS : state.pendingApprovals;
}

/** What an agent has asked for and the owner has not yet answered. */
export function usePendingApprovals(): readonly PendingApproval[] {
  return useAppStore(useShallow(selectPendingApprovals));
}
