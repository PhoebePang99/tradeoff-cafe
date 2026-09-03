/**
 * The six tools, exercised the way an agent would exercise them.
 *
 * Every test drives a real store — the same one the interface uses — so a green
 * run here is evidence that a tool call and a click land in the same place. The
 * tests care about three things above all: the documented shape comes back, a
 * refusal explains itself, and nothing ever throws.
 */

import Ajv2020 from "ajv/dist/2020";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { SAMPLE_LOCKS } from "@/lib/model";
import { createInitialState } from "@/lib/operations";
import type { AppState } from "@/lib/operations";
import { useAppStore } from "@/store/appStore";
import { CONTEXT_SCENARIO_LIMIT, TOOL_DEFINITIONS, findTool } from "./tools";
import type { ToolResult, ToolStore } from "./tools";

const NOW = "2026-09-03T09:00:00.000Z";

const ajv = new Ajv2020({ strict: false, allErrors: true, multipleOfPrecision: 6 });

/** The zustand store is the `ToolStore` — no adapter, which is the whole point. */
const store: ToolStore = useAppStore;

function reset(): void {
  useAppStore.setState({ ...createInitialState(NOW), hydrated: true });
}

beforeEach(reset);

async function call(name: string, input: unknown = {}): Promise<ToolResult> {
  const tool = findTool(name);
  expect(tool, `no tool named ${name}`).toBeDefined();
  return tool!.execute(input, store);
}

/** Narrows a result to its success branch with a readable failure message. */
function expectOk(result: ToolResult): Record<string, unknown> {
  if (result.ok !== true) {
    throw new Error(`expected ok, got ${result.error.code}: ${result.error.message}`);
  }
  return result as unknown as Record<string, unknown>;
}

function expectError(result: ToolResult, code: string): { code: string; message: string } {
  if (result.ok !== false) throw new Error(`expected an error, got ${JSON.stringify(result)}`);
  expect(result.error.code).toBe(code);
  return result.error;
}

/** Everything about the café that a read-only tool must leave exactly alone. */
function cafeState(state: AppState) {
  return {
    baseline: state.baseline,
    scenarios: state.scenarios,
    draft: state.draft,
    locks: state.locks,
    ownerConstraints: state.ownerConstraints,
    runConfig: state.runConfig,
    compareIds: state.compareIds,
    selectedScenarioId: state.selectedScenarioId,
    pendingApprovals: state.pendingApprovals,
  };
}

/* ------------------------------------------------------------------ *
 * The registry itself
 * ------------------------------------------------------------------ */

describe("the tool registry", () => {
  it("offers exactly the six documented tools, named for an agent", () => {
    expect(TOOL_DEFINITIONS.map((tool) => tool.name)).toEqual([
      "get_cafe_context",
      "set_parameters",
      "run_simulation",
      "read_metrics",
      "save_scenario",
      "compare_scenarios",
    ]);
  });

  it("distinguishes read-only tools from writes", () => {
    const readOnly = TOOL_DEFINITIONS.filter((tool) => tool.annotations.readOnlyHint === true).map(
      (tool) => tool.name,
    );
    expect(readOnly).toEqual(["get_cafe_context", "read_metrics", "compare_scenarios"]);
  });

  it("marks the tool that returns owner-written text as untrusted content", () => {
    const compare = findTool("compare_scenarios")!;
    expect(compare.annotations.untrustedContentHint).toBe(true);
  });

  it("uses names WebMCP accepts, and describes every tool at length", () => {
    for (const tool of TOOL_DEFINITIONS) {
      expect(tool.name).toMatch(/^[A-Za-z0-9_.-]{1,128}$/);
      expect(tool.description.length).toBeGreaterThan(200);
      expect(tool.title.length).toBeGreaterThan(0);
    }
  });

  it("compiles every schema with ajv and validates its own example", () => {
    for (const tool of TOOL_DEFINITIONS) {
      const check = ajv.compile(tool.inputSchema as object);
      expect(check(tool.example), `${tool.name} example: ${ajv.errorsText(check.errors)}`).toBe(
        true,
      );
    }
  });

  it("describes every property of every schema and forbids stray keys", () => {
    const walk = (schema: Record<string, unknown>, path: string): void => {
      if (schema.type === "object") {
        expect(schema.additionalProperties, `${path} must forbid extra keys`).toBe(false);
      }
      const properties = schema.properties as Record<string, Record<string, unknown>> | undefined;
      for (const [key, sub] of Object.entries(properties ?? {})) {
        expect(sub.description, `${path}.${key} needs a description`).toBeTruthy();
        walk(sub, `${path}.${key}`);
      }
      if (schema.items) walk(schema.items as Record<string, unknown>, `${path}[]`);
    };
    for (const tool of TOOL_DEFINITIONS) {
      walk(tool.inputSchema as unknown as Record<string, unknown>, tool.name);
    }
  });
});

