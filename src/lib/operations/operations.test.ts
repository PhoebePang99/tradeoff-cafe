/**
 * The five operations, exercised the way a WebMCP agent would exercise them:
 * every error path, every rejection reason, and the invariants the store leans
 * on (no mutation of the state passed in, deterministic output, results dropped
 * the moment they stop describing their scenario).
 */

import { describe, expect, it } from "vitest";

import { HEADLINE_METRIC_KEYS } from "../engine/aggregate";
import type { ScenarioParameters } from "../model/types";
import {
  compareScenarios,
  createInitialState,
  readMetrics,
  runSimulation,
  saveScenario,
  setParameters,
} from "./index";
import { MAX_SCENARIO_NAME_LENGTH } from "./types";
import type { AppState, OperationContext, OperationResult } from "./types";

const NOW = "2026-09-02T09:00:00.000Z";
const LATER = "2026-09-02T10:00:00.000Z";

function makeCtx(now = NOW, source: "ui" | "tool" = "ui"): OperationContext {
  let counter = 0;
  return {
    now,
    source,
    idGen: () => {
      counter += 1;
      return `id-${counter}`;
    },
  };
}

/** Every operation promises not to touch what it was given. */
function deepFreeze<T>(value: T): T {
  if (value === null || typeof value !== "object") return value;
  for (const child of Object.values(value as Record<string, unknown>)) deepFreeze(child);
  return Object.freeze(value);
}

function initial(): AppState {
  return createInitialState(NOW);
}

function frozenInitial(): AppState {
  return deepFreeze(createInitialState(NOW));
}

function expectOk<T>(result: OperationResult<T>): T {
  if (!result.ok) throw new Error(`expected ok, got ${result.error.code}: ${result.error.message}`);
  return result.data;
}

function expectError<T>(result: OperationResult<T>) {
  if (result.ok) throw new Error("expected an error, got ok");
  return result.error;
}

/** A scenario the owner would actually consider: one more Saturday barista. */
function withExtraSaturdayBarista(state: AppState): AppState {
  const next = setParameters(
    state,
    { patch: { roster: { saturday: { lunch: { barista: 2 } } } } },
    makeCtx(),
  );
  expectOk(next.result);
  return next.state;
}

/* ------------------------------------------------------------------ *
 * Initial state
 * ------------------------------------------------------------------ */

describe("createInitialState", () => {
  it("loads the sample café with a baseline, a clean draft and no results", () => {
    const state = initial();
    expect(state.cafe.id).toBeTruthy();
    expect(state.baseline.id).toBe("baseline");
    expect(state.baseline.isBaseline).toBe(true);
    expect(state.scenarios).toEqual([]);
    expect(state.draft.sourceScenarioId).toBe("baseline");
    expect(state.draft.dirty).toBe(false);
    expect(state.results).toEqual({});
    expect(state.runConfig).toEqual({ runs: 20, seed: 42 });
    expect(state.locks).toContain("hours.saturday");
    expect(state.status).toBe("idle");
  });

  it("gives the draft its own copy of the baseline parameters", () => {
    const state = initial();
    expect(state.draft.params).not.toBe(state.baseline.params);
    expect(state.draft.params).toEqual(state.baseline.params);
    expect(state.draft.params.roster.weekday).not.toBe(state.baseline.params.roster.weekday);
  });

  it("is deterministic for a given timestamp", () => {
    expect(createInitialState(NOW)).toEqual(createInitialState(NOW));
  });
});

/* ------------------------------------------------------------------ *
 * setParameters
 * ------------------------------------------------------------------ */

describe("setParameters — malformed patches", () => {
  it("rejects a patch that is not an object", () => {
    const state = frozenInitial();
    const patch = "prices.coffee=6" as unknown as ScenarioParameters;
    const { result } = setParameters(state, { patch }, makeCtx());
    expect(expectError(result).code).toBe("INVALID_INPUT");
  });

  it("rejects unknown keys and lists every one of them", () => {
    const state = frozenInitial();
    const patch = {
      prices: { coffee: 6, latte: 7 },
      staffing: { weekday: 2 },
    } as unknown as Parameters<typeof setParameters>[1]["patch"];
    const { state: next, result } = setParameters(state, { patch }, makeCtx());
    const error = expectError(result);
    expect(error.code).toBe("INVALID_INPUT");
    expect(error.details).toMatchObject({ unknownPaths: ["prices.latte", "staffing"] });
    // Nothing is applied when the patch itself is malformed.
    expect(next).toBe(state);
  });

  it("rejects values of the wrong type without applying the good ones", () => {
    const state = frozenInitial();
    const patch = {
      prices: { coffee: "6.00" },
      prep: { food: 1.1 },
    } as unknown as Parameters<typeof setParameters>[1]["patch"];
    const { state: next, result } = setParameters(state, { patch }, makeCtx());
    expect(expectError(result).code).toBe("INVALID_INPUT");
    expect(next.draft.params.prep.food).toBe(state.draft.params.prep.food);
  });

  it("rejects an empty patch", () => {
    const { result } = setParameters(frozenInitial(), { patch: {} }, makeCtx());
    expect(expectError(result).code).toBe("INVALID_INPUT");
  });

  it("reports NOT_FOUND for an unknown scenario", () => {
    const { result } = setParameters(
      frozenInitial(),
      { scenarioId: "nope", patch: { prices: { coffee: 6 } } },
      makeCtx(),
    );
    expect(expectError(result).code).toBe("NOT_FOUND");
  });
});

