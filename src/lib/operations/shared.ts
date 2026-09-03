/**
 * Plumbing shared by the five operations: the initial state, scenario lookup,
 * result freshness, activity logging and the error/result constructors.
 *
 * Nothing here is exported to the interface except `createInitialState`; the
 * rest exists so the five operation files stay about their own decision.
 */

import { cloneParameters, runSimulation as runEngineSimulation } from "../engine/aggregate";
import {
  DAYPARTS,
  DAY_TYPES,
  PARAMETER_BOUNDS,
  PRODUCT_GROUPS,
  STAFF_ROLES,
} from "../model/types";
import type {
  OwnerConstraints,
  Scenario,
  ScenarioParameters,
  SimulationResult,
} from "../model/types";
import {
  SAMPLE_BASELINE_PARAMETERS,
  SAMPLE_CAFE,
  SAMPLE_LOCKS,
  SAMPLE_OWNER_CONSTRAINTS,
} from "../model/sampleCafe";
import {
  ACTIVITY_DETAIL_LIMIT,
  ACTIVITY_LIMIT,
  APP_STATE_VERSION,
  BASELINE_ID,
  DRAFT_ID,
} from "./types";
import type {
  ActivityEntry,
  AppState,
  OperationContext,
  OperationError,
  OperationErrorCode,
  OperationName,
  OperationResult,
  RunConfig,
} from "./types";

/** The store's own defaults. 20 runs is fast enough to feel live at 150 ms. */
export const DEFAULT_RUN_CONFIG = { runs: 20, seed: 42 } as const;

export const BASELINE_SCENARIO_NAME = "Current operation";

/**
 * The limits the sample café starts with — the "now …" reading every
 * non-negotiable is shown against, and what "restore the starting limits"
 * restores. Frozen: it is a reference, never a live object.
 */
export const DEFAULT_OWNER_CONSTRAINTS: OwnerConstraints = Object.freeze({
  ...SAMPLE_OWNER_CONSTRAINTS,
});

/**
 * Structural guard for parameters that did not come from the store — a pasted
 * export, say. It answers only "is this the right shape"; bounds are a separate
 * question, answered by `clampToBounds`.
 */
export function isScenarioParametersShape(value: unknown): value is ScenarioParameters {
  if (typeof value !== "object" || value === null) return false;
  const candidate = value as Record<string, unknown>;
  const { prices, prep, hours, roster } = candidate;
  const isRecord = (entry: unknown): entry is Record<string, unknown> =>
    typeof entry === "object" && entry !== null && !Array.isArray(entry);
  const isNumber = (entry: unknown): entry is number =>
    typeof entry === "number" && Number.isFinite(entry);

  if (!isRecord(prices) || !isRecord(prep) || !isRecord(hours) || !isRecord(roster)) return false;
  for (const group of PRODUCT_GROUPS) {
    if (!isNumber(prices[group]) || !isNumber(prep[group])) return false;
  }
  for (const day of DAY_TYPES) {
    const trading = hours[day];
    if (!isRecord(trading)) return false;
    if (typeof trading.open !== "boolean") return false;
    if (!isNumber(trading.openAt) || !isNumber(trading.closeAt)) return false;
    const byDaypart = roster[day];
    if (!isRecord(byDaypart)) return false;
    for (const daypart of DAYPARTS) {
      const byRole = byDaypart[daypart];
      if (!isRecord(byRole)) return false;
      for (const role of STAFF_ROLES) {
        if (!isNumber(byRole[role])) return false;
      }
    }
  }
  return true;
}

/* ------------------------------------------------------------------ *
 * Initial state
 * ------------------------------------------------------------------ */

/**
 * The sample café, ready to run. `now` is injected so two calls in a test are
 * identical and so nothing here reads the clock.
 */