/* ------------------------------------------------------------------ *
 * get_cafe_context
 * ------------------------------------------------------------------ */

describe("get_cafe_context", () => {
  it("orients an agent in one call", async () => {
    const data = expectOk(await call("get_cafe_context"));

    expect(data.cafe).toMatchObject({ name: "Wicks Lane Coffee", suburb: "Marrickville" });
    expect(typeof data.howToWorkHere).toBe("string");
    expect(String(data.howToWorkHere)).toContain("set_parameters");
    expect(String(data.howToWorkHere)).toContain("compare_scenarios");

    const levers = data.levers as Record<string, Record<string, unknown>>;
    expect(levers.prices.coffee).toEqual([5.6, 5.6]);
    expect(Object.keys(levers.roster)).toEqual(["weekday", "saturday", "sunday"]);

    const bounds = data.bounds as Record<string, Record<string, unknown>>;
    expect(bounds.prices.coffee).toMatchObject({ min: 3, max: 12, step: 0.1 });
    expect(bounds.runs).toMatchObject({ min: 1, max: 200 });

    expect(data.savedScenarios).toEqual([
      expect.objectContaining({ id: "baseline", isBaseline: true }),
    ]);
    expect(data.runConfig).toEqual({ runs: 20, seed: 42 });
    expect(data.pendingApprovals).toEqual([]);
  });

  it("names every locked path and says why it is locked", async () => {
    const data = expectOk(await call("get_cafe_context"));
    const locked = data.locked as { path: string; reason: string }[];
    expect(locked.map((entry) => entry.path)).toEqual([...SAMPLE_LOCKS]);
    expect(locked[0].reason).toMatch(/growers' market/);
  });

  it("stays small enough to be worth reading", async () => {
    const data = expectOk(await call("get_cafe_context"));
    expect(JSON.stringify(data).length).toBeLessThan(4600);
    expect(data.savedScenariosTruncated).toBe(0);
  });

  it("lists the most recent saved scenarios only, and counts the ones it left out", async () => {
    for (let index = 1; index <= CONTEXT_SCENARIO_LIMIT + 3; index += 1) {
      useAppStore.getState().saveScenario({ name: `Week ${index}` }, "tool");
    }

    const data = expectOk(await call("get_cafe_context"));
    const saved = data.savedScenarios as { id: string; name: string; isBaseline: boolean }[];

    // The baseline always, then the newest candidates and no more.
    expect(saved).toHaveLength(CONTEXT_SCENARIO_LIMIT + 1);
    expect(saved[0].isBaseline).toBe(true);
    expect(saved[1].name).toBe("Week 4");
    expect(saved[saved.length - 1].name).toBe(`Week ${CONTEXT_SCENARIO_LIMIT + 3}`);
    expect(saved.some((entry) => entry.name === "Week 1")).toBe(false);
    expect(data.savedScenariosTruncated).toBe(3);
    // The library itself keeps every one of them.
    expect(useAppStore.getState().scenarios).toHaveLength(CONTEXT_SCENARIO_LIMIT + 3);
  });

  it("changes nothing about the café", async () => {
    const before = cafeState(useAppStore.getState());
    await call("get_cafe_context");
    expect(cafeState(useAppStore.getState())).toEqual(before);
  });

  it("refuses an input it did not ask for", async () => {
    expectError(await call("get_cafe_context", { scenarioId: "draft" }), "INVALID_INPUT");
  });
});

/* ------------------------------------------------------------------ *
 * set_parameters
 * ------------------------------------------------------------------ */

describe("set_parameters", () => {
  it("applies a patch to the working draft and says what to do next", async () => {
    const data = expectOk(
      await call("set_parameters", {
        patch: { prices: { coffee: 5.8 }, roster: { saturday: { lunch: { barista: 3 } } } },
      }),
    );

    expect(data.applied).toEqual(["prices.coffee", "roster.saturday.lunch.barista"]);
    expect(data.rejected).toEqual([]);
    expect(data.dirty).toBe(true);
    expect(data.next).toBe("run_simulation or read_metrics");

    const state = useAppStore.getState();
    expect(state.draft.params.prices.coffee).toBe(5.8);
    expect(state.draft.params.roster.saturday.lunch.barista).toBe(3);
    // The baseline is never what this tool edits.
    expect(state.baseline.params.prices.coffee).toBe(5.6);
  });

  it("writes a tool entry into the visible ledger, with the changes named", async () => {
    await call("set_parameters", { patch: { prices: { coffee: 5.8 } } });
    const entry = useAppStore.getState().activity[0];
    expect(entry).toMatchObject({ operation: "setParameters", source: "tool" });
    expect(entry.details).toEqual(["Coffee price → $5.80"]);
  });

  it("rejects a locked path on its own terms and applies the rest", async () => {
    const data = expectOk(
      await call("set_parameters", {
        patch: { hours: { saturday: { closeAt: 16 } }, prices: { coffee: 5.8 } },
      }),
    );

    expect(data.applied).toEqual(["prices.coffee"]);
    const rejected = data.rejected as { path: string; code: string; reason: string }[];
    expect(rejected).toHaveLength(1);
    expect(rejected[0]).toMatchObject({ path: "hours.saturday.closeAt", code: "LOCKED_PARAMETER" });
    expect(rejected[0].reason).toMatch(/locked/i);
    expect(useAppStore.getState().draft.params.hours.saturday.closeAt).toBe(
      createInitialState(NOW).draft.params.hours.saturday.closeAt,
    );
  });

  it("rejects an out-of-bounds price individually, with the value still in force", async () => {
    const data = expectOk(
      await call("set_parameters", { patch: { prices: { coffee: 100, food: 16 } } }),
    );

    expect(data.applied).toEqual(["prices.food"]);
    const rejected = data.rejected as { path: string; code: string; current?: number }[];
    expect(rejected[0]).toMatchObject({ path: "prices.coffee", code: "OUT_OF_BOUNDS", current: 5.6 });
    expect(useAppStore.getState().draft.params.prices.coffee).toBe(5.6);
  });

  it("refuses a malformed patch outright and changes nothing", async () => {
    const before = cafeState(useAppStore.getState());
    const error = expectError(
      await call("set_parameters", { patch: { prices: { espresso: 5 } } }),
      "INVALID_INPUT",
    );
    expect(error.message).toContain("espresso");
    expect(cafeState(useAppStore.getState())).toEqual(before);
  });

  it("refuses a patch that is not an object, and a call with no patch", async () => {
    expectError(await call("set_parameters", { patch: "cheaper" }), "INVALID_INPUT");
    expectError(await call("set_parameters", {}), "INVALID_INPUT");
  });

  it("refuses a value of the wrong type", async () => {
    expectError(
      await call("set_parameters", { patch: { hours: { sunday: { open: "no" } } } }),
      "INVALID_INPUT",
    );
  });
});

/* ------------------------------------------------------------------ *
 * run_simulation
 * ------------------------------------------------------------------ */

describe("run_simulation", () => {
  it("returns the headline week with its likely range and its violations", async () => {
    const data = expectOk(await call("run_simulation", { scenarioId: "draft", runs: 5, seed: 7 }));

    expect(data.scenarioId).toBe("draft");
    expect(data.runs).toBe(5);
    expect(data.seed).toBe(7);

    const summary = data.summary as Record<string, { label: string; unit: string; value: number }>;
    expect(Object.keys(summary)).toEqual([
      "operatingProfit",
      "operatingMarginPercent",
      "revenueExGst",
      "labourPercentOfRevenue",
      "customersServed",
      "customersLostPercent",
      "avgWaitMinutes",
      "p90WaitMinutes",
      "wastePercentOfCostOfSales",
    ]);
    expect(summary.operatingProfit.unit).toBe("AUD/week");
    expect(Number.isFinite(summary.operatingProfit.value)).toBe(true);

    expect(data.likelyRange).toMatchObject({ metric: "operatingProfit" });
    expect(Array.isArray(data.violations)).toBe(true);
    expect(Array.isArray(data.warnings)).toBe(true);
  });

  it("is reproducible on the same seed", async () => {
    const first = expectOk(await call("run_simulation", { runs: 3, seed: 11 }));
    const second = expectOk(await call("run_simulation", { runs: 3, seed: 11 }));
    expect(second.summary).toEqual(first.summary);
  });

  it("logs the run as a tool call", async () => {
    await call("run_simulation", { runs: 2 });
    expect(useAppStore.getState().activity[0]).toMatchObject({
      operation: "runSimulation",
      source: "tool",
    });
  });

  it("refuses an unknown scenario and names the ids that exist", async () => {
    const error = expectError(await call("run_simulation", { scenarioId: "nope" }), "NOT_FOUND");
    expect(error.message).toContain("nope");
  });

  it("refuses a run count the model cannot honour", async () => {
    expectError(await call("run_simulation", { runs: 0 }), "INVALID_INPUT");
    expectError(await call("run_simulation", { runs: 201 }), "INVALID_INPUT");
    expectError(await call("run_simulation", { runs: 4.5 }), "INVALID_INPUT");
  });
});

/* ------------------------------------------------------------------ *
 * read_metrics
 * ------------------------------------------------------------------ */

describe("read_metrics", () => {
  it("answers at summary detail and simulates on demand", async () => {
    const data = expectOk(await call("read_metrics", { scenarioId: "baseline" }));
    expect(data.detail).toBe("summary");
    expect(data.name).toBe("Current operation");
    expect(data.meanCells).toBeUndefined();
    expect(useAppStore.getState().results.baseline).toBeDefined();
  });

  it("says what to do next, at every level of detail", async () => {
    const expected =
      "set_parameters to try a change, save_scenario to keep this week, compare_scenarios to weigh it";
    for (const detail of ["summary", "cells", "working", "full"]) {
      const data = expectOk(await call("read_metrics", { detail }));
      expect(data.next, detail).toBe(expected);
    }
  });

  it("adds the nine week-board cells at cell detail, without the queue trace", async () => {
    const data = expectOk(await call("read_metrics", { detail: "cells" }));
    const cells = data.meanCells as Record<string, unknown>[];
    expect(cells).toHaveLength(9);
    expect(cells[0]).toHaveProperty("dayType");
    expect(cells[0]).toHaveProperty("utilisation");
    expect(cells[0]).not.toHaveProperty("queueSeries");
  });

  it("adds the profit and loss line by line at working detail", async () => {
    const data = expectOk(await call("read_metrics", { detail: "working" }));
    const working = data.working as Record<string, unknown>;
    expect(Object.keys(working)).toEqual([
      "revenue",
      "costOfSales",
      "labour",
      "overheads",
      "operatingProfit",
    ]);
  });

  it("returns everything except the per-run detail and the queue trace at full detail", async () => {
    const data = expectOk(await call("read_metrics", { detail: "full" }));
    const result = data.result as Record<string, unknown>;
    expect(result).not.toHaveProperty("perRun");
    expect(result.omitted).toEqual(["perRun", "meanCells[].queueSeries"]);
    expect(result).toHaveProperty("working");
    expect((result.meanCells as Record<string, unknown>[])[0]).not.toHaveProperty("queueSeries");
  });

  it("changes nothing about the café", async () => {
    const before = cafeState(useAppStore.getState());
    await call("read_metrics", { detail: "full" });
    expect(cafeState(useAppStore.getState())).toEqual(before);
  });

  it("refuses an unknown detail level and an unknown scenario", async () => {
    expectError(await call("read_metrics", { detail: "everything" }), "INVALID_INPUT");
    expectError(await call("read_metrics", { scenarioId: "nope" }), "NOT_FOUND");
  });
});

/* ------------------------------------------------------------------ *
 * save_scenario
 * ------------------------------------------------------------------ */

describe("save_scenario", () => {
  it("saves the draft immediately as a named candidate", async () => {
    await call("set_parameters", { patch: { prices: { coffee: 5.8 } } });
    const data = expectOk(await call("save_scenario", { name: "Coffee up 20c" }));

    const scenario = data.scenario as { id: string; name: string };
    expect(scenario.name).toBe("Coffee up 20c");
    expect(useAppStore.getState().scenarios.map((entry) => entry.name)).toEqual(["Coffee up 20c"]);
    expect(data.baselineChange).toBeUndefined();
    expect(useAppStore.getState().activity[0]).toMatchObject({
      operation: "saveScenario",
      source: "tool",
    });
  });

  it("refuses a name longer than the field the owner would type it into", async () => {
    expectError(await call("save_scenario", { name: "x".repeat(61) }), "INVALID_INPUT");
    expectError(await call("save_scenario", { name: "" }), "INVALID_INPUT");
    expectError(await call("save_scenario", {}), "INVALID_INPUT");
  });

  it("refuses to save from a scenario that does not exist", async () => {
    expectError(await call("save_scenario", { name: "x", fromScenarioId: "nope" }), "NOT_FOUND");
  });

  describe("setAsBaseline", () => {
    it("saves the candidate but only queues the promotion", async () => {
      await call("set_parameters", { patch: { prices: { coffee: 5.8 } } });
      const data = expectOk(
        await call("save_scenario", { name: "Proposed week", setAsBaseline: true }),
      );

      const change = data.baselineChange as Record<string, string>;
      expect(change.status).toBe("awaiting_owner_approval");
      expect(change.approvalId).toBeTruthy();
      expect(change.howToCheck).toContain("get_cafe_context");

      const state = useAppStore.getState();
      // Saved, yes. Promoted, no.
      expect(state.scenarios.map((entry) => entry.name)).toEqual(["Proposed week"]);
      expect(state.baseline.params.prices.coffee).toBe(5.6);
      expect(state.pendingApprovals).toHaveLength(1);
      expect(state.pendingApprovals[0]).toMatchObject({
        kind: "set_baseline",
        scenarioName: "Proposed week",
        source: "tool",
      });
    });

    it("shows up in get_cafe_context until it is answered", async () => {
      await call("set_parameters", { patch: { prices: { coffee: 5.8 } } });
      await call("save_scenario", { name: "Proposed week", setAsBaseline: true });

      const context = expectOk(await call("get_cafe_context"));
      const pending = context.pendingApprovals as Record<string, string>[];
      expect(pending).toHaveLength(1);
      expect(pending[0].status).toBe("awaiting_owner_approval");
    });

    it("changes the baseline only once the owner approves", async () => {
      await call("set_parameters", { patch: { prices: { coffee: 5.8 } } });
      const data = expectOk(
        await call("save_scenario", { name: "Proposed week", setAsBaseline: true }),
      );
      const approvalId = (data.baselineChange as Record<string, string>).approvalId;

      const result = useAppStore.getState().approveRequest(approvalId);
      expect(result.ok).toBe(true);

      const state = useAppStore.getState();
      expect(state.baseline.params.prices.coffee).toBe(5.8);
      expect(state.baseline.name).toBe("Proposed week");
      expect(state.pendingApprovals).toEqual([]);
      expect(state.activity[0]).toMatchObject({ operation: "approveRequest", source: "ui" });
      expect(state.activity[0].summary).toMatch(/Owner approved/);
    });

    it("declining removes the request and leaves the baseline where it was", async () => {
      await call("set_parameters", { patch: { prices: { coffee: 5.8 } } });
      const data = expectOk(
        await call("save_scenario", { name: "Proposed week", setAsBaseline: true }),
      );
      const approvalId = (data.baselineChange as Record<string, string>).approvalId;

      expect(useAppStore.getState().declineRequest(approvalId).ok).toBe(true);
      const state = useAppStore.getState();
      expect(state.pendingApprovals).toEqual([]);
      expect(state.baseline.params.prices.coffee).toBe(5.6);
      // The candidate itself is still in the library; only the promotion was refused.
      expect(state.scenarios.map((entry) => entry.name)).toEqual(["Proposed week"]);
      expect(state.activity[0]).toMatchObject({ operation: "declineRequest", source: "ui" });
    });

    it("refuses an approval id that means nothing", () => {
      expect(useAppStore.getState().approveRequest("nope").ok).toBe(false);
      expect(useAppStore.getState().declineRequest("nope").ok).toBe(false);
    });
  });
});

/* ------------------------------------------------------------------ *
 * compare_scenarios
 * ------------------------------------------------------------------ */

describe("compare_scenarios", () => {
  beforeEach(async () => {
    await call("set_parameters", { patch: { prices: { coffee: 5.8 } } });
    await call("save_scenario", { name: "Coffee up 20c" });
  });

  it("weighs candidates against the baseline and recommends one", async () => {
    const saved = useAppStore.getState().scenarios[0].id;
    const data = expectOk(
      await call("compare_scenarios", { scenarioIds: [saved, "baseline"], against: "baseline" }),
    );

    expect((data.reference as { scenarioId: string }).scenarioId).toBe("baseline");
    const candidates = data.candidates as Record<string, unknown>[];
    expect(candidates).toHaveLength(2);

    const deltas = candidates[0].deltas as Record<string, unknown>[];
    expect(Object.keys(deltas[0])).toEqual([
      "metric",
      "label",
      "unit",
      "reference",
      "candidate",
      "delta",
      "deltaPercent",
      "direction",
    ]);
    // The engine's own sentence is dropped: the trimmed delta is for arithmetic,
    // `tradeoffs` is for words.
    expect(deltas[0]).not.toHaveProperty("sentence");
    expect(Array.isArray(candidates[0].tradeoffs)).toBe(true);
    expect(typeof data.recommendation).toBe("string");
  });

  it("does not compare a custom-run cache entry against configured results", async () => {
    reset();
    await call("run_simulation", { scenarioId: "draft", runs: 3, seed: 7 });

    const data = expectOk(
      await call("compare_scenarios", {
        scenarioIds: ["baseline", "draft"],
        against: "baseline",
      }),
    );
    const reference = data.reference as { summary: Record<string, unknown> };
    const candidates = data.candidates as Array<{
      scenarioId: string;
      summary: Record<string, unknown>;
    }>;
    const draft = candidates.find((candidate) => candidate.scenarioId === "draft");
    const state = useAppStore.getState();

    expect(data).toMatchObject(state.runConfig);
    expect(state.results.baseline).toMatchObject(state.runConfig);
    expect(state.results.draft).toMatchObject(state.runConfig);
    expect(draft?.summary).toEqual(reference.summary);
  });

  it("logs the comparison and names what was compared", async () => {
    const saved = useAppStore.getState().scenarios[0].id;
    await call("compare_scenarios", { scenarioIds: [saved, "draft"] });
    const entry = useAppStore.getState().activity[0];
    expect(entry).toMatchObject({ operation: "compareScenarios", source: "tool" });
    expect(entry.details).toContain("Coffee up 20c");
  });

  it("changes nothing about the café", async () => {
    const before = cafeState(useAppStore.getState());
    await call("compare_scenarios", { scenarioIds: ["draft", "baseline"] });
    expect(cafeState(useAppStore.getState())).toEqual(before);
  });

  it("refuses fewer than two or more than six scenarios", async () => {
    expectError(await call("compare_scenarios", { scenarioIds: ["draft"] }), "INVALID_INPUT");
    expectError(
      await call("compare_scenarios", {
        scenarioIds: ["a", "b", "c", "d", "e", "f", "g"],
      }),
      "INVALID_INPUT",
    );
  });

  it("refuses a reference that does not exist", async () => {
    const error = expectError(
      await call("compare_scenarios", { scenarioIds: ["draft", "baseline"], against: "nope" }),
      "NOT_FOUND",
    );
    expect(error.message).toContain("nope");
  });
});

/* ------------------------------------------------------------------ *
 * Nothing ever throws
 * ------------------------------------------------------------------ */

describe("failure containment", () => {
  const original = useAppStore.getState().setParameters;
  afterEach(() => {
    useAppStore.setState({ setParameters: original });
  });

  it("turns an exploding store action into a structured INTERNAL error", async () => {
    useAppStore.setState({
      setParameters: () => {
        throw new Error("the engine caught fire");
      },
    });

    const result = await call("set_parameters", { patch: { prices: { coffee: 5.8 } } });
    const error = expectError(result, "INTERNAL");
    expect(error.message).toContain("the engine caught fire");
  });

  it("never rejects, whatever it is handed", async () => {
    const rubbish: unknown[] = [undefined, null, 42, "patch", [], { patch: null }, { patch: [] }];
    for (const tool of TOOL_DEFINITIONS) {
      for (const input of rubbish) {
        const result = await tool.execute(input, store);
        expect(typeof result.ok).toBe("boolean");
      }
    }
  });
});
