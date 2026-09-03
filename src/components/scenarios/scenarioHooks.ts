"use client";

/**
 * Store-reading hooks shared by the scenario surfaces.
 *
 * Everything here selects a primitive or a slice that already lives in the store
 * (zustand v5 re-renders on reference change), and nothing keeps a copy of
 * domain state. The one derived value — the draft's parameter diff — is memoised
 * from those slices rather than stored.
 */

import { useEffect, useMemo } from "react";

import type { Scenario, SimulationResult } from "@/lib/model/types";
import { BASELINE_ID } from "@/lib/operations";
import { useAppStore, useHydrated } from "@/store/appStore";
import { selectResultById, useScenarios } from "@/store/selectors";
import { diffParameters, type ParameterChange } from "./paramDiff";

/**
 * The saved scenario the draft was loaded from. A draft with no source is still
 * measured against the baseline — that is what "3 changes" has to mean before
 * anything has been saved.
 */
export interface DraftSource {
  /** What the draft is compared against; never undefined once hydrated. */
  scenario: Scenario;
  /** Null when the draft has been orphaned or never loaded from anything. */
  sourceScenarioId: string | null;
  /** True when `scenario` is a real source rather than the fallback baseline. */
  hasSource: boolean;
}

export function useDraftSource(): DraftSource {
  const baseline = useAppStore((state) => state.baseline);
  const sourceScenarioId = useAppStore((state) => state.draft.sourceScenarioId);
  const scenarios = useScenarios();

  const source =
    sourceScenarioId === null || sourceScenarioId === BASELINE_ID
      ? undefined
      : scenarios.find((scenario) => scenario.id === sourceScenarioId);

  return {
    scenario: source ?? baseline,
    sourceScenarioId,
    hasSource: sourceScenarioId !== null,
  };
}

/** Which levers the draft has moved away from its source. */
export function useDraftChanges(): ParameterChange[] {
  const draftParams = useAppStore((state) => state.draft.params);
  const { scenario } = useDraftSource();
  return useMemo(() => diffParameters(scenario.params, draftParams), [scenario.params, draftParams]);
}

/**
 * Which levers the draft has moved away from the baseline. Not the same list as
 * `useDraftChanges` once the draft has been loaded from a saved candidate, and
 * it is this one that decides whether "reset to baseline levers" does anything.
 */
export function useChangesFromBaseline(): ParameterChange[] {
  const baselineParams = useAppStore((state) => state.baseline.params);
  const draftParams = useAppStore((state) => state.draft.params);
  return useMemo(() => diffParameters(baselineParams, draftParams), [baselineParams, draftParams]);
}

export function useScenarioResult(scenarioId: string): SimulationResult | undefined {
  return useAppStore(selectResultById(scenarioId));
}

/**
 * Makes sure every scenario on screen has a result to show.
 *
 * `readMetrics` is the read-only operation: it recomputes only what is stale and
 * writes nothing to the activity log, so calling it for a library card is not an
 * event in the owner's story. The id list is passed as a joined key so the effect
 * re-runs when the set changes, not on every render.
 */
export function useEnsureResults(scenarioIds: readonly string[]): void {
  const hydrated = useHydrated();
  const readMetrics = useAppStore((state) => state.readMetrics);
  const key = scenarioIds.join("|");

  useEffect(() => {
    if (!hydrated) return;
    for (const scenarioId of key.split("|")) {
      if (scenarioId.length > 0) readMetrics({ scenarioId });
    }
  }, [key, hydrated, readMetrics]);
}
