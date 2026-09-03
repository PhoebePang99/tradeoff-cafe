/**
 * Independent verification of the operations contract (ARCHITECTURE §6).
 *
 * These are the calls a careless agent or a hand-written JSON tool payload will
 * actually make: string numbers, negative headcount, a 24.5-hour close, a lock
 * written with a trailing dot, a 61-character name, a comparison of one. Every
 * one of them must come back as a structured refusal rather than a thrown
 * error, a silent no-op, or a mutated state object.
 *
 * Every operation is called with a deep-frozen state, so any in-place write
 * anywhere down the tree — including inside the engine — fails the test in
 * strict mode instead of surviving as a subtle aliasing bug in the store.
 */

import { describe, expect, it } from "vitest";

import { PARAMETER_BOUNDS } from "../model/types";
import type { ScenarioParameters, SimulationResult } from "../model/types";
import {
  compareScenarios,
  createInitialState,
  isResultFresh,
  parametersEqual,
  readMetrics,
  runSimulation,
  saveScenario,
  setParameters,
} from "./index";
import type {
  AppState,
  OperationContext,
  OperationResult,
  SetParametersInput,
} from "./types";

const NOW = "2026-09-02T09:00:00.000Z";
const LATER = "2026-09-02T11:30:00.000Z";

function makeCtx(now = NOW, source: "ui" | "tool" = "tool"): OperationContext {
  let counter = 0;
  return {
    now,
    source,
    idGen: () => {
      counter += 1;
      return `vid-${counter}`;
    },
  };
}

/** Recursively freezes, so a write to any nested object throws in strict mode. */
function deepFreeze<T>(value: T): T {
  if (value === null || typeof value !== "object") return value;
  if (Object.isFrozen(value)) return value;
  Object.freeze(value);
  for (const child of Object.values(value as Record<string, unknown>)) deepFreeze(child);
  return value;
}

function frozen(state: AppState = createInitialState(NOW)): AppState {
  return deepFreeze(state);
}

function expectOk<T>(result: OperationResult<T>): T {
  if (!result.ok) throw new Error(`expected ok, got ${result.error.code}: ${result.error.message}`);
  return result.data;
}

function expectFail<T>(result: OperationResult<T>) {
  if (result.ok) throw new Error("expected a structured error, got ok");
  expect(typeof result.error.message).toBe("string");
  expect(result.error.message.length).toBeGreaterThan(0);
  return result.error;
}

/** A patch that TypeScript would never let a caller write, but JSON will. */
function rawPatch(value: unknown): SetParametersInput["patch"] {
  return value as SetParametersInput["patch"];
}

/* ================================================================== *
 * setParameters — malformed input
 * ================================================================== */

describe("setParameters — malformed patches are refused whole", () => {
  it("rejects nested unknown keys and applies nothing", () => {
    const state = frozen();
    const outcome = setParameters(
      state,
      { patch: rawPatch({ prices: { coffee: 6, latte: 7 }, roster: { monday: { morning: { barista: 2 } } } }) },
      makeCtx(),
    );

    const error = expectFail(outcome.result);
    expect(error.code).toBe("INVALID_INPUT");
    expect(outcome.state).toBe(state);
    expect(outcome.state.draft.params.prices.coffee).toBe(state.baseline.params.prices.coffee);
    const details = error.details as { unknownPaths: string[] };
    expect(details.unknownPaths).toContain("prices.latte");
    expect(details.unknownPaths).toContain("roster.monday");
  });

  it("rejects a __proto__ key as an unknown path rather than walking it", () => {
    const state = frozen();
    const patch = JSON.parse('{"__proto__":{"polluted":true},"prices":{"coffee":6}}') as unknown;
    const outcome = setParameters(state, { patch: rawPatch(patch) }, makeCtx());

    expect(expectFail(outcome.result).code).toBe("INVALID_INPUT");
    expect(outcome.state).toBe(state);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  });

  it("rejects string numbers instead of coercing them", () => {
    const state = frozen();
    const outcome = setParameters(
      state,
      { patch: rawPatch({ prices: { coffee: "6.00" }, prep: { food: "1.2" } }) },
      makeCtx(),
    );

    const error = expectFail(outcome.result);
    expect(error.code).toBe("INVALID_INPUT");
    expect(outcome.state).toBe(state);
    const details = error.details as { wrongTypes: { path: string; expected: string; received: string }[] };
    expect(details.wrongTypes.map((entry) => entry.path).sort()).toEqual(["prep.food", "prices.coffee"]);
    expect(details.wrongTypes.every((entry) => entry.expected === "number")).toBe(true);
  });

  it("rejects a non-boolean trading flag and a non-object patch", () => {
    const state = frozen();
    expect(
      expectFail(
        setParameters(state, { patch: rawPatch({ hours: { weekday: { open: "yes" } } }) }, makeCtx()).result,
      ).code,
    ).toBe("INVALID_INPUT");

    for (const bad of [null, [], "prices.coffee=6", 7]) {
      const outcome = setParameters(state, { patch: rawPatch(bad) }, makeCtx());
      expect(expectFail(outcome.result).code).toBe("INVALID_INPUT");
      expect(outcome.state).toBe(state);
    }
  });

  it("rejects an empty patch with a list of the paths it could have used", () => {
    const state = frozen();
    const error = expectFail(setParameters(state, { patch: {} }, makeCtx()).result);
    expect(error.code).toBe("INVALID_INPUT");
    expect((error.details as { validPaths: string[] }).validPaths.length).toBeGreaterThan(30);
  });

  it("reports NOT_FOUND with the ids that would have worked", () => {
    const state = frozen();
    const error = expectFail(
      setParameters(state, { scenarioId: "nope", patch: { prices: { coffee: 6 } } }, makeCtx()).result,
    );
    expect(error.code).toBe("NOT_FOUND");
    expect((error.details as { knownScenarioIds: string[] }).knownScenarioIds).toEqual(["draft", "baseline"]);
  });
});