export function createInitialState(now: string): AppState {
  const baselineParams = cloneParameters(SAMPLE_BASELINE_PARAMETERS);
  const baseline: Scenario = {
    id: BASELINE_ID,
    name: BASELINE_SCENARIO_NAME,
    notes: `${SAMPLE_CAFE.name} as it trades today.`,
    params: baselineParams,
    createdAt: now,
    updatedAt: now,
    isBaseline: true,
  };

  return {
    version: APP_STATE_VERSION,
    cafe: SAMPLE_CAFE,
    baseline,
    scenarios: [],
    draft: {
      params: cloneParameters(baselineParams),
      sourceScenarioId: BASELINE_ID,
      dirty: false,
    },
    results: {},
    locks: [...SAMPLE_LOCKS],
    ownerConstraints: { ...SAMPLE_OWNER_CONSTRAINTS },
    runConfig: { ...DEFAULT_RUN_CONFIG },
    selectedScenarioId: null,
    compareIds: [],
    activity: [],
    pendingApprovals: [],
    status: "idle",
  };
}

/* ------------------------------------------------------------------ *
 * Results
 * ------------------------------------------------------------------ */

export function ok<T>(data: T, warnings?: string[]): OperationResult<T> {
  return warnings && warnings.length > 0 ? { ok: true, data, warnings } : { ok: true, data };
}

export function fail<T>(
  code: OperationErrorCode,
  message: string,
  details?: unknown,
): OperationResult<T> {
  const error: OperationError = details === undefined ? { code, message } : { code, message, details };
  return { ok: false, error };
}

/* ------------------------------------------------------------------ *
 * Scenario lookup
 * ------------------------------------------------------------------ */

export type ScenarioKind = "draft" | "baseline" | "scenario";

export interface ResolvedScenario {
  id: string;
  kind: ScenarioKind;
  name: string;
  params: ScenarioParameters;
}

/** Resolves "draft", "baseline" or a saved id. Undefined means NOT_FOUND. */
export function resolveScenario(state: AppState, scenarioId: string): ResolvedScenario | undefined {
  if (scenarioId === DRAFT_ID) {
    return { id: DRAFT_ID, kind: "draft", name: "Working draft", params: state.draft.params };
  }
  if (scenarioId === BASELINE_ID) {
    return {
      id: BASELINE_ID,
      kind: "baseline",
      name: state.baseline.name,
      params: state.baseline.params,
    };
  }
  const scenario = state.scenarios.find((candidate) => candidate.id === scenarioId);
  if (!scenario) return undefined;
  return { id: scenario.id, kind: "scenario", name: scenario.name, params: scenario.params };
}

/** Every id a caller may legally name, for a helpful NOT_FOUND payload. */
export function knownScenarioIds(state: AppState): string[] {
  return [DRAFT_ID, BASELINE_ID, ...state.scenarios.map((scenario) => scenario.id)];
}

export function notFound<T>(state: AppState, scenarioId: string): OperationResult<T> {
  return fail<T>("NOT_FOUND", `No scenario with id "${scenarioId}".`, {
    scenarioId,
    knownScenarioIds: knownScenarioIds(state),
  });
}

/* ------------------------------------------------------------------ *
 * Parameter identity
 * ------------------------------------------------------------------ */

/** Deep equality over the parameter tree — the staleness test for a result. */
export function parametersEqual(a: ScenarioParameters, b: ScenarioParameters): boolean {
  for (const group of PRODUCT_GROUPS) {
    if (a.prices[group] !== b.prices[group]) return false;
    if (a.prep[group] !== b.prep[group]) return false;
  }
  for (const day of DAY_TYPES) {
    if (a.hours[day].open !== b.hours[day].open) return false;
    if (a.hours[day].openAt !== b.hours[day].openAt) return false;
    if (a.hours[day].closeAt !== b.hours[day].closeAt) return false;
    for (const daypart of DAYPARTS) {
      for (const role of STAFF_ROLES) {
        if (a.roster[day][daypart][role] !== b.roster[day][daypart][role]) return false;
      }
    }
  }
  return true;
}

/** A stored result is stale as soon as the scenario it describes has moved on. */
export function isResultFresh(
  result: SimulationResult | undefined,
  params: ScenarioParameters,
): result is SimulationResult {
  return result !== undefined && parametersEqual(result.params, params);
}

/* ------------------------------------------------------------------ *
 * Running the engine
 * ------------------------------------------------------------------ */

export interface EngineRunOptions {
  runs: number;
  seed: number;
  computedAt: string;
}

