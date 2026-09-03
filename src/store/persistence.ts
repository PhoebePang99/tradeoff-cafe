/**
 * What survives a page reload, and how it is guarded on the way back in.
 *
 * Only the owner's *inputs* are persisted — the baseline, saved candidates, the
 * working draft, which of them are in the comparison, locks, non-negotiables and
 * run settings. Results are never stored: they are cheap to recompute, and a
 * stale metric restored from yesterday's localStorage would be
 * indistinguishable from a fresh one.
 *
 * Everything read back is treated as untrusted. A hand-edited or half-written
 * localStorage entry must degrade to the sample café rather than putting a NaN
 * into a simulation.
 */

import { clampToBounds } from "@/lib/model/constraints";
import { DAYPARTS, DAY_TYPES, PRODUCT_GROUPS, STAFF_ROLES } from "@/lib/model/types";
import type {
  OwnerConstraints,
  ParameterPath,
  Scenario,
  ScenarioParameters,
} from "@/lib/model/types";
import { BASELINE_ID, DRAFT_ID, MAX_COMPARE_SCENARIOS } from "@/lib/operations";
import type { AppState, DraftState, RunConfig } from "@/lib/operations";

/** Namespaced and versioned so a future shape change cannot silently half-load. */
export const STORAGE_KEY = "tradeoff-cafe:v1";

export const STORAGE_VERSION = 1;

/** The slice of `AppState` that is written to localStorage. */
export interface PersistedAppState {
  baseline: Scenario;
  scenarios: Scenario[];
  draft: DraftState;
  /** Which saved scenarios sit beside the baseline; sanitised against `scenarios`. */
  compareIds: string[];
  locks: ParameterPath[];
  ownerConstraints: OwnerConstraints;
  runConfig: RunConfig;
}

export function pickPersistedState(state: AppState): PersistedAppState {
  return {
    baseline: state.baseline,
    scenarios: state.scenarios,
    draft: state.draft,
    compareIds: state.compareIds,
    locks: state.locks,
    ownerConstraints: state.ownerConstraints,
    runConfig: state.runConfig,
  };
}

/* ------------------------------------------------------------------ *
 * Reading untrusted JSON
 * ------------------------------------------------------------------ */

