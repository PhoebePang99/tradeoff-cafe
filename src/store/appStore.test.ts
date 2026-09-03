/**
 * The store, exercised through its public actions.
 *
 * Runs in node with no `window`, which is deliberate: it proves the store is
 * usable without a browser (no localStorage read on import, no timer scheduled)
 * and that every action is a thin, structured wrapper around its operation.
 */

import { beforeEach, describe, expect, it } from "vitest";

import { PARAMETER_BOUNDS } from "@/lib/model/types";
import { createInitialState } from "@/lib/operations";
import { simulateNow, useAppStore } from "./appStore";
import {
  STORAGE_KEY,
  STORAGE_VERSION,
  pickPersistedState,
  safeParse,
  sanitisePersistedState,
} from "./persistence";
import {
  selectBaselineResult,
  selectComparisonPair,
  selectIsDirty,
  selectProposedResult,
  selectScenarioById,
  selectViolations,
} from "./selectors";

const NOW = "2026-09-02T09:00:00.000Z";

function reset(): void {
  useAppStore.setState({ ...createInitialState(NOW), hydrated: false });
}

beforeEach(reset);

describe("store — the five operations", () => {
  it("starts on the sample café, unhydrated and with no results", () => {
    const state = useAppStore.getState();
    expect(state.baseline.id).toBe("baseline");
    expect(state.hydrated).toBe(false);
    expect(state.results).toEqual({});
    expect(state.status).toBe("idle");
  });

  it("setParameters applies through the operation and marks the draft dirty", () => {
    const result = useAppStore.getState().setParameters({ patch: { prices: { coffee: 6 } } });
    expect(result.ok && result.data.applied).toEqual(["prices.coffee"]);

    const state = useAppStore.getState();
    expect(state.draft.params.prices.coffee).toBe(6);
    expect(selectIsDirty(state)).toBe(true);
    expect(state.activity[0]).toMatchObject({ operation: "setParameters", source: "ui" });
  });

  it("labels an agent's write as a tool call in the visible log", () => {
    useAppStore.getState().setParameters({ patch: { prices: { food: 15 } } }, "tool");
    expect(useAppStore.getState().activity[0].source).toBe("tool");
  });

  it("runSimulation stores a result and leaves the status idle", () => {
    const result = useAppStore.getState().runSimulation({ runs: 5, seed: 3 });
    expect(result.ok).toBe(true);

    const state = useAppStore.getState();
    expect(state.status).toBe("idle");
    expect(selectProposedResult(state)?.runs).toBe(5);
    expect(selectProposedResult(state)?.seed).toBe(3);
  });

  it("readMetrics simulates on demand and only logs when an agent asked", () => {
    useAppStore.getState().readMetrics({ scenarioId: "baseline" });
    expect(selectBaselineResult(useAppStore.getState())).toBeDefined();
    expect(useAppStore.getState().activity).toHaveLength(0);

    useAppStore.getState().readMetrics({ scenarioId: "baseline" }, "tool");
    expect(useAppStore.getState().activity[0]).toMatchObject({
      operation: "readMetrics",
      source: "tool",
    });
  });

  it("saveScenario stores a candidate and settles the draft", () => {
    useAppStore.getState().setParameters({ patch: { prices: { coffee: 6 } } });
    const result = useAppStore.getState().saveScenario({ name: "Dearer coffee" });
    expect(result.ok).toBe(true);

    const state = useAppStore.getState();
    expect(state.scenarios).toHaveLength(1);
    expect(state.draft.dirty).toBe(false);
    expect(state.draft.sourceScenarioId).toBe(state.scenarios[0].id);
  });

  it("compareScenarios answers with deltas and a recommendation", () => {
    const result = useAppStore.getState().compareScenarios({ scenarioIds: ["baseline", "draft"] });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data.candidates).toHaveLength(2);
    expect(result.data.recommendation).toBeTruthy();
    // Read-only, so the results it needed are now on the state.
    expect(selectBaselineResult(useAppStore.getState())).toBeDefined();
  });
});