/* ================================================================== *
 * setParameters — per-leaf refusals
 * ================================================================== */

describe("setParameters — out-of-bounds leaves are refused one by one", () => {
  it("refuses negative headcount, keeps the legal leaf of the same patch", () => {
    const state = frozen();
    const outcome = setParameters(
      state,
      {
        patch: {
          roster: { weekday: { morning: { barista: -1, frontOfHouse: 2 } } },
        },
      },
      makeCtx(),
    );

    const data = expectOk(outcome.result);
    expect(data.applied).toEqual(["roster.weekday.morning.frontOfHouse"]);
    const rejected = data.rejected.find((entry) => entry.path === "roster.weekday.morning.barista");
    expect(rejected?.code).toBe("OUT_OF_BOUNDS");
    expect(rejected?.requested).toBe(-1);
    expect(rejected?.current).toBe(state.draft.params.roster.weekday.morning.barista);
    expect(data.params.roster.weekday.morning.barista).toBe(
      state.draft.params.roster.weekday.morning.barista,
    );
    // The warning tells the caller to look at `rejected`.
    expect(outcome.result.ok && outcome.result.warnings?.[0]).toMatch(/rejected/);
  });

  it("refuses a 24.5-hour close and a fractional barista", () => {
    const state = frozen();
    const data = expectOk(
      setParameters(
        state,
        {
          patch: {
            hours: { weekday: { closeAt: 24.5 } },
            roster: { sunday: { lunch: { barista: 1.5 } } },
          },
        },
        makeCtx(),
      ).result,
    );

    expect(data.applied).toEqual([]);
    const byPath = new Map(data.rejected.map((entry) => [entry.path, entry]));
    expect(byPath.get("hours.weekday.closeAt")?.code).toBe("OUT_OF_BOUNDS");
    expect(byPath.get("hours.weekday.closeAt")?.requested).toBe(24.5);
    expect(byPath.get("hours.weekday.closeAt")?.reason).toMatch(/must be between .* and 5:00 pm/);
    expect(byPath.get("roster.sunday.lunch.barista")?.code).toBe("OUT_OF_BOUNDS");
    expect(byPath.get("roster.sunday.lunch.barista")?.reason).toMatch(/whole number/);
  });

  it("refuses NaN and Infinity as values", () => {
    const state = frozen();
    const data = expectOk(
      setParameters(state, { patch: { prices: { coffee: Number.NaN, food: Number.POSITIVE_INFINITY } } }, makeCtx())
        .result,
    );
    expect(data.applied).toEqual([]);
    expect(data.rejected.map((entry) => entry.code)).toEqual(["OUT_OF_BOUNDS", "OUT_OF_BOUNDS"]);
    expect(Number.isFinite(data.params.prices.coffee)).toBe(true);
    expect(Number.isFinite(data.params.prices.food)).toBe(true);
  });

  it("refuses a value that falls between the steps and names the nearest legal one", () => {
    const state = frozen();
    const data = expectOk(setParameters(state, { patch: { prices: { coffee: 5.63 } } }, makeCtx()).result);
    expect(data.applied).toEqual([]);
    expect(data.rejected[0].code).toBe("OUT_OF_BOUNDS");
    expect(data.rejected[0].reason).toMatch(/\$5\.60/);
  });

  it("refuses a close before open as CONSTRAINT_VIOLATION, but accepts the pair together", () => {
    const state = frozen();
    // Sunday opens at 7:30; 7:00 is inside `closeAt`'s bounds but before the door
    // opens, so this is a structural refusal rather than an out-of-bounds one.
    const alone = expectOk(setParameters(state, { patch: { hours: { sunday: { closeAt: 7 } } } }, makeCtx()).result);
    expect(alone.applied).toEqual([]);
    expect(alone.rejected[0].code).toBe("CONSTRAINT_VIOLATION");

    const pair = expectOk(
      setParameters(state, { patch: { hours: { sunday: { openAt: 9, closeAt: 13 } } } }, makeCtx()).result,
    );
    expect(pair.applied.sort()).toEqual(["hours.sunday.closeAt", "hours.sunday.openAt"]);
  });
});