/** One place where the operations meet the engine, so options can never drift. */
export function simulateScenario(
  state: AppState,
  scenario: ResolvedScenario,
  options: EngineRunOptions,
): SimulationResult {
  return runEngineSimulation(scenario.params, state.cafe, {
    runs: options.runs,
    seed: options.seed,
    scenarioId: scenario.id,
    ownerConstraints: state.ownerConstraints,
    computedAt: options.computedAt,
  });
}

/**
 * Guarantees `state.results[id]` describes the scenario's current parameters.
 * A caller may also require a particular run configuration; comparisons use
 * that stricter form so every side was produced from the same seeds. Ordinary
 * metric reads omit it and can keep an explicitly requested custom run.
 * Returns the same state object when nothing had to be recomputed, so callers
 * can compare by reference.
 */
export function withFreshResult(
  state: AppState,
  scenario: ResolvedScenario,
  ctx: OperationContext,
  requiredConfig?: RunConfig,
): { state: AppState; result: SimulationResult } {
  const existing = state.results[scenario.id];
  const hasRequiredConfig =
    requiredConfig === undefined ||
    (existing?.runs === requiredConfig.runs && existing.seed === requiredConfig.seed);
  if (isResultFresh(existing, scenario.params) && hasRequiredConfig) {
    return { state, result: existing };
  }

  const result = simulateScenario(state, scenario, {
    runs: requiredConfig?.runs ?? state.runConfig.runs,
    seed: requiredConfig?.seed ?? state.runConfig.seed,
    computedAt: ctx.now,
  });
  return {
    state: { ...state, results: { ...state.results, [scenario.id]: result } },
    result,
  };
}

/** Drops a result that no longer describes its scenario. */
export function invalidateResult(
  results: AppState["results"],
  scenarioId: string,
): AppState["results"] {
  if (!(scenarioId in results)) return results;
  const next = { ...results };
  delete next[scenarioId];
  return next;
}

/**
 * Moves a result from one key to another when the parameters are identical —
 * saving the draft under a new name should not throw away the run the owner is
 * already looking at.
 */
export function carryResultAcross(
  results: AppState["results"],
  fromId: string,
  toId: string,
  params: ScenarioParameters,
): AppState["results"] {
  const source = results[fromId];
  if (!isResultFresh(source, params)) return invalidateResult(results, toId);
  return { ...results, [toId]: { ...source, scenarioId: toId } };
}

/* ------------------------------------------------------------------ *
 * Activity log
 * ------------------------------------------------------------------ */

export function logActivity(
  state: AppState,
  ctx: OperationContext,
  operation: OperationName,
  summary: string,
  scenarioId?: string,
  details?: readonly string[],
): ActivityEntry[] {
  const lines = details === undefined ? [] : details.slice(0, ACTIVITY_DETAIL_LIMIT);
  const entry: ActivityEntry = {
    id: ctx.idGen(),
    at: ctx.now,
    source: ctx.source ?? "ui",
    operation,
    summary,
    ...(scenarioId === undefined ? {} : { scenarioId }),
    ...(lines.length === 0 ? {} : { details: lines }),
  };
  // Newest first: the log is read top-down and only the recent past matters.
  return [entry, ...state.activity].slice(0, ACTIVITY_LIMIT);
}

/* ------------------------------------------------------------------ *
 * Run bounds
 * ------------------------------------------------------------------ */

export interface ClampedRuns {
  runs: number;
  warning?: string;
}

/** 1–200, whole numbers, with a sentence explaining any adjustment. */
export function clampRuns(requested: number | undefined, fallback: number): ClampedRuns {
  if (requested === undefined) return { runs: fallback };
  if (!Number.isFinite(requested)) {
    return { runs: fallback, warning: `"${requested}" is not a number of runs; ${fallback} were run.` };
  }
  const rounded = Math.round(requested);
  const { min, max } = PARAMETER_BOUNDS.runs;
  if (rounded < min || rounded > max) {
    const clamped = Math.min(max, Math.max(min, rounded));
    return {
      runs: clamped,
      warning: `Requested ${requested} runs; the model allows ${min}–${max}, so ${clamped} were run.`,
    };
  }
  return { runs: rounded };
}

/** Seeds are integers. A rubbish seed falls back to the configured one. */
export function resolveSeed(requested: number | undefined, fallback: number): number {
  if (requested === undefined || !Number.isFinite(requested)) return fallback;
  return Math.trunc(requested);
}