describe("setParameters — locks", () => {
  it("refuses a leaf under a locked prefix", () => {
    const state = frozenInitial(); // sample locks "hours.saturday"
    const { state: next, result } = setParameters(
      state,
      { patch: { hours: { saturday: { closeAt: 16 } } } },
      makeCtx(),
    );
    const data = expectOk(result);
    expect(data.applied).toEqual([]);
    expect(data.rejected).toHaveLength(1);
    expect(data.rejected[0]).toMatchObject({
      path: "hours.saturday.closeAt",
      code: "LOCKED_PARAMETER",
    });
    expect(data.rejected[0].reason).toContain("hours.saturday");
    expect(next).toBe(state); // nothing applied, nothing changed
  });

  it("honours a lock prefix over a deeper leaf", () => {
    const base = initial();
    const state = deepFreeze({ ...base, locks: ["roster.sunday"] });
    const { result } = setParameters(
      state,
      { patch: { roster: { sunday: { lunch: { barista: 3 } } } } },
      makeCtx(),
    );
    const data = expectOk(result);
    expect(data.rejected[0]).toMatchObject({
      path: "roster.sunday.lunch.barista",
      code: "LOCKED_PARAMETER",
    });
  });

  it("locks an ancestor when a descendant is locked", () => {
    const base = initial();
    const state = deepFreeze({ ...base, locks: ["roster.sunday.lunch.barista"] });
    const { result } = setParameters(
      state,
      { patch: { roster: { sunday: { lunch: { barista: 3, frontOfHouse: 2 } } } } },
      makeCtx(),
    );
    const data = expectOk(result);
    expect(data.applied).toEqual(["roster.sunday.lunch.frontOfHouse"]);
    expect(data.rejected.map((entry) => entry.path)).toEqual(["roster.sunday.lunch.barista"]);
  });

  it("applies the unlocked leaves of a mixed patch", () => {
    const state = frozenInitial();
    const { state: next, result } = setParameters(
      state,
      { patch: { hours: { saturday: { closeAt: 16 } }, prices: { coffee: 6 } } },
      makeCtx(),
    );
    const data = expectOk(result);
    expect(data.applied).toEqual(["prices.coffee"]);
    expect(data.rejected).toHaveLength(1);
    expect(next.draft.params.prices.coffee).toBe(6);
    expect(next.draft.params.hours.saturday.closeAt).toBe(state.draft.params.hours.saturday.closeAt);
    expect(result.ok && result.warnings?.[0]).toContain("rejected");
  });
});

describe("setParameters — bounds", () => {
  it("refuses a price above its ceiling", () => {
    const { result } = setParameters(frozenInitial(), { patch: { prices: { coffee: 99 } } }, makeCtx());
    const data = expectOk(result);
    expect(data.rejected[0]).toMatchObject({ path: "prices.coffee", code: "OUT_OF_BOUNDS", requested: 99 });
    expect(data.rejected[0].reason).toContain("$12.00");
  });

  it("refuses a price below its floor", () => {
    const { result } = setParameters(frozenInitial(), { patch: { prices: { coffee: 0 } } }, makeCtx());
    expect(expectOk(result).rejected[0].code).toBe("OUT_OF_BOUNDS");
  });

  it("refuses a value that falls between steps rather than snapping it", () => {
    const { result } = setParameters(
      frozenInitial(),
      { patch: { prices: { coffee: 5.63 } } },
      makeCtx(),
    );
    const data = expectOk(result);
    expect(data.rejected[0].code).toBe("OUT_OF_BOUNDS");
    expect(data.rejected[0].reason).toContain("steps");
    expect(data.params.prices.coffee).toBe(5.6);
  });

  it("prints the number that was asked for, not the one it would have snapped to", () => {
    const { result } = setParameters(
      frozenInitial(),
      { patch: { prices: { coffee: 5.801 } } },
      makeCtx(),
    );
    const reason = expectOk(result).rejected[0].reason;
    // The left-hand side is the raw request; only the nearest allowed value is
    // formatted, so the sentence cannot read "$5.80 is not $5.80".
    expect(reason).toContain("5.801 falls between steps");
    expect(reason).toContain("nearest allowed: $5.80");
  });

  it("stores a value that is a hair off its step exactly on the step", () => {
    const { state: next, result } = setParameters(
      frozenInitial(),
      // Inside the tolerance the schema allows, so it is accepted rather than
      // refused — and must not be stored as the drifted number.
      { patch: { prices: { coffee: 5.8000000001 }, prep: { food: 1.1000000001 } } },
      makeCtx(),
    );
    const data = expectOk(result);
    expect(data.rejected).toEqual([]);
    expect(data.applied).toEqual(["prices.coffee", "prep.food"]);
    expect(data.params.prices.coffee).toBe(5.8);
    expect(data.params.prep.food).toBe(1.1);
    expect(next.draft.params.prices.coffee).toBe(5.8);
    // And the ledger says the value that was stored.
    expect(next.activity[0].details).toContain("Coffee price → $5.80");
  });

  it("leaves a value already on its step exactly as it is", () => {
    const { result } = setParameters(
      frozenInitial(),
      { patch: { prices: { coffee: 5.8 }, roster: { weekday: { morning: { barista: 2 } } } } },
      makeCtx(),
    );
    const data = expectOk(result);
    expect(data.params.prices.coffee).toBe(5.8);
    expect(data.params.roster.weekday.morning.barista).toBe(2);
  });

  it("refuses a fractional headcount", () => {
    const { result } = setParameters(
      frozenInitial(),
      { patch: { roster: { weekday: { morning: { barista: 1.5 } } } } },
      makeCtx(),
    );
    expect(expectOk(result).rejected[0].reason).toContain("whole number");
  });

  it("refuses a non-finite number", () => {
    const { result } = setParameters(
      frozenInitial(),
      { patch: { prep: { food: Number.NaN } } },
      makeCtx(),
    );
    expect(expectOk(result).rejected[0].code).toBe("OUT_OF_BOUNDS");
  });

  it("accepts the extremes of a bound", () => {
    const { result } = setParameters(
      frozenInitial(),
      { patch: { prices: { coffee: 12 }, prep: { coffee: 0.5 } } },
      makeCtx(),
    );
    expect(expectOk(result).applied).toEqual(["prices.coffee", "prep.coffee"]);
  });
});