/* ================================================================== *
 * Locks
 * ================================================================== */

describe("setParameters — locks", () => {
  it("refuses every leaf under a locked prefix and names the lock", () => {
    const state = frozen();
    const data = expectOk(
      setParameters(
        state,
        { patch: { hours: { saturday: { openAt: 7, closeAt: 15 }, sunday: { closeAt: 15 } } } },
        makeCtx(),
      ).result,
    );

    expect(data.applied).toEqual(["hours.sunday.closeAt"]);
    expect(data.rejected.map((entry) => entry.path).sort()).toEqual([
      "hours.saturday.closeAt",
      "hours.saturday.openAt",
    ]);
    for (const entry of data.rejected) {
      expect(entry.code).toBe("LOCKED_PARAMETER");
      expect(entry.reason).toContain("hours.saturday");
    }
  });

  it("locks an ancestor when only a descendant leaf is locked", () => {
    const state = frozen({ ...createInitialState(NOW), locks: ["roster.sunday.morning.barista"] });
    const data = expectOk(
      setParameters(state, { patch: { roster: { sunday: { morning: { barista: 3 } } } } }, makeCtx()).result,
    );
    expect(data.rejected[0]?.code).toBe("LOCKED_PARAMETER");
  });

  it("a lock written with a trailing dot locks nothing (segment-aware prefixes)", () => {
    // "prices." is not a path; it must not be treated as a prefix of
    // "prices.coffee", and it must not accidentally lock everything either.
    const state = frozen({ ...createInitialState(NOW), locks: ["prices.", "prices.cof"] });
    const data = expectOk(setParameters(state, { patch: { prices: { coffee: 6 } } }, makeCtx()).result);
    expect(data.applied).toEqual(["prices.coffee"]);
    expect(data.rejected).toEqual([]);
    expect(data.params.prices.coffee).toBe(6);
  });
});

/* ================================================================== *
 * Result invalidation
 * ================================================================== */