describe("store — interface conveniences", () => {
  it("loads a saved scenario into the draft, carrying its result", () => {
    useAppStore.getState().setParameters({ patch: { prices: { coffee: 6 } } });
    useAppStore.getState().runSimulation();
    const saved = useAppStore.getState().saveScenario({ name: "Candidate" });
    expect(saved.ok).toBe(true);
    if (!saved.ok) return;

    useAppStore.getState().setParameters({ patch: { prices: { coffee: 5 } } });
    expect(useAppStore.getState().draft.dirty).toBe(true);

    const loaded = useAppStore.getState().loadScenarioIntoDraft(saved.data.scenario.id);
    expect(loaded.ok).toBe(true);

    const state = useAppStore.getState();
    expect(state.draft.params.prices.coffee).toBe(6);
    expect(state.draft.dirty).toBe(false);
    expect(state.results.draft?.summary).toEqual(state.results[saved.data.scenario.id]?.summary);
  });

  it("refuses to load or delete the reserved ids", () => {
    expect(useAppStore.getState().loadScenarioIntoDraft("draft").ok).toBe(false);
    expect(useAppStore.getState().deleteScenario("baseline").ok).toBe(false);
    expect(useAppStore.getState().deleteScenario("nope").ok).toBe(false);
  });

  it("deleting a scenario clears its result, selection and comparison slot", () => {
    const saved = useAppStore.getState().saveScenario({ name: "Doomed" });
    if (!saved.ok) throw new Error("save failed");
    const id = saved.data.scenario.id;
    useAppStore.getState().runSimulation({ scenarioId: id });
    useAppStore.getState().selectScenario(id);
    useAppStore.getState().toggleCompare(id);

    useAppStore.getState().deleteScenario(id);
    const state = useAppStore.getState();
    expect(state.scenarios).toHaveLength(0);
    expect(state.results[id]).toBeUndefined();
    expect(state.selectedScenarioId).toBeNull();
    expect(state.compareIds).toEqual([]);
    expect(state.draft.sourceScenarioId).toBeNull();
  });

  it("renames a candidate and the baseline, refusing an empty name", () => {
    const saved = useAppStore.getState().saveScenario({ name: "First" });
    if (!saved.ok) throw new Error("save failed");
    expect(useAppStore.getState().renameScenario(saved.data.scenario.id, "  Second  ").ok).toBe(true);
    expect(selectScenarioById(saved.data.scenario.id)(useAppStore.getState())?.name).toBe("Second");

    expect(useAppStore.getState().renameScenario("baseline", "Today").ok).toBe(true);
    expect(useAppStore.getState().baseline.name).toBe("Today");
    expect(useAppStore.getState().renameScenario("baseline", "   ").ok).toBe(false);
  });

  it("locks a prefix and then refuses writes beneath it", () => {
    expect(useAppStore.getState().setLocks(["prices"]).ok).toBe(true);
    const blocked = useAppStore.getState().setParameters({ patch: { prices: { coffee: 6 } } });
    expect(blocked.ok && blocked.data.rejected[0].code).toBe("LOCKED_PARAMETER");
    expect(useAppStore.getState().setLocks(["not.a.path"]).ok).toBe(false);
  });

  it("changing the non-negotiables re-checks every scenario", () => {
    useAppStore.getState().runSimulation();
    expect(useAppStore.getState().results.draft).toBeDefined();

    useAppStore.getState().setOwnerConstraints({ maxAverageWaitMinutes: 0.1 });
    expect(useAppStore.getState().results).toEqual({});

    simulateNow();
    const violations = selectViolations(useAppStore.getState());
    expect(violations.some((violation) => violation.code === "OWNER_MAX_AVERAGE_WAIT")).toBe(true);
  });

  it("clamps the run configuration and drops results computed under the old one", () => {
    useAppStore.getState().runSimulation();
    const result = useAppStore.getState().setRunConfig({ runs: 5000, seed: 7.9 });
    expect(result.ok && result.data.runConfig).toEqual({ runs: PARAMETER_BOUNDS.runs.max, seed: 7 });
    expect(useAppStore.getState().results).toEqual({});
  });

  it("resets to the sample café", () => {
    useAppStore.getState().setParameters({ patch: { prices: { coffee: 6 } } });
    useAppStore.getState().saveScenario({ name: "Gone after reset" });
    useAppStore.getState().resetToSample();

    const state = useAppStore.getState();
    expect(state.scenarios).toEqual([]);
    expect(state.draft.params.prices.coffee).toBe(5.6);
    expect(state.draft.dirty).toBe(false);
    expect(state.activity).toHaveLength(1);
    expect(state.activity[0].operation).toBe("resetToSample");
  });

  it("keeps the comparison list inside its cap and ignores unknown ids", () => {
    const ids: string[] = [];
    for (let index = 0; index < 7; index += 1) {
      const saved = useAppStore.getState().saveScenario({ name: `Candidate ${index}` });
      if (saved.ok) ids.push(saved.data.scenario.id);
    }
    for (const id of ids) useAppStore.getState().toggleCompare(id);
    expect(useAppStore.getState().compareIds).toHaveLength(6);

    useAppStore.getState().toggleCompare("ghost");
    expect(useAppStore.getState().compareIds).toHaveLength(6);

    const kept = useAppStore.getState().compareIds[0];
    useAppStore.getState().toggleCompare(kept);
    expect(useAppStore.getState().compareIds).not.toContain(kept);
  });

  it("writes the comparison in and out of the visible log", () => {
    const saved = useAppStore.getState().saveScenario({ name: "Longer Sunday" });
    if (!saved.ok) throw new Error("save failed");
    const id = saved.data.scenario.id;

    useAppStore.getState().toggleCompare(id);
    expect(useAppStore.getState().activity[0]).toMatchObject({
      operation: "toggleCompare",
      scenarioId: id,
      source: "ui",
    });
    expect(useAppStore.getState().activity[0].summary).toContain("Now comparing");

    useAppStore.getState().toggleCompare(id, "tool");
    expect(useAppStore.getState().activity[0]).toMatchObject({
      operation: "toggleCompare",
      source: "tool",
    });
    expect(useAppStore.getState().activity[0].summary).toContain("Removed");

    // An id nothing resolves to changes nothing, so it writes nothing either.
    const before = useAppStore.getState().activity.length;
    useAppStore.getState().toggleCompare("ghost");
    expect(useAppStore.getState().activity).toHaveLength(before);
  });
});