describe("setParameters — structural rules", () => {
  it("refuses a closing time that lands on or before the opening time", () => {
    const state = frozenInitial(); // sunday opens 7:30
    const { state: next, result } = setParameters(
      state,
      { patch: { hours: { sunday: { closeAt: 7 } } } },
      makeCtx(),
    );
    const data = expectOk(result);
    expect(data.applied).toEqual([]);
    expect(data.rejected[0]).toMatchObject({
      path: "hours.sunday.closeAt",
      code: "CONSTRAINT_VIOLATION",
    });
    expect(next).toBe(state);
  });

  it("accepts a pair of hours that is only legal together", () => {
    // openAt 16 alone would sit past the current 15:00 close; the pair is fine.
    // 17:00 is the latest close the daypart grid can model.
    const { state: next, result } = setParameters(
      frozenInitial(),
      { patch: { hours: { weekday: { openAt: 16, closeAt: 17 } } } },
      makeCtx(),
    );
    const data = expectOk(result);
    expect(data.applied).toEqual(["hours.weekday.openAt", "hours.weekday.closeAt"]);
    expect(next.draft.params.hours.weekday).toMatchObject({ openAt: 16, closeAt: 17 });
  });

  it("closing a day sidesteps the hours rules entirely", () => {
    const { result } = setParameters(
      frozenInitial(),
      { patch: { hours: { sunday: { open: false } } } },
      makeCtx(),
    );
    expect(expectOk(result).applied).toEqual(["hours.sunday.open"]);
  });
});

describe("setParameters — state effects", () => {
  it("marks the draft dirty, drops its result and logs the change", () => {
    const state = initial();
    const withResult = runSimulation(state, {}, makeCtx()).state;
    expect(withResult.results.draft).toBeDefined();

    const { state: next, result } = setParameters(
      deepFreeze(withResult),
      { patch: { prices: { coffee: 6 } } },
      makeCtx(LATER, "tool"),
    );
    expectOk(result);
    expect(next.draft.dirty).toBe(true);
    expect(next.results.draft).toBeUndefined();
    expect(next.activity[0]).toMatchObject({
      operation: "setParameters",
      source: "tool",
      scenarioId: "draft",
      at: LATER,
    });
  });

  it("edits a saved scenario and invalidates only that scenario's result", () => {
    let state = initial();
    state = runSimulation(state, { scenarioId: "baseline" }, makeCtx()).state;
    const saved = saveScenario(state, { name: "Candidate" }, makeCtx());
    state = runSimulation(saved.state, { scenarioId: "id-1" }, makeCtx()).state;
    expect(state.results["id-1"]).toBeDefined();

    const { state: next, result } = setParameters(
      deepFreeze(state),
      { scenarioId: "id-1", patch: { prices: { food: 15 } } },
      makeCtx(LATER),
    );
    expectOk(result);
    expect(next.scenarios[0].params.prices.food).toBe(15);
    expect(next.scenarios[0].updatedAt).toBe(LATER);
    expect(next.results["id-1"]).toBeUndefined();
    expect(next.results.baseline).toBeDefined();
    expect(next.draft.params.prices.food).toBe(state.draft.params.prices.food);
  });

  it("edits the baseline in place, keeping its reserved id", () => {
    const state = deepFreeze(runSimulation(initial(), { scenarioId: "baseline" }, makeCtx()).state);
    const { state: next, result } = setParameters(
      state,
      { scenarioId: "baseline", patch: { prices: { coffee: 6 } } },
      makeCtx(LATER),
    );
    expectOk(result);
    expect(next.baseline.id).toBe("baseline");
    expect(next.baseline.params.prices.coffee).toBe(6);
    expect(next.results.baseline).toBeUndefined();
  });

  it("never mutates the state it was given and is deterministic", () => {
    const state = frozenInitial();
    const input = { patch: { prices: { coffee: 6 }, prep: { food: 1.2 } } };
    const first = setParameters(state, input, makeCtx());
    const second = setParameters(state, input, makeCtx());
    expect(state.draft.params.prices.coffee).toBe(5.6);
    expect(first.result).toEqual(second.result);
    expect(first.state).toEqual(second.state);
  });
});