describe("results go stale the moment their parameters move", () => {
  it("setParameters drops the stored result for the scenario it changed", () => {
    let state = createInitialState(NOW);
    state = runSimulation(state, { scenarioId: "draft", runs: 3 }, makeCtx()).state;
    expect(state.results.draft).toBeDefined();

    state = setParameters(deepFreeze(state), { patch: { prices: { coffee: 6 } } }, makeCtx()).state;
    expect(state.results.draft).toBeUndefined();
  });

  it("readMetrics recomputes a result whose parameters have changed underneath it", () => {
    let state = createInitialState(NOW);
    const first = readMetrics(deepFreeze(state), { scenarioId: "baseline" }, makeCtx());
    state = first.state;
    const staleResult = state.results.baseline;
    const staleProfit = expectOk(first.result).summary.operatingProfit;

    // Change the baseline, then force the stale result back in: this is the
    // freshness check itself, not the invalidation that normally precedes it.
    state = setParameters(deepFreeze(state), { scenarioId: "baseline", patch: { prices: { coffee: 9 } } }, makeCtx())
      .state;
    const withStale: AppState = deepFreeze({
      ...state,
      results: { ...state.results, baseline: staleResult },
    });
    expect(isResultFresh(withStale.results.baseline, withStale.baseline.params)).toBe(false);

    const second = readMetrics(withStale, { scenarioId: "baseline" }, makeCtx(LATER));
    const data = expectOk(second.result);
    expect(second.state).not.toBe(withStale);
    expect(second.state.results.baseline.params.prices.coffee).toBe(9);
    expect(data.summary.operatingProfit).not.toBe(staleProfit);
    expect(second.result.ok && second.result.warnings?.some((w) => w.includes("simulated"))).toBe(true);
  });

  it("readMetrics writes no activity entry and returns the cached result unchanged", () => {
    const state = createInitialState(NOW);
    const first = readMetrics(deepFreeze(state), { scenarioId: "baseline", detail: "cells" }, makeCtx());
    expect(first.state.activity).toEqual([]);

    const second = readMetrics(deepFreeze(first.state), { scenarioId: "baseline" }, makeCtx(LATER));
    expect(second.state).toBe(first.state); // cached: same reference, nothing recomputed
    expect(expectOk(second.result).computedAt).toBe(NOW);
  });

  it("parametersEqual notices a change in every branch of the tree", () => {
    const base = createInitialState(NOW).baseline.params;
    const mutate = (fn: (p: ScenarioParameters) => ScenarioParameters): boolean =>
      parametersEqual(base, fn(structuredClone(base)));

    expect(mutate((p) => p)).toBe(true);
    expect(mutate((p) => ({ ...p, prices: { ...p.prices, coffee: p.prices.coffee + 0.1 } }))).toBe(false);
    expect(mutate((p) => ({ ...p, prep: { ...p.prep, food: p.prep.food + 0.05 } }))).toBe(false);
    expect(
      mutate((p) => {
        p.hours.sunday.open = !p.hours.sunday.open;
        return p;
      }),
    ).toBe(false);
    expect(
      mutate((p) => {
        p.roster.saturday.lunch.kitchen += 1;
        return p;
      }),
    ).toBe(false);
  });
});

/* ================================================================== *
 * runSimulation bounds
 * ================================================================== */

describe("runSimulation — run counts and seeds", () => {
  it("clamps 0, 201 and 2.6 runs with a warning that says what happened", () => {
    const state = frozen();
    for (const [requested, expected] of [
      [0, PARAMETER_BOUNDS.runs.min],
      [201, PARAMETER_BOUNDS.runs.max],
      [-5, PARAMETER_BOUNDS.runs.min],
    ] as const) {
      const outcome = runSimulation(state, { runs: requested }, makeCtx());
      const data = expectOk(outcome.result);
      expect(data.runs).toBe(expected);
      expect(outcome.result.ok && outcome.result.warnings?.some((w) => w.includes(String(requested)))).toBe(true);
    }

    const rounded = expectOk(runSimulation(state, { runs: 2.6 }, makeCtx()).result);
    expect(rounded.runs).toBe(3);
  });

  it("falls back to the configured runs and seed when handed rubbish", () => {
    const state = frozen();
    const data = expectOk(
      runSimulation(state, { runs: Number.NaN, seed: Number.POSITIVE_INFINITY }, makeCtx()).result,
    );
    expect(data.runs).toBe(state.runConfig.runs);
    expect(data.seed).toBe(state.runConfig.seed);
    expect(Number.isFinite(data.summary.operatingProfit)).toBe(true);
  });

  it("is deterministic: the same state, input and context give the same numbers", () => {
    const state = frozen();
    const a = expectOk(runSimulation(state, { runs: 4, seed: 7 }, makeCtx()).result);
    const b = expectOk(runSimulation(state, { runs: 4, seed: 7 }, makeCtx()).result);
    expect(a.summary).toEqual(b.summary);
    expect(a.violations).toEqual(b.violations);
  });

  it("produces no invalid numbers anywhere in the summary", () => {
    const data = expectOk(runSimulation(frozen(), { runs: 5 }, makeCtx()).result);
    for (const [key, value] of Object.entries(data.summary)) {
      expect(Number.isFinite(value), `${key} = ${value}`).toBe(true);
    }
    expect(data.summary.customersServed).toBeGreaterThanOrEqual(0);
    expect(data.summary.customersLost).toBeGreaterThanOrEqual(0);
  });
});

/* ================================================================== *
 * readMetrics detail
 * ================================================================== */