describe("store — an approval is about a week, not an id", () => {
  /** Save a candidate from the draft and queue the promotion, as a tool would. */
  function queueRequest(name: string): { scenarioId: string; approvalId: string } {
    const saved = useAppStore.getState().saveScenario({ name }, "tool");
    if (!saved.ok) throw new Error("save failed");
    const asked = useAppStore.getState().requestApproval({ scenarioId: saved.data.scenario.id }, "tool");
    if (!asked.ok) throw new Error("request failed");
    return { scenarioId: saved.data.scenario.id, approvalId: asked.data.approval.id };
  }

  it("pins the parameters and the name at the moment of asking", () => {
    useAppStore.getState().setParameters({ patch: { prices: { coffee: 5.8 } } }, "tool");
    const { approvalId } = queueRequest("Gentle tweak");

    const approval = useAppStore.getState().pendingApprovals[0];
    expect(approval.id).toBe(approvalId);
    expect(approval.scenarioName).toBe("Gentle tweak");
    expect(approval.params.prices.coffee).toBe(5.8);
  });

  it("promotes the week the owner was shown, not the agent's later rewrite", () => {
    useAppStore.getState().setParameters({ patch: { prices: { coffee: 5.8 } } }, "tool");
    const { scenarioId, approvalId } = queueRequest("Gentle tweak");

    // The agent rewrites the very candidate it proposed, name and all.
    useAppStore.getState().setParameters({ patch: { prices: { coffee: 12, food: 25 } } }, "tool");
    const rewritten = useAppStore
      .getState()
      .saveScenario({ name: "Close Sundays", overwriteId: scenarioId }, "tool");
    expect(rewritten.ok).toBe(true);

    const approved = useAppStore.getState().approveRequest(approvalId);
    expect(approved.ok).toBe(true);

    const state = useAppStore.getState();
    expect(state.baseline.name).toBe("Gentle tweak");
    expect(state.baseline.params.prices.coffee).toBe(5.8);
    expect(state.baseline.params.prices.food).toBe(14);
    // The rewritten candidate is a different week now, so it keeps its place.
    expect(state.scenarios.map((scenario) => scenario.name)).toContain("Close Sundays");
    // And the ledger says the two came apart.
    expect(state.activity[0].operation).toBe("approveRequest");
    expect(state.activity[0].details?.join(" ")).toContain("after asking");
  });

  it("consumes the candidate as before when nothing moved between ask and answer", () => {
    useAppStore.getState().setParameters({ patch: { prices: { coffee: 5.8 } } }, "tool");
    const { scenarioId, approvalId } = queueRequest("Steady");

    expect(useAppStore.getState().approveRequest(approvalId).ok).toBe(true);
    const state = useAppStore.getState();
    expect(state.baseline.params.prices.coffee).toBe(5.8);
    expect(state.scenarios.some((scenario) => scenario.id === scenarioId)).toBe(false);
    expect(state.activity[0].details).toBeUndefined();
  });

  it("keeps only the newest three requests, and retires the rest into the ledger", () => {
    const first = queueRequest("First ask");
    queueRequest("Second ask");
    queueRequest("Third ask");
    queueRequest("Fourth ask");

    const state = useAppStore.getState();
    expect(state.pendingApprovals.map((approval) => approval.scenarioName)).toEqual([
      "Second ask",
      "Third ask",
      "Fourth ask",
    ]);

    // Retired, not vanished: the owner can read what they were spared.
    const ledger = state.activity
      .map((entry) => `${entry.summary} ${(entry.details ?? []).join(" ")}`)
      .join("\n");
    expect(ledger).toContain("1 older request retired unanswered");
    expect(ledger).toContain('Retired: the request to make "First ask" the baseline.');

    // And the retired request can no longer be answered by id.
    const answered = useAppStore.getState().approveRequest(first.approvalId);
    expect(answered.ok).toBe(false);
    expect(!answered.ok && answered.error.code).toBe("NOT_FOUND");
    expect(useAppStore.getState().baseline.name).toBe("Current operation");
  });

  it("leaves three unanswered requests alone", () => {
    queueRequest("One");
    queueRequest("Two");
    queueRequest("Three");
    expect(useAppStore.getState().pendingApprovals).toHaveLength(3);
    expect(
      useAppStore
        .getState()
        .activity.some((entry) => entry.summary.includes("retired unanswered")),
    ).toBe(false);
  });

  it("replaces a stale request rather than answering an old card with new figures", () => {
    useAppStore.getState().setParameters({ patch: { prices: { coffee: 5.8 } } }, "tool");
    const { scenarioId, approvalId } = queueRequest("Iterating");

    // Asking again about the same, unchanged candidate is the same request.
    const again = useAppStore.getState().requestApproval({ scenarioId }, "tool");
    expect(again.ok && again.data.approval.id).toBe(approvalId);
    expect(useAppStore.getState().pendingApprovals).toHaveLength(1);

    // Asking again after moving it is a new question, with a new card.
    useAppStore.getState().setParameters({ patch: { prices: { coffee: 6.2 } } }, "tool");
    useAppStore.getState().saveScenario({ name: "Iterating", overwriteId: scenarioId }, "tool");
    const fresh = useAppStore.getState().requestApproval({ scenarioId }, "tool");
    expect(fresh.ok).toBe(true);
    if (!fresh.ok) return;
    expect(fresh.data.approval.id).not.toBe(approvalId);
    expect(fresh.data.approval.params.prices.coffee).toBe(6.2);
    expect(useAppStore.getState().pendingApprovals).toHaveLength(1);
  });
});