/** JSON.parse that answers `null` instead of throwing. */
export function safeParse<T>(raw: string | null): T | null {
  if (raw === null) return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function isScenarioParameters(value: unknown): value is ScenarioParameters {
  if (!isRecord(value)) return false;
  const { prices, prep, hours, roster } = value;
  if (!isRecord(prices) || !isRecord(prep) || !isRecord(hours) || !isRecord(roster)) return false;

  for (const group of PRODUCT_GROUPS) {
    if (!isFiniteNumber(prices[group]) || !isFiniteNumber(prep[group])) return false;
  }
  for (const day of DAY_TYPES) {
    const trading = hours[day];
    if (!isRecord(trading)) return false;
    if (typeof trading.open !== "boolean") return false;
    if (!isFiniteNumber(trading.openAt) || !isFiniteNumber(trading.closeAt)) return false;

    const byDaypart = roster[day];
    if (!isRecord(byDaypart)) return false;
    for (const daypart of DAYPARTS) {
      const byRole = byDaypart[daypart];
      if (!isRecord(byRole)) return false;
      for (const role of STAFF_ROLES) {
        if (!isFiniteNumber(byRole[role])) return false;
      }
    }
  }
  return true;
}

function isScenario(value: unknown): value is Scenario {
  return (
    isRecord(value) &&
    typeof value.id === "string" &&
    value.id.length > 0 &&
    typeof value.name === "string" &&
    typeof value.createdAt === "string" &&
    typeof value.updatedAt === "string" &&
    typeof value.isBaseline === "boolean" &&
    isScenarioParameters(value.params)
  );
}

/** Bounds-clamped on the way in, so a hand-edited store cannot poison a run. */
function sanitiseScenario(scenario: Scenario): Scenario {
  return { ...scenario, params: clampToBounds(scenario.params) };
}

function sanitiseOwnerConstraints(value: unknown): OwnerConstraints | null {
  if (!isRecord(value)) return null;
  const constraints: OwnerConstraints = {};
  const numeric = [
    "maxAverageWaitMinutes",
    "minWeeklyOperatingProfit",
    "maxLabourPercentOfRevenue",
    "maxWastePercentOfCostOfSales",
    "maxStaffUtilisation",
    "maxCustomersLostPercent",
  ] as const;
  for (const key of numeric) {
    const candidate = value[key];
    if (isFiniteNumber(candidate)) constraints[key] = candidate;
  }
  const mustOpen = value.mustOpen;
  if (Array.isArray(mustOpen)) {
    const days = DAY_TYPES.filter((day) => mustOpen.includes(day));
    if (days.length > 0) constraints.mustOpen = days;
  }
  return constraints;
}

/**
 * Accepts what can be trusted and falls back to the current state field by
 * field, so one corrupt scenario cannot cost the owner their baseline.
 */
export function sanitisePersistedState(
  value: unknown,
  fallback: PersistedAppState,
): PersistedAppState {
  if (!isRecord(value)) return fallback;

  const baseline =
    isScenario(value.baseline) && value.baseline.id === BASELINE_ID
      ? sanitiseScenario({ ...value.baseline, isBaseline: true })
      : fallback.baseline;

  const scenarios = Array.isArray(value.scenarios)
    ? value.scenarios
        .filter(isScenario)
        .filter((scenario) => scenario.id !== BASELINE_ID)
        .map((scenario) => sanitiseScenario({ ...scenario, isBaseline: false }))
    : fallback.scenarios;

  const draftValue = value.draft;
  const draft: DraftState =
    isRecord(draftValue) && isScenarioParameters(draftValue.params)
      ? {
          params: clampToBounds(draftValue.params),
          sourceScenarioId:
            typeof draftValue.sourceScenarioId === "string" ? draftValue.sourceScenarioId : null,
          dirty: draftValue.dirty === true,
        }
      : fallback.draft;

  // A comparison is only ever a list of things that still exist: a scenario
  // deleted in the last session must not come back as an id nothing resolves.
  const addressable = new Set([BASELINE_ID, DRAFT_ID, ...scenarios.map((scenario) => scenario.id)]);
  const storedCompareIds: unknown[] = Array.isArray(value.compareIds)
    ? value.compareIds
    : fallback.compareIds;
  const compareIds = [
    ...new Set(
      storedCompareIds.filter((id): id is string => typeof id === "string" && addressable.has(id)),
    ),
  ].slice(0, MAX_COMPARE_SCENARIOS);

  const locks = Array.isArray(value.locks)
    ? value.locks.filter((lock): lock is string => typeof lock === "string")
    : fallback.locks;

  const ownerConstraints = sanitiseOwnerConstraints(value.ownerConstraints) ?? fallback.ownerConstraints;

  const runConfigValue = value.runConfig;
  const runConfig: RunConfig = isRecord(runConfigValue)
    ? {
        runs: isFiniteNumber(runConfigValue.runs)
          ? Math.min(200, Math.max(1, Math.round(runConfigValue.runs)))
          : fallback.runConfig.runs,
        seed: isFiniteNumber(runConfigValue.seed)
          ? Math.trunc(runConfigValue.seed)
          : fallback.runConfig.seed,
      }
    : fallback.runConfig;

  return { baseline, scenarios, draft, compareIds, locks, ownerConstraints, runConfig };
}

/* ------------------------------------------------------------------ *
 * The storage itself
 * ------------------------------------------------------------------ */

function hasLocalStorage(): boolean {
  // Private browsing and locked-down profiles throw on access rather than
  // returning undefined, so the read itself has to be guarded.
  try {
    return typeof window !== "undefined" && window.localStorage !== null;
  } catch {
    return false;
  }
}

/**
 * localStorage when it is there, a no-op when it is not (server rendering, or a
 * browser that refuses storage). Persistence is a convenience here — the app is
 * fully usable without it — so a failed write must never break a simulation.
 */
export function createPersistStorage() {
  return {
    getItem: (name: string): string | null => {
      if (!hasLocalStorage()) return null;
      try {
        return window.localStorage.getItem(name);
      } catch {
        return null;
      }
    },
    setItem: (name: string, value: string): void => {
      if (!hasLocalStorage()) return;
      try {
        window.localStorage.setItem(name, value);
      } catch {
        // Quota exceeded or storage disabled: the session continues in memory.
      }
    },
    removeItem: (name: string): void => {
      if (!hasLocalStorage()) return;
      try {
        window.localStorage.removeItem(name);
      } catch {
        // Nothing to do; the entry is unreachable either way.
      }
    },
  };
}

/** Forgets everything this app has stored. Used by "reset to the sample café". */
export function clearPersistedState(): void {
  createPersistStorage().removeItem(STORAGE_KEY);
}