describe("readMetrics — detail levels", () => {
  it("refuses an unknown detail and lists the allowed ones", () => {
    const state = frozen();
    const outcome = readMetrics(
      state,
      { scenarioId: "baseline", detail: "everything" as "summary" },
      makeCtx(),
    );
    const error = expectFail(outcome.result);
    expect(error.code).toBe("INVALID_INPUT");
    expect(outcome.state).toBe(state);
    expect((error.details as { allowed: string[] }).allowed).toEqual(["summary", "cells", "full"]);
  });

  it("returns cells only at cells/full and the whole result only at full", () => {
    const state = frozen();
    const summary = expectOk(readMetrics(state, { detail: "summary" }, makeCtx()).result);
    expect(summary.meanCells).toBeUndefined();
    expect(summary.result).toBeUndefined();

    const cells = expectOk(readMetrics(state, { detail: "cells" }, makeCtx()).result);
    expect(cells.meanCells?.length).toBe(9); // 3 day types × 3 dayparts
    expect(cells.result).toBeUndefined();

    const full = expectOk(readMetrics(state, { detail: "full" }, makeCtx()).result);
    expect(full.result?.perRun.length).toBe(state.runConfig.runs);
  });

  it("reports NOT_FOUND for an unknown scenario without touching state", () => {
    const state = frozen();
    const outcome = readMetrics(state, { scenarioId: "sc_missing" }, makeCtx());
    expect(expectFail(outcome.result).code).toBe("NOT_FOUND");
    expect(outcome.state).toBe(state);
  });
});

/* ================================================================== *
 * saveScenario
 * ================================================================== */