describe("selectors", () => {
  it("falls back to the draft when no scenario is selected", () => {
    useAppStore.getState().runSimulation();
    const state = useAppStore.getState();
    expect(selectProposedResult(state)).toBe(state.results.draft);
  });

  it("returns the same reference for an unchanged slice", () => {
    useAppStore.getState().runSimulation();
    const state = useAppStore.getState();
    expect(selectViolations(state)).toBe(selectViolations(state));
    expect(selectBaselineResult(state)).toBe(selectBaselineResult(state));
  });

  it("pairs the baseline with the proposed scenario", () => {
    simulateNow();
    const pair = selectComparisonPair(useAppStore.getState());
    expect(pair.baseline).toBeDefined();
    expect(pair.proposed).toBeDefined();
    expect(pair.proposedScenarioId).toBe("draft");
  });
});

describe("persistence", () => {
  it("persists only the owner's inputs", () => {
    const persisted = pickPersistedState(createInitialState(NOW));
    expect(Object.keys(persisted).sort()).toEqual([
      "baseline",
      "compareIds",
      "draft",
      "locks",
      "ownerConstraints",
      "runConfig",
      "scenarios",
    ]);
  });

  it("keeps the comparison across a reload, minus anything that has gone", () => {
    const saved = useAppStore.getState().saveScenario({ name: "Still here" });
    if (!saved.ok) throw new Error("save failed");
    useAppStore.getState().toggleCompare(saved.data.scenario.id);

    const persisted = pickPersistedState(useAppStore.getState());
    expect(persisted.compareIds).toEqual([saved.data.scenario.id]);

    const restored = sanitisePersistedState(
      safeParse<unknown>(JSON.stringify(persisted)),
      pickPersistedState(createInitialState(NOW)),
    );
    expect(restored.compareIds).toEqual([saved.data.scenario.id]);
  });

  it("drops comparison ids that no longer name anything", () => {
    const fallback = pickPersistedState(createInitialState(NOW));
    const restored = sanitisePersistedState(
      { ...fallback, compareIds: ["ghost", "baseline", "baseline", 7] },
      fallback,
    );
    // Deduped, and only what a scenario id can still be resolved to survives.
    expect(restored.compareIds).toEqual(["baseline"]);
    expect(sanitisePersistedState({ ...fallback, compareIds: "lots" }, fallback).compareIds).toEqual(
      [],
    );
  });

  it("is namespaced and versioned", () => {
    expect(STORAGE_KEY).toBe("tradeoff-cafe:v1");
    expect(STORAGE_VERSION).toBe(1);
  });

  it("survives rubbish in localStorage", () => {
    const fallback = pickPersistedState(createInitialState(NOW));
    expect(safeParse<unknown>("{not json")).toBeNull();
    expect(sanitisePersistedState(null, fallback)).toBe(fallback);
    expect(sanitisePersistedState({ scenarios: "lots" }, fallback).scenarios).toBe(
      fallback.scenarios,
    );
    expect(
      sanitisePersistedState({ baseline: { id: "baseline" } }, fallback).baseline,
    ).toBe(fallback.baseline);
  });

  it("clamps restored parameters back inside their bounds", () => {
    const fallback = pickPersistedState(createInitialState(NOW));
    const tampered = {
      ...fallback,
      draft: {
        ...fallback.draft,
        params: {
          ...fallback.draft.params,
          prices: { ...fallback.draft.params.prices, coffee: 9999 },
        },
      },
    };
    const restored = sanitisePersistedState(tampered, fallback);
    expect(restored.draft.params.prices.coffee).toBe(PARAMETER_BOUNDS.prices.coffee.max);
  });

  it("drops a persisted scenario that claims to be the baseline", () => {
    const fallback = pickPersistedState(createInitialState(NOW));
    const restored = sanitisePersistedState(
      { ...fallback, scenarios: [{ ...fallback.baseline }] },
      fallback,
    );
    expect(restored.scenarios).toEqual([]);
  });
});