/* ------------------------------------------------------------------ *
 * runSimulation
 * ------------------------------------------------------------------ */

describe("runSimulation", () => {
  it("runs the draft by default and stores the result under its key", () => {
    const state = frozenInitial();
    const { state: next, result } = runSimulation(state, {}, makeCtx());
    const data = expectOk(result);
    expect(data.scenarioId).toBe("draft");
    expect(data.runs).toBe(20);
    expect(data.seed).toBe(42);
    expect(data.computedAt).toBe(NOW);
    expect(Number.isFinite(data.summary.operatingProfit)).toBe(true);
    expect(next.results.draft.params).toEqual(state.draft.params);
    expect(next.activity[0].operation).toBe("runSimulation");
  });

  it("runs a saved scenario and the baseline by id", () => {
    const saved = saveScenario(initial(), { name: "Candidate" }, makeCtx());
    const baseline = runSimulation(saved.state, { scenarioId: "baseline" }, makeCtx());
    const candidate = runSimulation(baseline.state, { scenarioId: "id-1" }, makeCtx());
    expect(expectOk(candidate.result).scenarioId).toBe("id-1");
    expect(candidate.state.results.baseline).toBeDefined();
    expect(candidate.state.results["id-1"]).toBeDefined();
  });

  it("clamps runs above 200 and below 1, with a warning either way", () => {
    const high = runSimulation(frozenInitial(), { runs: 500 }, makeCtx());
    expect(expectOk(high.result).runs).toBe(200);
    expect(high.result.ok && high.result.warnings?.[0]).toContain("200");

    const low = runSimulation(frozenInitial(), { runs: 0 }, makeCtx());
    expect(expectOk(low.result).runs).toBe(1);
  });

  it("honours an explicit seed and reproduces itself exactly", () => {
    const state = frozenInitial();
    const first = runSimulation(state, { runs: 5, seed: 7 }, makeCtx());
    const second = runSimulation(state, { runs: 5, seed: 7 }, makeCtx());
    expect(expectOk(first.result).seed).toBe(7);
    expect(first.result).toEqual(second.result);
  });

  it("returns the owner's constraint violations alongside the metrics", () => {
    const state = initial();
    // One barista, no front of house, on the busiest lunch of the week.
    const stretched = setParameters(
      state,
      {
        patch: {
          roster: {
            weekday: { lunch: { barista: 0, frontOfHouse: 0, kitchen: 0 } },
          },
        },
      },
      makeCtx(),
    ).state;
    const { result } = runSimulation(deepFreeze(stretched), {}, makeCtx());
    const data = expectOk(result);
    expect(data.violations.some((violation) => violation.severity === "hard")).toBe(true);
  });

  it("reports NOT_FOUND with the ids that would have worked", () => {
    const { result } = runSimulation(frozenInitial(), { scenarioId: "ghost" }, makeCtx());
    const error = expectError(result);
    expect(error.code).toBe("NOT_FOUND");
    expect(error.details).toMatchObject({ knownScenarioIds: ["draft", "baseline"] });
  });
});

/* ------------------------------------------------------------------ *
 * readMetrics
 * ------------------------------------------------------------------ */

describe("readMetrics", () => {
  it("simulates on demand when there is no result, and says so", () => {
    const state = frozenInitial();
    const { state: next, result } = readMetrics(state, { scenarioId: "baseline" }, makeCtx());
    const data = expectOk(result);
    expect(data.scenarioId).toBe("baseline");
    expect(data.detail).toBe("summary");
    expect(data.meanCells).toBeUndefined();
    expect(next.results.baseline).toBeDefined();
    expect(result.ok && result.warnings?.[0]).toContain("simulated");
  });

  it("never writes to the activity log", () => {
    const { state: next } = readMetrics(frozenInitial(), {}, makeCtx());
    expect(next.activity).toEqual([]);
  });

  it("reuses a fresh result rather than recomputing", () => {
    const withResult = deepFreeze(runSimulation(initial(), {}, makeCtx()).state);
    const { state: next, result } = readMetrics(withResult, {}, makeCtx(LATER));
    expect(next).toBe(withResult);
    expect(expectOk(result).computedAt).toBe(NOW);
  });

  it("recomputes when the parameters have moved on", () => {
    let state = runSimulation(initial(), {}, makeCtx()).state;
    const stale = state.results.draft;
    state = setParameters(state, { patch: { prices: { coffee: 6 } } }, makeCtx()).state;
    // Put the stale result back to prove freshness is judged on the parameters,
    // not merely on the key being present.
    state = deepFreeze({ ...state, results: { ...state.results, draft: stale } });

    const { state: next, result } = readMetrics(state, {}, makeCtx(LATER));
    expect(expectOk(result).computedAt).toBe(LATER);
    expect(next.results.draft.params.prices.coffee).toBe(6);
  });

  it("adds the cell grid at detail 'cells' and the whole result at 'full'", () => {
    const state = deepFreeze(runSimulation(initial(), {}, makeCtx()).state);
    const cells = expectOk(readMetrics(state, { detail: "cells" }, makeCtx()).result);
    expect(cells.meanCells).toHaveLength(9);
    expect(cells.result).toBeUndefined();

    const full = expectOk(readMetrics(state, { detail: "full" }, makeCtx()).result);
    expect(full.result?.perRun).toHaveLength(20);
    expect(full.result?.p90.operatingProfit).toBeDefined();
  });

  it("rejects an unknown detail level and an unknown scenario", () => {
    const state = frozenInitial();
    const detail = "everything" as unknown as "full";
    expect(expectError(readMetrics(state, { detail }, makeCtx()).result).code).toBe("INVALID_INPUT");
    expect(expectError(readMetrics(state, { scenarioId: "ghost" }, makeCtx()).result).code).toBe(
      "NOT_FOUND",
    );
  });
});