describe("saveScenario — names, overwrite and baseline promotion", () => {
  it("refuses an empty, whitespace-only, non-string or 61-character name", () => {
    const state = frozen();
    for (const name of ["", "   ", "\n\t "]) {
      const outcome = saveScenario(state, { name }, makeCtx());
      expect(expectFail(outcome.result).code).toBe("INVALID_INPUT");
      expect(outcome.state).toBe(state);
    }

    const tooLong = "x".repeat(61);
    const long = saveScenario(state, { name: tooLong }, makeCtx());
    expect(expectFail(long.result).code).toBe("INVALID_INPUT");
    expect(long.state).toBe(state);

    // 60 is the boundary and must be accepted.
    const atLimit = saveScenario(state, { name: "y".repeat(60) }, makeCtx());
    expect(expectOk(atLimit.result).scenario.name.length).toBe(60);

    const notAString = saveScenario(state, { name: 42 as unknown as string }, makeCtx());
    expect(expectFail(notAString.result).code).toBe("INVALID_INPUT");
  });

  it("trims the stored name and never adds the baseline to the library", () => {
    const state = frozen();
    const outcome = saveScenario(state, { name: "  Longer Sunday  ", notes: "  trial  " }, makeCtx());
    const data = expectOk(outcome.result);
    expect(data.scenario.name).toBe("Longer Sunday");
    expect(data.scenario.notes).toBe("trial");
    expect(data.scenario.isBaseline).toBe(false);
    expect(outcome.state.scenarios.some((s) => s.id === "baseline")).toBe(false);
    expect(outcome.state.draft.dirty).toBe(false);
    expect(outcome.state.draft.sourceScenarioId).toBe(data.scenario.id);
  });

  it("reports NOT_FOUND for an unknown overwriteId and CONFLICT for contradictory flags", () => {
    const state = frozen();
    expect(
      expectFail(saveScenario(state, { name: "A", overwriteId: "sc_nope" }, makeCtx()).result).code,
    ).toBe("NOT_FOUND");
    expect(
      expectFail(
        saveScenario(state, { name: "A", overwriteId: "sc_other", setAsBaseline: true }, makeCtx()).result,
      ).code,
    ).toBe("CONFLICT");
    expect(expectFail(saveScenario(state, { name: "A", fromScenarioId: "ghost" }, makeCtx()).result).code).toBe(
      "NOT_FOUND",
    );
  });

  it("overwrites in place, keeping the id and createdAt", () => {
    let state = createInitialState(NOW);
    const created = expectOk(saveScenario(deepFreeze(state), { name: "First" }, makeCtx()).result).scenario;
    state = saveScenario(state, { name: "First" }, makeCtx()).state;

    state = setParameters(deepFreeze(state), { patch: { prices: { coffee: 6 } } }, makeCtx()).state;
    const outcome = saveScenario(deepFreeze(state), { name: "First, dearer", overwriteId: created.id }, makeCtx(LATER));
    const data = expectOk(outcome.result);

    expect(data.replacedId).toBe(created.id);
    expect(data.scenario.id).toBe(created.id);
    expect(data.scenario.createdAt).toBe(created.createdAt);
    expect(data.scenario.updatedAt).toBe(LATER);
    expect(outcome.state.scenarios).toHaveLength(1);
    expect(outcome.state.scenarios[0].params.prices.coffee).toBe(6);
  });

  it("setAsBaseline replaces the baseline in place and re-bases every comparison", () => {
    let state = createInitialState(NOW);
    const originalProfit = expectOk(readMetrics(deepFreeze(state), { scenarioId: "baseline" }, makeCtx()).result)
      .summary.operatingProfit;
    state = readMetrics(state, { scenarioId: "baseline" }, makeCtx()).state;

    // A genuinely different café, then promote it.
    state = setParameters(
      deepFreeze(state),
      { patch: { prices: { coffee: 6.5, food: 17 }, roster: { saturday: { lunch: { barista: 2 } } } } },
      makeCtx(),
    ).state;
    const draftProfit = expectOk(readMetrics(deepFreeze(state), { scenarioId: "draft" }, makeCtx()).result).summary
      .operatingProfit;
    state = readMetrics(state, { scenarioId: "draft" }, makeCtx()).state;
    expect(draftProfit).not.toBe(originalProfit);

    const promoted = saveScenario(
      deepFreeze(state),
      // Promotion is the owner's move; a "tool" context is refused outright.
      { name: "New normal", fromScenarioId: "draft", setAsBaseline: true },
      makeCtx(LATER, "ui"),
    );
    const data = expectOk(promoted.result);
    state = promoted.state;

    expect(data.scenario.id).toBe("baseline");
    expect(data.scenario.isBaseline).toBe(true);
    expect(data.replacedId).toBe("baseline");
    // The café it used to be is kept as a candidate rather than discarded.
    expect(state.scenarios).toHaveLength(1);
    expect(state.scenarios[0].name).toBe("Current operation (previous)");
    expect(state.scenarios[0].id).toBe(data.keptPreviousBaselineId);
    expect(promoted.result.ok && promoted.result.warnings?.length).toBeGreaterThan(0);

    // The stored baseline result must describe the new parameters, not the old.
    const stored: SimulationResult = state.results.baseline;
    expect(isResultFresh(stored, state.baseline.params)).toBe(true);
    expect(stored.scenarioId).toBe("baseline");

    // …and a comparison must measure against the promoted numbers.
    const compared = expectOk(
      compareScenarios(deepFreeze(state), { scenarioIds: ["draft", "baseline"] }, makeCtx(LATER)).result,
    );
    expect(compared.reference.scenarioId).toBe("baseline");
    expect(compared.reference.summary.operatingProfit).toBeCloseTo(draftProfit, 6);
    expect(compared.reference.summary.operatingProfit).not.toBe(originalProfit);
    const draftCandidate = compared.candidates.find((c) => c.scenarioId === "draft");
    expect(draftCandidate?.deltas.every((delta) => Math.abs(delta.delta) < 1e-9)).toBe(true);
  });

  it("refuses every route to the baseline from a tool context", () => {
    const state = frozen();
    const asked = ["overwriteId", "setAsBaseline", "both"] as const;
    for (const route of asked) {
      const input =
        route === "overwriteId"
          ? { name: "Agent baseline", overwriteId: "baseline" }
          : route === "setAsBaseline"
            ? { name: "Agent baseline", setAsBaseline: true }
            : { name: "Agent baseline", overwriteId: "baseline", setAsBaseline: true };
      const outcome = saveScenario(state, input, makeCtx(NOW, "tool"));
      expect(expectFail(outcome.result).code, route).toBe("CONFLICT");
      expect(outcome.state, route).toBe(state);
      expect(outcome.state.baseline.name, route).toBe("Current operation");
    }
    // The owner's own path is untouched.
    expect(
      expectOk(saveScenario(state, { name: "Owner normal", setAsBaseline: true }, makeCtx(NOW, "ui")).result)
        .scenario.id,
    ).toBe("baseline");
  });

  it("promotes a scenario whose result was never run without carrying a stale one across", () => {
    let state = createInitialState(NOW);
    state = readMetrics(state, { scenarioId: "baseline" }, makeCtx()).state;
    const before = state.results.baseline;

    state = setParameters(deepFreeze(state), { patch: { prep: { food: 1.6 } } }, makeCtx()).state; // draft only, unrun
    state = saveScenario(deepFreeze(state), { name: "Prep up", setAsBaseline: true }, makeCtx(LATER, "ui")).state;

    expect(state.results.baseline).not.toBe(before);
    expect(state.results.baseline).toBeUndefined();
  });
});

/* ================================================================== *
 * compareScenarios
 * ================================================================== */