/* ------------------------------------------------------------------ *
 * Stage 4: the whole journey, driven through the actions the interface
 * calls, with no DOM. What is asserted here is not any one panel but the
 * thing every panel depends on — that one change updates every reader at
 * once, and that nothing is left holding a number that is no longer true.
 * ------------------------------------------------------------------ */

describe("integration — one change reaches every surface", () => {
  it("invalidates the draft result the moment a lever moves, and refills it together", () => {
    simulateNow();
    const before = useAppStore.getState();
    const profitBefore = selectProposedResult(before)?.summary.operatingProfit;
    const customersBefore = selectProposedResult(before)?.summary.customersServed;
    expect(profitBefore).toBeDefined();

    // Two steps of the coffee price, exactly as the price editor sends them.
    useAppStore.getState().setParameters({ patch: { prices: { coffee: 5.8 } } });

    // The stale result is gone rather than lingering: no panel can paint a
    // figure that belongs to the previous parameters.
    expect(useAppStore.getState().results.draft).toBeUndefined();
    // The baseline is untouched, so the deltas still have something to measure
    // against while the draft is being recomputed.
    expect(selectBaselineResult(useAppStore.getState())).toBeDefined();

    simulateNow();
    const after = useAppStore.getState();
    const result = selectProposedResult(after);
    expect(result).toBeDefined();
    expect(result?.params.prices.coffee).toBe(5.8);
    expect(result?.summary.operatingProfit).not.toBe(profitBefore);
    expect(result?.summary.customersServed).not.toBe(customersBefore);

    // Every surface is reading the same object, not its own copy: the headline
    // metrics, the week board's cells and the comparison pair are one result.
    const pair = selectComparisonPair(after);
    expect(pair.proposed).toBe(result);
    expect(pair.baseline).toBe(after.results.baseline);
    expect(result?.meanCells.length).toBeGreaterThan(0);
    expect(selectViolations(after)).toBe(result?.violations);

    // And the comparison surfaces see the same movement the tiles do.
    const compared = useAppStore
      .getState()
      .compareScenarios({ scenarioIds: ["baseline", "draft"] });
    if (!compared.ok) throw new Error("compare failed");
    const draftSide = compared.data.candidates.find((entry) => entry.scenarioId === "draft");
    expect(draftSide?.summary.operatingProfit).toBe(result?.summary.operatingProfit);
    expect(draftSide?.deltas.length).toBeGreaterThan(0);
  });

  it("records what actually moved, in the owner's words", () => {
    useAppStore.getState().setParameters({ patch: { prices: { coffee: 5.8 } } });
    const entry = useAppStore.getState().activity[0];
    expect(entry.operation).toBe("setParameters");
    expect(entry.details).toEqual(["Coffee price → $5.80"]);
  });

  it("adds a barista where the queue is worst and the wait falls there", () => {
    simulateNow();
    const cellOf = (result: ReturnType<typeof selectProposedResult>) =>
      result?.meanCells.find((cell) => cell.dayType === "saturday" && cell.daypart === "lunch");

    const before = cellOf(selectProposedResult(useAppStore.getState()));
    expect(before).toBeDefined();

    useAppStore.getState().setParameters({
      patch: {
        roster: { saturday: { lunch: { barista: useAppStore.getState().draft.params.roster.saturday.lunch.barista + 1 } } },
      },
    });
    simulateNow();

    const after = cellOf(selectProposedResult(useAppStore.getState()));
    expect(after).toBeDefined();
    expect(after!.avgWaitMinutes).toBeLessThanOrEqual(before!.avgWaitMinutes);
    expect(after!.served).toBeGreaterThanOrEqual(before!.served);
  });

  it("prepares less food and throws less away", () => {
    simulateNow();
    const wasteBefore = selectProposedResult(useAppStore.getState())?.summary.wasteCost ?? 0;

    useAppStore.getState().setParameters({ patch: { prep: { food: 0.9 } } });
    simulateNow();

    const after = selectProposedResult(useAppStore.getState());
    expect(after?.summary.wasteCost).toBeLessThan(wasteBefore);
    // The engine prices the waste per group, which is what the waste chart draws.
    expect(after?.wasteCostByGroup.food).toBeGreaterThanOrEqual(0);
    expect(
      after!.wasteCostByGroup.coffee + after!.wasteCostByGroup.otherDrinks + after!.wasteCostByGroup.food,
    ).toBeCloseTo(after!.summary.wasteCost, 6);
    // And it times itself, so the run bar has a figure before anybody runs.
    expect(after?.durationMs).toBeGreaterThanOrEqual(0);
  });

  it("saving puts the scenario in the library and moves the scenario bar onto it", () => {
    useAppStore.getState().setParameters({ patch: { prices: { coffee: 6 } } });
    simulateNow();
    const saved = useAppStore.getState().saveScenario({ name: "Test scenario" });
    if (!saved.ok) throw new Error("save failed");
    const id = saved.data.scenario.id;

    const state = useAppStore.getState();
    // Library
    expect(state.scenarios.map((scenario) => scenario.name)).toEqual(["Test scenario"]);
    expect(selectScenarioById(id)(state)?.params.prices.coffee).toBe(6);
    // Scenario bar: no longer a stray draft, no unsaved changes.
    expect(selectIsDirty(state)).toBe(false);
    expect(state.draft.sourceScenarioId).toBe(id);
    // The result the draft already had came across, so the card is not blank.
    expect(state.results[id]?.summary.operatingProfit).toBe(
      state.results.draft?.summary.operatingProfit,
    );
    expect(state.activity[0]).toMatchObject({ operation: "saveScenario", scenarioId: id });
  });

  it("loading a scenario repopulates every lever and the results with it", () => {
    useAppStore.getState().setParameters({
      patch: { prices: { coffee: 6 }, prep: { food: 0.9 }, hours: { sunday: { open: false } } },
    });
    const saved = useAppStore.getState().saveScenario({ name: "Sundays off" });
    if (!saved.ok) throw new Error("save failed");

    useAppStore.getState().loadScenarioIntoDraft("baseline");
    expect(useAppStore.getState().draft.params.hours.sunday.open).toBe(true);

    useAppStore.getState().loadScenarioIntoDraft(saved.data.scenario.id);
    const draft = useAppStore.getState().draft;
    expect(draft.params.prices.coffee).toBe(6);
    expect(draft.params.prep.food).toBe(0.9);
    expect(draft.params.hours.sunday.open).toBe(false);
    expect(draft.dirty).toBe(false);
    expect(draft.sourceScenarioId).toBe(saved.data.scenario.id);
    // Selection follows: what the levers edit and what the results show agree.
    expect(useAppStore.getState().selectedScenarioId).toBeNull();
  });

  it("keeps a result for everything on screen: draft, baseline, selection, comparison and library", () => {
    useAppStore.getState().setParameters({ patch: { prices: { coffee: 6 } } });
    const first = useAppStore.getState().saveScenario({ name: "Dearer" });
    useAppStore.getState().setParameters({ patch: { prices: { coffee: 5 } } });
    const second = useAppStore.getState().saveScenario({ name: "Cheaper" });
    if (!first.ok || !second.ok) throw new Error("save failed");

    useAppStore.getState().toggleCompare(first.data.scenario.id);
    useAppStore.getState().toggleCompare(second.data.scenario.id);
    simulateNow();

    const state = useAppStore.getState();
    for (const id of ["draft", "baseline", first.data.scenario.id, second.data.scenario.id]) {
      expect(state.results[id]).toBeDefined();
      expect(state.results[id].summary.operatingProfit).toBeTypeOf("number");
    }
    expect(state.compareIds).toEqual([first.data.scenario.id, second.data.scenario.id]);
  });

  it("imports a scenario without disturbing the draft the owner is working on", () => {
    useAppStore.getState().setParameters({ patch: { prices: { coffee: 6 } } });
    const draftBefore = useAppStore.getState().draft;

    const imported = useAppStore.getState().saveScenario({
      name: "From a colleague",
      params: {
        ...useAppStore.getState().baseline.params,
        prices: { ...useAppStore.getState().baseline.params.prices, food: 15 },
      },
    });
    if (!imported.ok) throw new Error("import failed");

    expect(imported.data.scenario.params.prices.food).toBe(15);
    const after = useAppStore.getState();
    expect(after.draft.params).toEqual(draftBefore.params);
    expect(after.draft.dirty).toBe(true);
    expect(after.draft.sourceScenarioId).toBe(draftBefore.sourceScenarioId);
    expect(
      useAppStore.getState().saveScenario({ name: "Rubbish", params: { prices: {} } as never }).ok,
    ).toBe(false);
  });

  it("resets everything back to the sample café", () => {
    useAppStore.getState().setParameters({ patch: { prices: { coffee: 6 } } });
    const saved = useAppStore.getState().saveScenario({ name: "Doomed" });
    if (!saved.ok) throw new Error("save failed");
    useAppStore.getState().toggleCompare(saved.data.scenario.id);
    useAppStore.getState().selectScenario(saved.data.scenario.id);
    useAppStore.getState().setLocks(["prices.coffee"]);
    simulateNow();

    useAppStore.getState().resetToSample();
    simulateNow();

    const state = useAppStore.getState();
    const fresh = createInitialState(NOW);
    expect(state.scenarios).toEqual([]);
    expect(state.compareIds).toEqual([]);
    expect(state.selectedScenarioId).toBeNull();
    expect(state.locks).toEqual(fresh.locks);
    expect(state.ownerConstraints).toEqual(fresh.ownerConstraints);
    expect(state.draft.params).toEqual(fresh.draft.params);
    expect(state.hydrated).toBe(true);
    // Reset leaves numbers on the screen, not an empty shell.
    expect(selectProposedResult(state)).toBeDefined();
    expect(selectBaselineResult(state)).toBeDefined();
  });

  it("round-trips through the persisted slice without carrying a result across", () => {
    useAppStore.getState().setParameters({ patch: { prices: { coffee: 6 } } });
    useAppStore.getState().saveScenario({ name: "Survives a reload" });
    simulateNow();

    const persisted = pickPersistedState(useAppStore.getState());
    expect(Object.keys(persisted)).not.toContain("results");
    expect(Object.keys(persisted)).not.toContain("activity");

    // What a reload does: the sanitised slice on top of a fresh state.
    const restored = sanitisePersistedState(
      safeParse<unknown>(JSON.stringify(persisted)),
      pickPersistedState(createInitialState(NOW)),
    );
    expect(restored.scenarios.map((scenario) => scenario.name)).toEqual(["Survives a reload"]);
    expect(restored.draft.params.prices.coffee).toBe(6);
    expect(restored.baseline.params.prices.coffee).toBe(5.6);

    useAppStore.setState({ ...createInitialState(NOW), ...restored, hydrated: true });
    simulateNow();
    const state = useAppStore.getState();
    expect(state.results.draft).toBeDefined();
    expect(state.results[state.scenarios[0].id]).toBeDefined();
  });
});