/* ------------------------------------------------------------------ *
 * saveScenario
 * ------------------------------------------------------------------ */

describe("saveScenario", () => {
  it("saves the draft under a new id and settles the draft", () => {
    const state = deepFreeze(
      setParameters(initial(), { patch: { prices: { coffee: 6 } } }, makeCtx()).state,
    );
    expect(state.draft.dirty).toBe(true);

    const { state: next, result } = saveScenario(state, { name: "  Dearer coffee  " }, makeCtx(LATER));
    const data = expectOk(result);
    expect(data.scenario.id).toBe("id-1");
    expect(data.scenario.name).toBe("Dearer coffee");
    expect(data.scenario.isBaseline).toBe(false);
    expect(data.scenario.createdAt).toBe(LATER);
    expect(next.scenarios).toHaveLength(1);
    expect(next.draft.sourceScenarioId).toBe("id-1");
    expect(next.draft.dirty).toBe(false);
    expect(next.activity[0].operation).toBe("saveScenario");
  });

  it("carries the draft's result across when the parameters are identical", () => {
    const state = deepFreeze(runSimulation(initial(), {}, makeCtx()).state);
    const { state: next } = saveScenario(state, { name: "As-is" }, makeCtx());
    expect(next.results["id-1"]).toBeDefined();
    expect(next.results["id-1"].scenarioId).toBe("id-1");
    expect(next.results["id-1"].summary).toEqual(state.results.draft.summary);
  });

  it("refuses an empty name and an over-long one", () => {
    const state = frozenInitial();
    expect(expectError(saveScenario(state, { name: "   " }, makeCtx()).result).code).toBe(
      "INVALID_INPUT",
    );
    expect(
      expectError(saveScenario(state, { name: "x".repeat(61) }, makeCtx()).result).code,
    ).toBe("INVALID_INPUT");
    expect(expectOk(saveScenario(state, { name: "x".repeat(60) }, makeCtx()).result).scenario.name)
      .toHaveLength(60);
  });

  it("copies from another scenario when asked", () => {
    const first = saveScenario(initial(), { name: "First" }, makeCtx());
    const second = saveScenario(first.state, { name: "Copy", fromScenarioId: "id-1" }, makeCtx());
    const data = expectOk(second.result);
    expect(data.scenario.params).toEqual(first.state.scenarios[0].params);
    expect(second.state.scenarios).toHaveLength(2);
    // Copying from a saved scenario leaves the draft where the first save put it.
    expect(second.state.draft.sourceScenarioId).toBe(first.state.draft.sourceScenarioId);
  });

  it("overwrites an existing scenario in place", () => {
    let state = saveScenario(initial(), { name: "First" }, makeCtx()).state;
    state = setParameters(state, { patch: { prices: { coffee: 6 } } }, makeCtx()).state;

    const { state: next, result } = saveScenario(
      deepFreeze(state),
      { name: "First, revised", overwriteId: "id-1" },
      makeCtx(LATER),
    );
    const data = expectOk(result);
    expect(data.replacedId).toBe("id-1");
    expect(next.scenarios).toHaveLength(1);
    expect(next.scenarios[0].id).toBe("id-1");
    expect(next.scenarios[0].name).toBe("First, revised");
    expect(next.scenarios[0].params.prices.coffee).toBe(6);
    expect(next.scenarios[0].createdAt).toBe(NOW);
    expect(next.scenarios[0].updatedAt).toBe(LATER);
  });

  it("reports NOT_FOUND for an unknown overwrite target or source", () => {
    const state = frozenInitial();
    expect(
      expectError(saveScenario(state, { name: "x", overwriteId: "ghost" }, makeCtx()).result).code,
    ).toBe("NOT_FOUND");
    expect(
      expectError(saveScenario(state, { name: "x", fromScenarioId: "ghost" }, makeCtx()).result).code,
    ).toBe("NOT_FOUND");
  });

  it("promotes the draft to baseline, keeping the reserved id", () => {
    let state = setParameters(initial(), { patch: { prices: { coffee: 6 } } }, makeCtx()).state;
    state = runSimulation(state, { scenarioId: "baseline" }, makeCtx()).state;

    const { state: next, result } = saveScenario(
      deepFreeze(state),
      { name: "New normal", setAsBaseline: true },
      makeCtx(LATER),
    );
    const data = expectOk(result);
    expect(data.scenario.id).toBe("baseline");
    expect(data.scenario.isBaseline).toBe(true);
    expect(data.replacedId).toBe("baseline");
    expect(next.baseline.name).toBe("New normal");
    expect(next.baseline.params.prices.coffee).toBe(6);
    // The week the café traded until now is kept, not thrown away.
    expect(next.scenarios.map((scenario) => scenario.name)).toEqual([
      "Current operation (previous)",
    ]);
    expect(next.scenarios[0].params.prices.coffee).toBe(state.baseline.params.prices.coffee);
    expect(next.scenarios[0].isBaseline).toBe(false);
    expect(data.keptPreviousBaselineId).toBe(next.scenarios[0].id);
    // The old baseline's result described different parameters, so it is gone.
    expect(next.results.baseline).toBeUndefined();
    // It followed the scenario it belongs to instead.
    expect(next.results[next.scenarios[0].id]).toBeDefined();
    expect(next.draft.dirty).toBe(false);
    expect(next.draft.sourceScenarioId).toBe("baseline");
  });

  it("keeps the baseline's result when the promotion changes nothing", () => {
    const state = deepFreeze(runSimulation(initial(), {}, makeCtx()).state);
    const { state: next } = saveScenario(
      state,
      { name: "Same as today", setAsBaseline: true },
      makeCtx(LATER),
    );
    expect(next.results.baseline).toBeDefined();
    expect(next.results.baseline.summary).toEqual(state.results.draft.summary);
    // Same week either side of the promotion: there is nothing to keep.
    expect(next.scenarios).toHaveLength(0);
  });

  it("promoting a saved candidate consumes it, so the library holds no twin", () => {
    let state = setParameters(initial(), { patch: { prices: { coffee: 6 } } }, makeCtx()).state;
    state = saveScenario(state, { name: "Sunday closed trial" }, makeCtx()).state;
    const candidateId = state.scenarios[0].id;
    state = runSimulation(state, { scenarioId: candidateId }, makeCtx()).state;
    state = { ...state, compareIds: [candidateId], selectedScenarioId: candidateId };

    const { state: next, result } = saveScenario(
      deepFreeze(state),
      { name: "Sunday closed trial", fromScenarioId: candidateId, setAsBaseline: true },
      makeCtx(LATER),
    );
    const data = expectOk(result);

    expect(data.promotedFromScenarioId).toBe(candidateId);
    expect(next.baseline.name).toBe("Sunday closed trial");
    expect(next.baseline.params.prices.coffee).toBe(6);
    // The candidate is the baseline now; the library holds only the café it
    // replaced, and nothing may still point at the promoted id.
    expect(next.scenarios.map((scenario) => scenario.name)).toEqual([
      "Current operation (previous)",
    ]);
    expect(next.compareIds).toEqual([]);
    expect(next.selectedScenarioId).toBeNull();
    expect(next.results[candidateId]).toBeUndefined();
    expect(next.results.baseline).toBeDefined();
    expect(next.draft.sourceScenarioId).toBe("baseline");
  });

  it("leaves the library alone when the baseline is written from the draft", () => {
    let state = saveScenario(initial(), { name: "Keeper" }, makeCtx()).state;
    state = setParameters(state, { patch: { prices: { coffee: 6.4 } } }, makeCtx()).state;
    const { state: next, result } = saveScenario(
      deepFreeze(state),
      { name: "New normal", setAsBaseline: true },
      makeCtx(LATER),
    );
    expect(expectOk(result).promotedFromScenarioId).toBeUndefined();
    // "Keeper" is untouched; the outgoing baseline joins it as a candidate.
    expect(next.scenarios.map((scenario) => scenario.name)).toEqual([
      "Keeper",
      "Current operation (previous)",
    ]);
  });

  it("keeps the outgoing baseline as a candidate, with its result and a unique name", () => {
    let state = runSimulation(initial(), { scenarioId: "baseline" }, makeCtx()).state;
    state = setParameters(state, { patch: { prices: { coffee: 6 } } }, makeCtx()).state;

    const first = saveScenario(
      deepFreeze(state),
      { name: "New normal", setAsBaseline: true },
      makeCtx(LATER),
    );
    const kept = first.state.scenarios[0];
    expect(kept.name).toBe("Current operation (previous)");
    expect(kept.id).not.toBe("baseline");
    expect(expectOk(first.result).keptPreviousBaselineId).toBe(kept.id);
    // The result the old baseline already had came across, so the card is not blank.
    expect(first.state.results[kept.id].scenarioId).toBe(kept.id);
    expect(first.state.results[kept.id].summary).toEqual(state.results.baseline.summary);
    // And the owner is told where it went.
    const warnings = first.result.ok ? (first.result.warnings ?? []) : [];
    expect(warnings[0]).toContain("Current operation (previous)");

    // A second promotion cannot collide with the first one's name.
    let again = setParameters(first.state, { patch: { prices: { coffee: 6.4 } } }, makeCtx()).state;
    again = saveScenario(again, { name: "Newer normal", setAsBaseline: true }, makeCtx(LATER)).state;
    expect(again.scenarios.map((scenario) => scenario.name)).toEqual([
      "Current operation (previous)",
      "New normal (previous)",
    ]);
  });

  it("keeps the previous baseline's name inside the name limit", () => {
    const longName = "x".repeat(MAX_SCENARIO_NAME_LENGTH);
    let state = saveScenario(initial(), { name: longName, setAsBaseline: true }, makeCtx()).state;
    state = setParameters(state, { patch: { prices: { coffee: 6 } } }, makeCtx()).state;
    state = saveScenario(state, { name: "New normal", setAsBaseline: true }, makeCtx()).state;

    const kept = state.scenarios[state.scenarios.length - 1];
    expect(kept.name.length).toBeLessThanOrEqual(MAX_SCENARIO_NAME_LENGTH);
    expect(kept.name.endsWith("(previous)")).toBe(true);
  });

  it("refuses to overwrite a candidate and set the baseline in one call", () => {
    const state = saveScenario(initial(), { name: "First" }, makeCtx()).state;
    const { result } = saveScenario(
      deepFreeze(state),
      { name: "Both", overwriteId: "id-1", setAsBaseline: true },
      makeCtx(),
    );
    expect(expectError(result).code).toBe("CONFLICT");
  });

  it("does not mutate the state it was given", () => {
    const state = frozenInitial();
    saveScenario(state, { name: "Untouched" }, makeCtx());
    expect(state.scenarios).toHaveLength(0);
  });
});