describe("compareScenarios — arity, identity and recommendation", () => {
  /** One context across the whole build, so the two saves get distinct ids. */
  function withTwoSaved(): AppState {
    const ctx = makeCtx();
    let state = createInitialState(NOW);
    state = setParameters(state, { patch: { roster: { saturday: { lunch: { barista: 2 } } } } }, ctx).state;
    state = saveScenario(state, { name: "Extra Saturday barista" }, ctx).state;
    state = setParameters(state, { patch: { prices: { coffee: 6 } } }, ctx).state;
    state = saveScenario(state, { name: "Dearer coffee" }, ctx).state;
    expect(new Set(state.scenarios.map((scenario) => scenario.id)).size).toBe(2);
    return state;
  }

  it("refuses 1 id and 7 ids", () => {
    const state = frozen();
    const one = compareScenarios(state, { scenarioIds: ["draft"] }, makeCtx());
    expect(expectFail(one.result).code).toBe("INVALID_INPUT");
    expect(one.state).toBe(state);

    const seven = compareScenarios(
      state,
      { scenarioIds: ["a", "b", "c", "d", "e", "f", "g"] },
      makeCtx(),
    );
    const error = expectFail(seven.result);
    expect(error.code).toBe("INVALID_INPUT");
    expect(error.message).toMatch(/7 were given/);
    expect(seven.state).toBe(state);

    // Zero and a non-array are the same class of refusal.
    expect(expectFail(compareScenarios(state, { scenarioIds: [] }, makeCtx()).result).code).toBe("INVALID_INPUT");
    expect(
      expectFail(
        compareScenarios(state, { scenarioIds: "draft,baseline" as unknown as string[] }, makeCtx()).result,
      ).code,
    ).toBe("INVALID_INPUT");
    expect(
      expectFail(
        compareScenarios(state, { scenarioIds: ["draft", 3 as unknown as string] }, makeCtx()).result,
      ).code,
    ).toBe("INVALID_INPUT");
  });

  it("refuses duplicates and unknown metric keys", () => {
    const state = frozen();
    expect(
      expectFail(compareScenarios(state, { scenarioIds: ["draft", "draft"] }, makeCtx()).result).code,
    ).toBe("INVALID_INPUT");
    expect(
      expectFail(
        compareScenarios(
          state,
          { scenarioIds: ["draft", "baseline"], metrics: ["vibes" as "operatingProfit"] },
          makeCtx(),
        ).result,
      ).code,
    ).toBe("INVALID_INPUT");
  });

  it("reports NOT_FOUND naming every missing id, including a missing reference", () => {
    const state = frozen(withTwoSaved());
    const missingCandidate = compareScenarios(state, { scenarioIds: ["draft", "sc_gone"] }, makeCtx());
    let error = expectFail(missingCandidate.result);
    expect(error.code).toBe("NOT_FOUND");
    expect((error.details as { missing: string[] }).missing).toEqual(["sc_gone"]);
    expect(missingCandidate.state).toBe(state);

    const missingReference = compareScenarios(
      state,
      { scenarioIds: ["draft", "baseline"], against: "sc_never" },
      makeCtx(),
    );
    error = expectFail(missingReference.result);
    expect(error.code).toBe("NOT_FOUND");
    expect((error.details as { missing: string[] }).missing).toContain("sc_never");
    expect((error.details as { knownScenarioIds: string[] }).knownScenarioIds).toContain("baseline");
    expect(missingReference.state).toBe(state);
  });

  it("returns deltas, tradeoffs and a recommendation, and writes no activity entry", () => {
    const state = frozen(withTwoSaved());
    const ids = state.scenarios.map((scenario) => scenario.id);
    const outcome = compareScenarios(state, { scenarioIds: ids }, makeCtx());
    const data = expectOk(outcome.result);

    expect(outcome.state.activity).toEqual(state.activity);
    expect(data.reference.scenarioId).toBe("baseline");
    expect(data.candidates).toHaveLength(2);
    expect(data.recommendation).toBeTruthy();
    expect(data.runs).toBe(state.runConfig.runs);
    expect(data.seed).toBe(state.runConfig.seed);

    for (const candidate of data.candidates) {
      expect(candidate.deltas.length).toBeGreaterThan(0);
      // Self-describing: an agent reading this needs the label, the unit and a
      // number it can trust, on every delta.
      for (const delta of candidate.deltas) {
        expect(Number.isFinite(delta.delta), `${delta.metric} delta`).toBe(true);
        expect(Number.isFinite(delta.reference) && Number.isFinite(delta.candidate)).toBe(true);
        expect(delta.label.length).toBeGreaterThan(0);
        expect(delta.unit.length).toBeGreaterThan(0);
        expect(delta.sentence.length).toBeGreaterThan(0);
        expect(delta.deltaPercent === null || Number.isFinite(delta.deltaPercent)).toBe(true);
      }
      expect(Array.isArray(candidate.tradeoffs)).toBe(true);
      expect(typeof candidate.satisfiesConstraints).toBe("boolean");
    }
    // The recommendation must name a scenario that was actually compared.
    expect(
      data.candidates.some((candidate) => data.recommendation?.includes(candidate.name)) ||
        data.recommendation?.includes("None of"),
    ).toBe(true);
  });

  it("honours a requested metric subset and its order", () => {
    const state = frozen();
    const data = expectOk(
      compareScenarios(
        state,
        { scenarioIds: ["draft", "baseline"], metrics: ["avgWaitMinutes", "operatingProfit"] },
        makeCtx(),
      ).result,
    );
    expect(data.candidates[0].deltas.map((delta) => delta.metric)).toEqual([
      "avgWaitMinutes",
      "operatingProfit",
    ]);
  });

  it("compares against a non-baseline reference when asked", () => {
    const state = frozen(withTwoSaved());
    const [first] = state.scenarios;
    const data = expectOk(
      compareScenarios(state, { scenarioIds: ["draft", "baseline"], against: first.id }, makeCtx()).result,
    );
    expect(data.reference.scenarioId).toBe(first.id);
    expect(data.reference.name).toBe(first.name);
  });
});