/* ------------------------------------------------------------------ *
 * compareScenarios
 * ------------------------------------------------------------------ */

describe("compareScenarios", () => {
  function twoCandidates(): AppState {
    // A plainly better candidate (one more Saturday barista) and a plainly
    // worse one (nobody on Sunday lunch). One ctx throughout, so the two saves
    // get distinct ids.
    const ctx = makeCtx();
    let state = withExtraSaturdayBarista(initial());
    state = saveScenario(state, { name: "Extra Saturday barista" }, ctx).state;
    state = setParameters(
      state,
      { patch: { roster: { sunday: { lunch: { barista: 0, frontOfHouse: 0, kitchen: 0 } } } } },
      ctx,
    ).state;
    return saveScenario(state, { name: "Sunday skeleton" }, ctx).state;
  }

  it("compares two scenarios against the baseline by default", () => {
    const state = deepFreeze(withExtraSaturdayBarista(initial()));
    const { state: next, result } = compareScenarios(
      state,
      { scenarioIds: ["baseline", "draft"] },
      makeCtx(),
    );
    const data = expectOk(result);
    expect(data.reference.scenarioId).toBe("baseline");
    expect(data.candidates).toHaveLength(2);
    expect(data.candidates[0].deltas).toHaveLength(HEADLINE_METRIC_KEYS.length);
    // Comparing the reference with itself must be flat.
    expect(data.candidates[0].deltas.every((delta) => delta.delta === 0)).toBe(true);
    expect(data.candidates[1].tradeoffs.length).toBeGreaterThan(0);
    expect(data.recommendation).toBeTruthy();
    // Read-only: results appear, nothing else moves.
    expect(next.activity).toEqual(state.activity);
    expect(next.results.baseline).toBeDefined();
    expect(next.results.draft).toBeDefined();
  });

  it("normalises cached results to the configured runs and seed before comparing", () => {
    // An explicit run may use settings that differ from the owner's configured
    // comparison settings. Identical scenarios must still compare as identical.
    const customRun = runSimulation(
      initial(),
      { scenarioId: "draft", runs: 3, seed: 7 },
      makeCtx(),
    ).state;

    const { state: next, result } = compareScenarios(
      deepFreeze(customRun),
      { scenarioIds: ["baseline", "draft"] },
      makeCtx(LATER),
    );
    const data = expectOk(result);

    expect(data.runs).toBe(customRun.runConfig.runs);
    expect(data.seed).toBe(customRun.runConfig.seed);
    expect(next.results.baseline).toMatchObject(customRun.runConfig);
    expect(next.results.draft).toMatchObject(customRun.runConfig);
    expect(data.candidates[1].summary).toEqual(data.reference.summary);
    expect(data.candidates[1].deltas.every((delta) => delta.delta === 0)).toBe(true);
  });

  it("measures against an explicit reference", () => {
    const state = deepFreeze(withExtraSaturdayBarista(initial()));
    const data = expectOk(
      compareScenarios(state, { scenarioIds: ["baseline", "draft"], against: "draft" }, makeCtx())
        .result,
    );
    expect(data.reference.scenarioId).toBe("draft");
    expect(data.candidates[1].deltas.every((delta) => delta.delta === 0)).toBe(true);
  });

  it("limits the metric set on request", () => {
    const state = deepFreeze(withExtraSaturdayBarista(initial()));
    const data = expectOk(
      compareScenarios(
        state,
        { scenarioIds: ["baseline", "draft"], metrics: ["operatingProfit", "avgWaitMinutes"] },
        makeCtx(),
      ).result,
    );
    expect(data.candidates[0].deltas.map((delta) => delta.metric)).toEqual([
      "operatingProfit",
      "avgWaitMinutes",
    ]);
  });

  it("recommends the highest-profit candidate that breaks none of the owner's limits", () => {
    const state = deepFreeze(twoCandidates());
    const ids = state.scenarios.map((scenario) => scenario.id);
    const data = expectOk(compareScenarios(state, { scenarioIds: ids }, makeCtx()).result);

    const eligible = data.candidates.filter((candidate) => candidate.satisfiesConstraints);
    expect(eligible.length).toBeGreaterThan(0);
    const best = eligible.reduce((winner, candidate) =>
      candidate.summary.operatingProfit > winner.summary.operatingProfit ? candidate : winner,
    );
    expect(data.recommendation).toContain(best.name);
    expect(data.recommendation).toContain("non-negotiables");
  });

  it("says plainly when nothing satisfies the owner", () => {
    let state = initial();
    state = deepFreeze({
      ...state,
      // A floor no scenario in this café can clear.
      ownerConstraints: { ...state.ownerConstraints, minWeeklyOperatingProfit: 1_000_000 },
    });
    const data = expectOk(
      compareScenarios(state, { scenarioIds: ["baseline", "draft"] }, makeCtx()).result,
    );
    expect(data.candidates.every((candidate) => !candidate.satisfiesConstraints)).toBe(true);
    expect(data.recommendation).toContain("None of the");
  });

  it("does not disqualify a candidate over an award warning alone", () => {
    // The sample baseline rosters a one-hour weekday afternoon shift, which is
    // below the casual minimum engagement — a rostering fix, not a preference.
    const state = deepFreeze(initial());
    const data = expectOk(
      compareScenarios(state, { scenarioIds: ["baseline", "draft"] }, makeCtx()).result,
    );
    const baseline = data.candidates[0];
    expect(baseline.violations.some((v) => v.code === "BELOW_MINIMUM_ENGAGEMENT")).toBe(true);
    expect(baseline.satisfiesConstraints).toBe(true);
    expect(data.recommendation).toContain("rostering fix");
  });

  it("refuses fewer than two, more than six, and repeated ids", () => {
    const state = frozenInitial();
    expect(expectError(compareScenarios(state, { scenarioIds: ["draft"] }, makeCtx()).result).code)
      .toBe("INVALID_INPUT");
    expect(
      expectError(
        compareScenarios(
          state,
          { scenarioIds: ["a", "b", "c", "d", "e", "f", "g"] },
          makeCtx(),
        ).result,
      ).code,
    ).toBe("INVALID_INPUT");
    expect(
      expectError(compareScenarios(state, { scenarioIds: ["draft", "draft"] }, makeCtx()).result)
        .code,
    ).toBe("INVALID_INPUT");
  });

  it("reports every unknown id at once", () => {
    const { result } = compareScenarios(
      frozenInitial(),
      { scenarioIds: ["draft", "ghost", "phantom"] },
      makeCtx(),
    );
    const error = expectError(result);
    expect(error.code).toBe("NOT_FOUND");
    expect(error.details).toMatchObject({ missing: ["ghost", "phantom"] });
  });

  it("refuses an unknown metric key", () => {
    const metrics = ["profitability"] as unknown as Parameters<typeof compareScenarios>[1]["metrics"];
    const { result } = compareScenarios(
      frozenInitial(),
      { scenarioIds: ["draft", "baseline"], metrics },
      makeCtx(),
    );
    expect(expectError(result).code).toBe("INVALID_INPUT");
  });

  it("is deterministic and leaves the input state untouched", () => {
    const state = frozenInitial();
    const first = compareScenarios(state, { scenarioIds: ["draft", "baseline"] }, makeCtx());
    const second = compareScenarios(state, { scenarioIds: ["draft", "baseline"] }, makeCtx());
    expect(first.result).toEqual(second.result);
    expect(state.results).toEqual({});
  });
});