/* ================================================================== *
 * Purity
 * ================================================================== */

describe("purity — a deep-frozen state survives every operation", () => {
  it("never mutates the state or the input handed to it", () => {
    const state = frozen(
      (() => {
        let seed = createInitialState(NOW);
        seed = setParameters(seed, { patch: { prices: { coffee: 6 } } }, makeCtx()).state;
        seed = saveScenario(seed, { name: "Candidate" }, makeCtx()).state;
        return seed;
      })(),
    );
    const snapshot = JSON.stringify(state);
    const savedId = state.scenarios[0].id;

    const inputs = deepFreeze({
      patch: { prices: { coffee: 7 }, roster: { weekday: { lunch: { kitchen: 2 } } } },
      ids: ["draft", "baseline", savedId],
    });

    // Every operation, on the happy path and on a failing path.
    expect(() => setParameters(state, { patch: inputs.patch }, makeCtx())).not.toThrow();
    expect(() => setParameters(state, { patch: rawPatch({ nope: 1 }) }, makeCtx())).not.toThrow();
    expect(() => runSimulation(state, { runs: 3, seed: 11 }, makeCtx())).not.toThrow();
    expect(() => runSimulation(state, { scenarioId: "ghost" }, makeCtx())).not.toThrow();
    expect(() => readMetrics(state, { scenarioId: savedId, detail: "full" }, makeCtx())).not.toThrow();
    expect(() => saveScenario(state, { name: "Another", setAsBaseline: true }, makeCtx(NOW, "ui"))).not.toThrow();
    expect(() => saveScenario(state, { name: "" }, makeCtx())).not.toThrow();
    expect(() => compareScenarios(state, { scenarioIds: [...inputs.ids] }, makeCtx())).not.toThrow();
    expect(() => compareScenarios(state, { scenarioIds: ["draft"] }, makeCtx())).not.toThrow();

    expect(JSON.stringify(state)).toBe(snapshot);
    // The frozen patch is not consumed or rewritten either.
    expect(inputs.patch.prices.coffee).toBe(7);
  });

  it("gives back the identical state object when it refuses", () => {
    const state = frozen();
    const refusals = [
      setParameters(state, { patch: {} }, makeCtx()),
      runSimulation(state, { scenarioId: "ghost" }, makeCtx()),
      readMetrics(state, { scenarioId: "ghost" }, makeCtx()),
      saveScenario(state, { name: " " }, makeCtx()),
      compareScenarios(state, { scenarioIds: ["draft"] }, makeCtx()),
    ];
    for (const outcome of refusals) {
      expect(outcome.result.ok).toBe(false);
      expect(outcome.state).toBe(state);
    }
  });

  it("keeps the activity log capped at 50, newest first, with the caller's source", () => {
    let state = createInitialState(NOW);
    for (let index = 0; index < 60; index += 1) {
      const price = 5 + (index % 20) * 0.1;
      state = setParameters(state, { patch: { prices: { coffee: Number(price.toFixed(2)) } } }, makeCtx()).state;
    }
    expect(state.activity).toHaveLength(50);
    expect(state.activity.every((entry) => entry.source === "tool")).toBe(true);
    expect(state.activity[0].operation).toBe("setParameters");
  });
});