/* ------------------------------------------------------------------ *
 * End-to-end: the journey an agent would take
 * ------------------------------------------------------------------ */

describe("an agent's session", () => {
  it("changes a lever, runs it, saves it and compares it", () => {
    const ctx = makeCtx(NOW, "tool");
    let state = initial();

    const changed = setParameters(
      state,
      { patch: { roster: { saturday: { lunch: { barista: 2 } } } } },
      ctx,
    );
    expect(expectOk(changed.result).applied).toEqual(["roster.saturday.lunch.barista"]);
    state = changed.state;

    const ran = runSimulation(state, { runs: 10, seed: 3 }, ctx);
    const draftSummary = expectOk(ran.result).summary;
    state = ran.state;

    const saved = saveScenario(state, { name: "Second Saturday barista" }, ctx);
    const scenarioId = expectOk(saved.result).scenario.id;
    state = saved.state;

    const read = readMetrics(state, { scenarioId, detail: "summary" }, ctx);
    expect(expectOk(read.result).summary).toEqual(draftSummary);
    state = read.state;

    const compared = compareScenarios(state, { scenarioIds: ["baseline", scenarioId] }, ctx);
    const data = expectOk(compared.result);
    expect(data.candidates.map((candidate) => candidate.scenarioId)).toEqual([
      "baseline",
      scenarioId,
    ]);
    expect(state.activity.filter((entry) => entry.source === "tool").length).toBeGreaterThan(0);
    // Saturday lunch is the café's known pinch point: a second barista there
    // turns walk-aways into served customers.
    const served = data.candidates[1].deltas.find((delta) => delta.metric === "customersServed");
    expect(served?.delta).toBeGreaterThan(0);
    expect(served?.direction).toBe("better");
  });

  it("keeps the activity log to the 50 most recent entries, newest first", () => {
    let state = initial();
    for (let index = 0; index < 60; index += 1) {
      const price = 5 + (index % 20) * 0.1;
      state = setParameters(
        state,
        { patch: { prices: { coffee: Number(price.toFixed(1)) } } },
        makeCtx(`2026-09-02T09:${String(index).padStart(2, "0")}:00.000Z`),
      ).state;
    }
    expect(state.activity).toHaveLength(50);
    expect(state.activity[0].at > state.activity[49].at).toBe(true);
  });
});
