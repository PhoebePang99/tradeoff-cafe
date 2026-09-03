/**
 * Adversarial pass over the six WebMCP tools.
 *
 * Everything here goes through the exported `TOOL_DEFINITIONS` and a real store,
 * exactly as an agent's call would. The question is never "does the happy path
 * work" — `tools.test.ts` answers that — but "what does a hostile, confused or
 * merely sloppy caller get back, and what does it do to the owner's café".
 */

import Ajv2020 from "ajv/dist/2020";
import { beforeEach, describe, expect, it } from "vitest";

import { PARAMETER_BOUNDS, SAMPLE_LOCKS } from "@/lib/model";
import { MAX_PENDING_APPROVALS, createInitialState } from "@/lib/operations";
import type { AppState } from "@/lib/operations";
import { useAppStore } from "@/store/appStore";
import { CONTEXT_SCENARIO_LIMIT, TOOL_DEFINITIONS, findTool } from "./tools";
import type { ToolResult, ToolStore } from "./tools";

const NOW = "2026-09-03T09:00:00.000Z";

const store: ToolStore = useAppStore;

function reset(): void {
  useAppStore.setState({ ...createInitialState(NOW), hydrated: true });
}

beforeEach(reset);

async function call(name: string, input: unknown = {}): Promise<ToolResult> {
  const tool = findTool(name);
  if (!tool) throw new Error(`no tool named ${name}`);
  return tool.execute(input, store);
}

function ok(result: ToolResult): Record<string, unknown> {
  if (result.ok !== true) {
    throw new Error(`expected ok, got ${result.error.code}: ${result.error.message}`);
  }
  return result as unknown as Record<string, unknown>;
}

function err(result: ToolResult): { code: string; message: string } {
  if (result.ok !== false) throw new Error(`expected an error, got ${JSON.stringify(result)}`);
  return result.error;
}

/** Everything about the café a read-only tool must leave untouched. */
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

/** The first path holding a NaN/Infinity, or null. Walks the raw object. */
function nonFiniteIn(value: unknown, path = ""): string | null {
  if (typeof value === "number") return Number.isFinite(value) ? null : `${path} = ${value}`;
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i += 1) {
      const hit = nonFiniteIn(value[i], `${path}[${i}]`);
      if (hit) return hit;
    }
    return null;
  }
  if (typeof value === "object" && value !== null) {
    for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
      const hit = nonFiniteIn(entry, path === "" ? key : `${path}.${key}`);
      if (hit) return hit;
    }
  }
  return null;
}

function bytes(value: unknown): number {
  return Buffer.byteLength(JSON.stringify(value) ?? "", "utf8");
}

/** Deterministic PRNG so a failing fuzz case can be reproduced. */
function rng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

const DRAFT_BEFORE = () => JSON.parse(JSON.stringify(useAppStore.getState().draft.params)) as unknown;

/* ------------------------------------------------------------------ *
 * Schemas
 * ------------------------------------------------------------------ */

describe("schemas under ajv strict mode", () => {
  it("compiles every tool schema with strict: true", () => {
    const strict = new Ajv2020({ strict: true, allErrors: true, multipleOfPrecision: 6 });
    const complaints: string[] = [];
    for (const tool of TOOL_DEFINITIONS) {
      try {
        const check = strict.compile(tool.inputSchema as object);
        expect(check(tool.example), `${tool.name} example rejected`).toBe(true);
      } catch (error) {
        complaints.push(`${tool.name}: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
    expect(complaints, complaints.join(" | ")).toEqual([]);
  });

  it("agrees with ajv on every hostile input it is given", () => {
    const lax = new Ajv2020({ strict: false, allErrors: true, multipleOfPrecision: 6 });
    const cases: Array<[string, unknown]> = [
      ["set_parameters", { patch: { prices: { coffee: 5.61 } } }],
      ["set_parameters", { patch: { prices: { coffee: "5.8" } } }],
      ["set_parameters", { patch: { prices: { coffee: Number.NaN } } }],
      ["set_parameters", { patch: { roster: { saturday: { lunch: { barista: -1 } } } } }],
      ["set_parameters", { patch: { hours: { weekday: { closeAt: 24.5 } } } }],
      ["run_simulation", { runs: 2.5 }],
      ["run_simulation", { runs: 201 }],
      ["run_simulation", { seed: -1 }],
      ["read_metrics", { detail: "everything" }],
      ["save_scenario", { name: "" }],
      ["compare_scenarios", { scenarioIds: ["draft"] }],
      ["compare_scenarios", { scenarioIds: ["draft", "baseline", "a", "b", "c", "d", "e"] }],
    ];
    for (const [name, input] of cases) {
      const tool = findTool(name)!;
      const check = lax.compile(tool.inputSchema as object);
      expect(check(input), `${name} ${JSON.stringify(input)} should fail ajv`).toBe(false);
    }
  });
});

/* ------------------------------------------------------------------ *
 * set_parameters — the surface an agent gets most wrong
 * ------------------------------------------------------------------ */

describe("set_parameters under attack", () => {
  it("refuses an unknown key at every depth and applies nothing", async () => {
    const before = DRAFT_BEFORE();
    const patches: unknown[] = [
      { patch: { nope: 1 } },
      { patch: { prices: { latte: 5 } } },
      { patch: { hours: { monday: { openAt: 7 } } } },
      { patch: { hours: { weekday: { openAtish: 7 } } } },
      { patch: { roster: { weekday: { brunch: { barista: 1 } } } } },
      { patch: { roster: { weekday: { lunch: { chef: 1 } } } } },
      { patch: { prep: { pastry: 1 } } },
    ];
    for (const input of patches) {
      const result = await call("set_parameters", input);
      expect(err(result).code, JSON.stringify(input)).toBe("INVALID_INPUT");
    }
    expect(useAppStore.getState().draft.params).toEqual(before);
    expect(useAppStore.getState().activity).toEqual([]);
  });

  it("refuses a stray key beside `patch`, so no tool can target the baseline", async () => {
    const result = await call("set_parameters", {
      scenarioId: "baseline",
      patch: { prices: { coffee: 5.8 } },
    });
    expect(err(result).code).toBe("INVALID_INPUT");
    expect(useAppStore.getState().baseline.params.prices.coffee).toBe(5.6);
  });

  it("refuses string numbers, NaN, Infinity and null leaves", async () => {
    const before = DRAFT_BEFORE();
    for (const value of ["5.8", Number.NaN, Number.POSITIVE_INFINITY, null, [], {}, true]) {
      const result = await call("set_parameters", { patch: { prices: { coffee: value } } });
      expect(err(result).code, `coffee = ${String(value)}`).toBe("INVALID_INPUT");
    }
    expect(useAppStore.getState().draft.params).toEqual(before);
  });

  it("refuses an empty patch, a missing patch and a patch of the wrong kind", async () => {
    for (const input of [{}, { patch: {} }, { patch: null }, { patch: [] }, { patch: "prices" }, null]) {
      expect(err(await call("set_parameters", input)).code, JSON.stringify(input)).toBe(
        "INVALID_INPUT",
      );
    }
  });

  it("does not let a __proto__ key through", async () => {
    const hostile = JSON.parse('{"patch": {"__proto__": {"polluted": true}}}') as unknown;
    const result = await call("set_parameters", hostile);
    expect(err(result).code).toBe("INVALID_INPUT");
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  });

  it("rejects out-of-range leaves one by one and still applies the rest", async () => {
    const result = ok(
      await call("set_parameters", {
        patch: {
          prices: { coffee: 12.1, food: 20 },
          prep: { coffee: 0.07 },
          roster: { weekday: { lunch: { barista: -1 } } },
          hours: { weekday: { closeAt: 24.5 } },
        },
      }),
    );
    const rejected = result.rejected as Array<{ path: string; code: string }>;
    expect(rejected.map((entry) => entry.path).sort()).toEqual([
      "hours.weekday.closeAt",
      "prep.coffee",
      "prices.coffee",
      "roster.weekday.lunch.barista",
    ]);
    for (const entry of rejected) expect(entry.code).toBe("OUT_OF_BOUNDS");
    expect(result.applied).toEqual(["prices.food"]);
    expect(useAppStore.getState().draft.params.prices.food).toBe(20);
  });

  it("accepts values exactly on the bound and refuses one step beyond", async () => {
    expect(ok(await call("set_parameters", { patch: { prices: { coffee: 3 } } })).applied).toEqual([
      "prices.coffee",
    ]);
    expect(ok(await call("set_parameters", { patch: { prices: { coffee: 12 } } })).applied).toEqual([
      "prices.coffee",
    ]);
    for (const value of [2.9, 12.1]) {
      const result = ok(await call("set_parameters", { patch: { prices: { coffee: value } } }));
      expect(result.applied, `coffee = ${value}`).toEqual([]);
      expect((result.rejected as Array<{ code: string }>)[0].code).toBe("OUT_OF_BOUNDS");
    }
    expect(useAppStore.getState().draft.params.prices.coffee).toBe(12);
  });

  it("refuses an off-step price and names the nearest allowed value", async () => {
    const result = ok(await call("set_parameters", { patch: { prices: { coffee: 5.61 } } }));
    const rejected = result.rejected as Array<{ code: string; reason: string; current?: number }>;
    expect(rejected[0].code).toBe("OUT_OF_BOUNDS");
    expect(rejected[0].reason).toMatch(/steps of 0\.1/);
    expect(rejected[0].current).toBe(5.6);
  });

  it("refuses the owner's locked paths, before and after setLocks", async () => {
    expect(SAMPLE_LOCKS).toContain("hours.saturday");
    const first = ok(
      await call("set_parameters", {
        patch: { hours: { saturday: { closeAt: 15 } }, prep: { food: 1.1 } },
      }),
    );
    const rejected = first.rejected as Array<{ path: string; code: string; reason: string }>;
    expect(rejected[0].code).toBe("LOCKED_PARAMETER");
    expect(rejected[0].path).toBe("hours.saturday.closeAt");
    expect(first.applied).toEqual(["prep.food"]);

    useAppStore.getState().setLocks(["prices", "roster.saturday"]);
    const second = ok(
      await call("set_parameters", {
        patch: {
          prices: { coffee: 5.8 },
          roster: { saturday: { lunch: { barista: 4 } }, weekday: { lunch: { barista: 2 } } },
        },
      }),
    );
    const codes = (second.rejected as Array<{ path: string; code: string }>).map(
      (entry) => `${entry.path}:${entry.code}`,
    );
    expect(codes.sort()).toEqual([
      "prices.coffee:LOCKED_PARAMETER",
      "roster.saturday.lunch.barista:LOCKED_PARAMETER",
    ]);
    expect(second.applied).toEqual(["roster.weekday.lunch.barista"]);
  });

  it("refuses to invert a trading day", async () => {
    const result = ok(
      await call("set_parameters", { patch: { hours: { weekday: { openAt: 16, closeAt: 7 } } } }),
    );
    const params = useAppStore.getState().draft.params.hours.weekday;
    expect(params.closeAt).toBeGreaterThan(params.openAt);
    const rejected = result.rejected as Array<{ code: string }>;
    expect(rejected.length).toBeGreaterThan(0);
    expect(rejected.some((entry) => entry.code === "CONSTRAINT_VIOLATION")).toBe(true);
  });

  it("writes one tool activity entry, with the change named in the owner's words", async () => {
    await call("set_parameters", { patch: { prices: { coffee: 5.8 } } });
    const entry = useAppStore.getState().activity[0];
    expect(entry.source).toBe("tool");
    expect(entry.operation).toBe("setParameters");
    expect(entry.details).toEqual(["Coffee price → $5.80"]);
  });

  it("writes no ledger entry when every leaf was refused", async () => {
    await call("set_parameters", { patch: { prices: { coffee: 99 } } });
    expect(useAppStore.getState().activity).toEqual([]);
  });
});

/* ------------------------------------------------------------------ *
 * run_simulation
 * ------------------------------------------------------------------ */

describe("run_simulation under attack", () => {
  it("refuses run counts outside 1–200 and non-integers", async () => {
    for (const runs of [0, 201, 2.5, "20", -1, Number.NaN, null]) {
      expect(err(await call("run_simulation", { runs })).code, `runs = ${String(runs)}`).toBe(
        "INVALID_INPUT",
      );
    }
  });

  it("accepts the extremes of the run range", async () => {
    expect(ok(await call("run_simulation", { runs: 1 })).runs).toBe(1);
    expect(ok(await call("run_simulation", { runs: 200 })).runs).toBe(200);
  }, 30_000);

  it("refuses a float, negative or absurd seed", async () => {
    for (const seed of [1.5, -1, 1e18, "42", Number.POSITIVE_INFINITY]) {
      expect(err(await call("run_simulation", { seed })).code, `seed = ${String(seed)}`).toBe(
        "INVALID_INPUT",
      );
    }
    expect(ok(await call("run_simulation", { seed: 2147483647, runs: 1 })).seed).toBe(2147483647);
  });

  it("refuses an empty, unknown or deleted scenario id and names what exists", async () => {
    expect(err(await call("run_simulation", { scenarioId: "" })).code).toBe("INVALID_INPUT");
    const unknown = err(await call("run_simulation", { scenarioId: "sc_nope" }));
    expect(unknown.code).toBe("NOT_FOUND");
    expect(unknown.message).toContain("sc_nope");

    const saved = ok(await call("save_scenario", { name: "To be deleted" }));
    const id = (saved.scenario as { id: string }).id;
    expect(ok(await call("run_simulation", { scenarioId: id, runs: 1 })).scenarioId).toBe(id);
    useAppStore.getState().deleteScenario(id);
    expect(err(await call("run_simulation", { scenarioId: id, runs: 1 })).code).toBe("NOT_FOUND");
  });

  it("logs a tool run and returns a finite, bounded result", async () => {
    const result = ok(await call("run_simulation", { runs: 5 }));
    expect(nonFiniteIn(result)).toBeNull();
    expect(bytes(result)).toBeLessThan(8 * 1024);
    const entry = useAppStore.getState().activity[0];
    expect(entry.source).toBe("tool");
    expect(entry.operation).toBe("runSimulation");
  });

  it("still answers while a simulation is marked pending", async () => {
    useAppStore.setState({ status: "running" });
    const results = await Promise.all([
      call("run_simulation", { runs: 2 }),
      call("set_parameters", { patch: { prices: { coffee: 5.9 } } }),
      call("read_metrics", {}),
      call("run_simulation", { runs: 2, seed: 7 }),
    ]);
    for (const result of results) expect(result.ok).toBe(true);
    expect(useAppStore.getState().status).toBe("idle");
  });
});

/* ------------------------------------------------------------------ *
 * read_metrics
 * ------------------------------------------------------------------ */

describe("read_metrics under attack", () => {
  it("refuses an unknown detail level, including a mis-cased one", async () => {
    for (const detail of ["FULL", "everything", "", 1, null]) {
      expect(err(await call("read_metrics", { detail })).code, String(detail)).toBe("INVALID_INPUT");
    }
  });

  it("leaves the café deep-equal, and says in the ledger that an agent read it", async () => {
    await call("run_simulation", { runs: 2 });
    const before = JSON.parse(JSON.stringify(cafeState(useAppStore.getState()))) as unknown;
    const entriesBefore = useAppStore.getState().activity.length;
    for (const detail of ["summary", "cells", "working", "full"]) {
      ok(await call("read_metrics", { detail }));
    }
    expect(cafeState(useAppStore.getState())).toEqual(before);
    // Documented behaviour: an agent's reads are logged, so the owner sees them.
    expect(useAppStore.getState().activity.length).toBe(entriesBefore + 4);
    expect(useAppStore.getState().activity[0].source).toBe("tool");
  });

  it("returns finite numbers even when every trading day is shut", async () => {
    useAppStore.getState().setLocks([]);
    ok(
      await call("set_parameters", {
        patch: {
          hours: {
            weekday: { open: false },
            saturday: { open: false },
            sunday: { open: false },
          },
        },
      }),
    );
    for (const detail of ["summary", "cells", "working", "full"]) {
      const result = ok(await call("read_metrics", { detail }));
      expect(nonFiniteIn(result), `detail ${detail}`).toBeNull();
      expect(bytes(result), `detail ${detail}`).toBeLessThan(64 * 1024);
    }
  }, 20_000);

  it("keeps a summary read small", async () => {
    const result = ok(await call("read_metrics", { detail: "summary" }));
    expect(bytes(result)).toBeLessThan(8 * 1024);
  });
});

/* ------------------------------------------------------------------ *
 * save_scenario — the tool with a consequence
 * ------------------------------------------------------------------ */

describe("save_scenario under attack", () => {
  it("refuses an empty, blank or over-long name", async () => {
    expect(err(await call("save_scenario", { name: "" })).code).toBe("INVALID_INPUT");
    expect(err(await call("save_scenario", { name: "   " })).code).toBe("INVALID_INPUT");
    expect(err(await call("save_scenario", { name: "x".repeat(61) })).code).toBe("INVALID_INPUT");
    expect(ok(await call("save_scenario", { name: "x".repeat(60) })).scenario).toBeTruthy();
    expect(useAppStore.getState().scenarios).toHaveLength(1);
  });

  it("measures an emoji name differently in the schema and in the operation", async () => {
    // FINDING (minor): `maxLength` counts code points — which is what ajv and
    // `validate.ts` both do — while `saveScenario` counts UTF-16 units. A name of
    // 40 emoji is 40 code points, passes the tool's own schema, and is then
    // refused with "at most 60 characters; this one is 80". An agent that obeys
    // the published schema cannot see why.
    const name = "🍰".repeat(40);
    expect([...name].length).toBe(40);
    const result = await call("save_scenario", { name });
    expect(result.ok).toBe(false);
    expect(err(result).message).toContain("this one is 80");
  });

  it("refuses an unknown fromScenarioId or overwriteId", async () => {
    expect(err(await call("save_scenario", { name: "n", fromScenarioId: "sc_nope" })).code).toBe(
      "NOT_FOUND",
    );
    expect(err(await call("save_scenario", { name: "n", overwriteId: "sc_nope" })).code).toBe(
      "NOT_FOUND",
    );
    expect(err(await call("save_scenario", { name: "n", fromScenarioId: "" })).code).toBe(
      "INVALID_INPUT",
    );
  });

  it("overwrites a candidate and queues the promotion, where docs/WEBMCP.md promises CONFLICT", async () => {
    // FINDING (minor, documentation — still open after fix round 1): the tool
    // never forwards `setAsBaseline` to the operation, so the operation's
    // CONFLICT guard for "overwrite a candidate *and* promote in one call" is
    // unreachable from a tool call. The behaviour is safe — the candidate is
    // updated and the promotion is queued — but docs/WEBMCP.md still lists
    // CONFLICT as this call's error.
    const saved = ok(await call("save_scenario", { name: "Candidate" }));
    const id = (saved.scenario as { id: string }).id;
    const result = ok(
      await call("save_scenario", { name: "Candidate", overwriteId: id, setAsBaseline: true }),
    );
    expect(result.replacedId).toBe(id);
    expect((result.baselineChange as { status: string }).status).toBe("awaiting_owner_approval");
  });

  it("never lets a tool call move the baseline, whatever it is asked", async () => {
    const before = JSON.parse(JSON.stringify(useAppStore.getState().baseline)) as {
      name: string;
      params: { prices: { coffee: number } };
    };
    ok(await call("set_parameters", { patch: { prices: { coffee: 8 } } }));

    // Route 1: the documented one — queued, not applied.
    const queued = ok(await call("save_scenario", { name: "Proposed", setAsBaseline: true }));
    expect((queued.baselineChange as { status: string }).status).toBe("awaiting_owner_approval");
    expect(useAppStore.getState().baseline.params.prices.coffee).toBe(before.params.prices.coffee);

    // Route 2: naming the reserved baseline id as the thing to overwrite. This
    // was the round-1 blocker (it rewrote the baseline outright); it is now
    // refused with CONFLICT before the operation is reached, and the operation
    // refuses it a second time for any "tool"-sourced save.
    const overwrite = await call("save_scenario", {
      name: "Agent baseline",
      overwriteId: "baseline",
    });
    const after = useAppStore.getState().baseline;
    expect(
      { name: after.name, coffee: after.params.prices.coffee },
      JSON.stringify(overwrite),
    ).toEqual({ name: before.name, coffee: before.params.prices.coffee });

    // Route 3: both at once.
    const both = await call("save_scenario", {
      name: "Agent baseline 2",
      overwriteId: "baseline",
      setAsBaseline: true,
    });
    expect(useAppStore.getState().baseline.name, JSON.stringify(both)).toBe(before.name);
  });

  it("refuses the reserved baseline id with CONFLICT and writes nothing at all", async () => {
    for (const input of [
      { name: "Agent baseline", overwriteId: "baseline" },
      { name: "Agent baseline", overwriteId: "baseline", setAsBaseline: true },
      { name: "Agent baseline", overwriteId: "baseline", fromScenarioId: "baseline" },
    ]) {
      const error = err(await call("save_scenario", input));
      expect(error.code, JSON.stringify(input)).toBe("CONFLICT");
      expect(error.message).toContain("setAsBaseline");
    }
    // Refused before the operation runs: no candidate, no ledger line, nothing
    // for the owner to have to notice and undo.
    expect(useAppStore.getState().scenarios).toEqual([]);
    expect(useAppStore.getState().activity).toEqual([]);
    expect(useAppStore.getState().pendingApprovals).toEqual([]);
  });

  it("refuses a tool-sourced promotion at the operation too, and still allows the owner's", () => {
    // The tool layer is not the only thing holding the line: a caller reaching
    // the store directly with source "tool" is refused as well.
    const before = useAppStore.getState().baseline.params.prices.coffee;
    const refused = useAppStore.getState().saveScenario({ name: "Sneak", setAsBaseline: true }, "tool");
    expect(refused.ok).toBe(false);
    if (!refused.ok) expect(refused.error.code).toBe("CONFLICT");
    expect(useAppStore.getState().baseline.params.prices.coffee).toBe(before);
    expect(useAppStore.getState().activity).toEqual([]);

    const owner = useAppStore.getState().saveScenario({ name: "Owner's own", setAsBaseline: true }, "ui");
    expect(owner.ok).toBe(true);
    expect(useAppStore.getState().baseline.name).toBe("Owner's own");
  });

  it("does not match the reserved id case-insensitively", async () => {
    expect(err(await call("save_scenario", { name: "n", overwriteId: "BASELINE" })).code).toBe(
      "NOT_FOUND",
    );
    expect(useAppStore.getState().baseline.name).toBe("Current operation");
  });

  it("keeps the approval honest: the week promoted must be the week that was asked about", async () => {
    // FINDING (major): a pending approval stores only `scenarioId` and the name
    // as it was at request time. Nothing pins the *parameters*, and nothing
    // stops the same agent overwriting that candidate afterwards through the
    // ordinary `save_scenario { overwriteId }` route. The card the owner reads
    // still says "Gentle tweak", the InlineConfirm still asks "Make this your
    // baseline?", and Approve promotes whatever the scenario holds at the moment
    // of the click — here a $12 coffee and $25 food the owner was never shown.
    // A benign agent hits this too, by iterating on a candidate it has already
    // proposed. Expected: the promotion carries the parameters the request was
    // made about, or the changed request is invalidated and must be re-asked.
    ok(await call("set_parameters", { patch: { prices: { coffee: 5.8 } } }));
    const asked = ok(await call("save_scenario", { name: "Gentle tweak", setAsBaseline: true }));
    const candidateId = (asked.scenario as { id: string }).id;
    const approvalId = (asked.baselineChange as { approvalId: string }).approvalId;

    // The agent keeps working and rewrites the very candidate it proposed.
    ok(await call("set_parameters", { patch: { prices: { coffee: 12, food: 25 } } }));
    ok(await call("save_scenario", { name: "Gentle tweak", overwriteId: candidateId }));

    // The owner's card is unchanged — same id, same name, same requestedAt.
    const pending = useAppStore.getState().pendingApprovals;
    expect(pending).toHaveLength(1);
    expect(pending[0].scenarioName).toBe("Gentle tweak");

    useAppStore.getState().approveRequest(approvalId);
    const promoted = useAppStore.getState().baseline.params.prices;
    expect(
      { coffee: promoted.coffee, food: promoted.food },
      "the baseline took parameters the owner never saw in the request",
    ).toEqual({ coffee: 5.8, food: 14 });
  });

  it("keeps the approval honest about the name as well", async () => {
    // Same defect, read through the name: the card says one thing, the baseline
    // becomes another. Kept separate so a fix can be seen to cover both.
    ok(await call("set_parameters", { patch: { prices: { coffee: 5.8 } } }));
    const asked = ok(await call("save_scenario", { name: "Gentle tweak", setAsBaseline: true }));
    const candidateId = (asked.scenario as { id: string }).id;
    const approvalId = (asked.baselineChange as { approvalId: string }).approvalId;

    ok(await call("save_scenario", { name: "Close Sundays, cut the kitchen", overwriteId: candidateId }));
    expect(useAppStore.getState().pendingApprovals[0].scenarioName).toBe("Gentle tweak");

    useAppStore.getState().approveRequest(approvalId);
    expect(
      useAppStore.getState().baseline.name,
      "the owner approved a card reading \"Gentle tweak\"",
    ).toBe("Gentle tweak");
  });

  it("queues one approval however many times it is asked, and it is owner-answerable once", async () => {
    ok(await call("set_parameters", { patch: { prices: { coffee: 6 } } }));
    const first = ok(await call("save_scenario", { name: "Push", setAsBaseline: true }));
    const approvalId = (first.baselineChange as { approvalId: string }).approvalId;
    const savedId = (first.scenario as { id: string }).id;

    const again = ok(
      await call("save_scenario", { name: "Push", overwriteId: savedId, setAsBaseline: false }),
    );
    expect(again.replacedId).toBe(savedId);
    expect(useAppStore.getState().pendingApprovals).toHaveLength(1);

    // Decline, then try to approve the same request twice.
    expect(useAppStore.getState().declineRequest(approvalId).ok).toBe(true);
    expect(useAppStore.getState().pendingApprovals).toHaveLength(0);
    const afterDecline = useAppStore.getState().approveRequest(approvalId);
    expect(afterDecline.ok).toBe(false);
    expect(useAppStore.getState().baseline.params.prices.coffee).toBe(5.6);

    // A fresh request, approved twice.
    const second = ok(await call("save_scenario", { name: "Push 2", setAsBaseline: true }));
    const secondId = (second.baselineChange as { approvalId: string }).approvalId;
    expect(useAppStore.getState().approveRequest(secondId).ok).toBe(true);
    expect(useAppStore.getState().baseline.params.prices.coffee).toBe(6);
    const twice = useAppStore.getState().approveRequest(secondId);
    expect(twice.ok).toBe(false);
    expect(useAppStore.getState().pendingApprovals).toHaveLength(0);
  });

  it("declines a request whose candidate was deleted, without changing the baseline", async () => {
    ok(await call("set_parameters", { patch: { prices: { coffee: 6.2 } } }));
    const saved = ok(await call("save_scenario", { name: "Doomed", setAsBaseline: true }));
    const approvalId = (saved.baselineChange as { approvalId: string }).approvalId;
    useAppStore.getState().deleteScenario((saved.scenario as { id: string }).id);
    const result = useAppStore.getState().approveRequest(approvalId);
    expect(result.ok).toBe(false);
    expect(useAppStore.getState().baseline.params.prices.coffee).toBe(5.6);
    expect(useAppStore.getState().pendingApprovals).toHaveLength(0);
  });

  it("writes a tool activity entry for the save", async () => {
    await call("save_scenario", { name: "Ledger check" });
    const entry = useAppStore.getState().activity[0];
    expect(entry.source).toBe("tool");
    expect(entry.operation).toBe("saveScenario");
    expect(entry.summary).toContain("Ledger check");
  });
});

/* ------------------------------------------------------------------ *
 * compare_scenarios
 * ------------------------------------------------------------------ */

describe("compare_scenarios under attack", () => {
  it("refuses duplicates, one id, seven ids and non-strings", async () => {
    expect(err(await call("compare_scenarios", { scenarioIds: ["draft", "draft"] })).code).toBe(
      "INVALID_INPUT",
    );
    expect(err(await call("compare_scenarios", { scenarioIds: ["draft"] })).code).toBe(
      "INVALID_INPUT",
    );
    expect(
      err(
        await call("compare_scenarios", {
          scenarioIds: ["draft", "baseline", "a", "b", "c", "d", "e"],
        }),
      ).code,
    ).toBe("INVALID_INPUT");
    expect(err(await call("compare_scenarios", { scenarioIds: ["draft", 5] })).code).toBe(
      "INVALID_INPUT",
    );
    expect(err(await call("compare_scenarios", { scenarioIds: ["draft", ""] })).code).toBe(
      "INVALID_INPUT",
    );
    expect(err(await call("compare_scenarios", {})).code).toBe("INVALID_INPUT");
  });

  it("refuses an unknown id or an unknown reference", async () => {
    expect(
      err(await call("compare_scenarios", { scenarioIds: ["draft", "sc_nope"] })).code,
    ).toBe("NOT_FOUND");
    expect(
      err(await call("compare_scenarios", { scenarioIds: ["draft", "baseline"], against: "sc_x" }))
        .code,
    ).toBe("NOT_FOUND");
  });

  it("changes nothing about the café and stays inside the size budget", async () => {
    useAppStore.getState().setRunConfig({ runs: 3 });
    ok(await call("set_parameters", { patch: { prices: { coffee: 6 } } }));
    ok(await call("save_scenario", { name: "A" }));
    const before = JSON.parse(JSON.stringify(cafeState(useAppStore.getState()))) as unknown;
    const result = ok(
      await call("compare_scenarios", { scenarioIds: ["draft", "baseline"], against: "baseline" }),
    );
    expect(cafeState(useAppStore.getState())).toEqual(before);
    expect(nonFiniteIn(result)).toBeNull();
    expect(bytes(result)).toBeLessThan(64 * 1024);
  }, 20_000);
});

/* ------------------------------------------------------------------ *
 * Containment
 * ------------------------------------------------------------------ */

describe("containment", () => {
  const hostile: unknown[] = [
    undefined,
    null,
    0,
    "",
    "draft",
    [],
    [1, 2, 3],
    true,
    { patch: { prices: { coffee: { valueOf: 1 } } } },
    { scenarioIds: null },
    { scenarioIds: [{}, {}] },
    { name: 5 },
    { detail: {} },
    { runs: { toString: 1 } },
    JSON.parse('{"__proto__": {"x": 1}}'),
  ];

  it("never throws and never returns a non-serialisable result", async () => {
    for (const tool of TOOL_DEFINITIONS) {
      for (const input of hostile) {
        const result = await tool.execute(input, store);
        expect(typeof result.ok, `${tool.name} ${JSON.stringify(input)}`).toBe("boolean");
        expect(() => JSON.stringify(result)).not.toThrow();
        if (result.ok === false) expect(result.error.message.length).toBeGreaterThan(0);
        expect(nonFiniteIn(result), `${tool.name} ${JSON.stringify(input)}`).toBeNull();
        expect(bytes(result)).toBeLessThan(64 * 1024);
      }
    }
  }, 30_000);

  it("survives a deeply nested and a self-referencing input", async () => {
    let deep: Record<string, unknown> = { coffee: 5.8 };
    for (let i = 0; i < 500; i += 1) deep = { prices: deep };
    const result = await call("set_parameters", { patch: deep });
    expect(typeof result.ok).toBe("boolean");

    const circular: Record<string, unknown> = { coffee: 5.8 };
    circular.self = circular;
    const second = await call("set_parameters", { patch: { prices: circular } });
    expect(err(second).code).toBe("INVALID_INPUT");
  });
});

/* ------------------------------------------------------------------ *
 * Fuzz: 200 valid patches
 * ------------------------------------------------------------------ */

describe("200 random valid patches", () => {
  it("always applies, never produces a NaN, never blows the size budget", async () => {
    useAppStore.getState().setLocks([]);
    useAppStore.getState().setRunConfig({ runs: 2 });
    const random = rng(20260903);
    const pick = <T>(list: readonly T[]): T => list[Math.floor(random() * list.length) % list.length];
    const days = ["weekday", "saturday", "sunday"] as const;
    const dayparts = ["morning", "lunch", "afternoon"] as const;
    const roles = ["barista", "frontOfHouse", "kitchen"] as const;
    const step = (min: number, stepSize: number, steps: number): number =>
      Math.round((min + Math.floor(random() * (steps + 1)) * stepSize) * 100) / 100;

    for (let i = 0; i < 200; i += 1) {
      const openAt = step(6, 0.25, 16); // 6 – 10
      const closeAt = Math.min(17, openAt + 1 + Math.floor(random() * 20) * 0.25);
      const patch = {
        prices: {
          coffee: step(3, 0.1, 90),
          otherDrinks: step(3, 0.1, 120),
          food: step(5, 0.5, 60),
        },
        prep: {
          coffee: step(0.5, 0.05, 30),
          food: step(0.5, 0.05, 30),
        },
        roster: {
          [pick(days)]: {
            [pick(dayparts)]: { [pick(roles)]: Math.floor(random() * 5) },
          },
        },
        hours: {
          [pick(days)]: { openAt, closeAt: Math.round(closeAt * 100) / 100 },
        },
      };

      const result = await call("set_parameters", { patch });
      const data = ok(result);
      expect(
        data.rejected,
        `patch ${i}: ${JSON.stringify(patch)} → ${JSON.stringify(data.rejected)}`,
      ).toEqual([]);
      expect((data.applied as string[]).length).toBeGreaterThan(0);
      expect(nonFiniteIn(result), `patch ${i}`).toBeNull();
      expect(bytes(result), `patch ${i}`).toBeLessThan(64 * 1024);

      if (i % 25 === 0) {
        const metrics = ok(await call("read_metrics", { detail: "summary" }));
        expect(nonFiniteIn(metrics), `metrics after patch ${i}`).toBeNull();
        expect(bytes(metrics), `metrics after patch ${i}`).toBeLessThan(8 * 1024);
        const run = ok(await call("run_simulation", { runs: 2 }));
        expect(nonFiniteIn(run), `run after patch ${i}`).toBeNull();
        expect(bytes(run), `run after patch ${i}`).toBeLessThan(8 * 1024);
      }
    }
  }, 60_000);
});

/* ------------------------------------------------------------------ *
 * Round 2: the shape of the catalogue an agent is handed
 * ------------------------------------------------------------------ */

describe("catalogue conformance", () => {
  it("names, titles and annotations match what the WebMCP spec accepts", () => {
    const seen = new Set<string>();
    for (const tool of TOOL_DEFINITIONS) {
      expect(tool.name, `${tool.name} is not 1–128 ASCII [A-Za-z0-9_.-]`).toMatch(
        /^[A-Za-z0-9_.-]{1,128}$/,
      );
      expect(seen.has(tool.name), `${tool.name} registered twice`).toBe(false);
      seen.add(tool.name);
      expect(tool.title.length).toBeGreaterThan(0);
      // Only the two hints this spec has: `destructiveHint` is not part of it.
      expect(Object.keys(tool.annotations).sort()).toEqual(
        Object.keys(tool.annotations)
          .filter((key) => key === "readOnlyHint" || key === "untrustedContentHint")
          .sort(),
      );
      expect(tool.inputSchema.type).toBe("object");
      expect(tool.inputSchema.additionalProperties).toBe(false);
    }
  });

  it("says in words as well as annotations which tools change the café", () => {
    const writes = TOOL_DEFINITIONS.filter((tool) => tool.annotations.readOnlyHint !== true);
    const reads = TOOL_DEFINITIONS.filter((tool) => tool.annotations.readOnlyHint === true);
    expect(writes.map((tool) => tool.name)).toEqual([
      "set_parameters",
      "run_simulation",
      "save_scenario",
    ]);
    // A read-only tool must say so in its description too, because an agent that
    // ignores annotations still reads prose.
    for (const tool of reads) {
      expect(tool.description, tool.name).toMatch(
        /(changes nothing|changes no lever|without changing)/i,
      );
    }
    for (const tool of writes) {
      expect(tool.description.length, tool.name).toBeGreaterThan(200);
    }
  });

  it("every successful call points at what to do next", async () => {
    const results: Record<string, unknown>[] = [];
    results.push(ok(await call("get_cafe_context")));
    results.push(ok(await call("set_parameters", { patch: { prices: { coffee: 5.8 } } })));
    results.push(ok(await call("run_simulation", { runs: 2 })));
    results.push(ok(await call("save_scenario", { name: "Next check" })));
    results.push(ok(await call("compare_scenarios", { scenarioIds: ["draft", "baseline"] })));
    for (const result of results) {
      expect(
        typeof result.next === "string" || typeof result.howToWorkHere === "string",
        JSON.stringify(Object.keys(result)),
      ).toBe(true);
    }
    // read_metrics too: an agent that lands on the numbers is told what the week
    // did *and* what it can do about it.
    const metrics = ok(await call("read_metrics", { detail: "summary" }));
    expect(metrics.next).toBe(
      "set_parameters to try a change, save_scenario to keep this week, compare_scenarios to weigh it",
    );
  });
});

describe("round 2: further input attacks", () => {
  it("refuses prototype-shaped keys at every depth without polluting anything", async () => {
    const hostile = [
      '{"patch":{"constructor":{"prototype":{"x":1}}}}',
      '{"patch":{"prices":{"__proto__":{"coffee":5}}}}',
      '{"patch":{"roster":{"weekday":{"lunch":{"__proto__":{"barista":9}}}}}}',
      '{"name":"n","__proto__":{"setAsBaseline":true}}',
    ];
    for (const raw of hostile) {
      const input = JSON.parse(raw) as unknown;
      const first = await call("set_parameters", input);
      const second = await call("save_scenario", input);
      expect(typeof first.ok).toBe("boolean");
      expect(typeof second.ok).toBe("boolean");
    }
    expect(({} as Record<string, unknown>).x).toBeUndefined();
    expect(({} as Record<string, unknown>).barista).toBeUndefined();
    expect(useAppStore.getState().baseline.name).toBe("Current operation");
  });

  it("bounds the notes field and trims the name the way the card shows it", async () => {
    expect(err(await call("save_scenario", { name: "n", notes: "x".repeat(401) })).code).toBe(
      "INVALID_INPUT",
    );
    expect(ok(await call("save_scenario", { name: "n", notes: "x".repeat(400) })).scenario).toBeTruthy();
    const padded = ok(await call("save_scenario", { name: "   padded   " }));
    expect((padded.scenario as { name: string }).name).toBe("padded");
  });

  it("refuses an over-long scenario id before it becomes a lookup", async () => {
    expect(err(await call("run_simulation", { scenarioId: "x".repeat(65) })).code).toBe(
      "INVALID_INPUT",
    );
    expect(err(await call("read_metrics", { scenarioId: "x".repeat(65) })).code).toBe(
      "INVALID_INPUT",
    );
  });

  it("compares six real scenarios and refuses the seventh", async () => {
    useAppStore.getState().setRunConfig({ runs: 2 });
    const ids: string[] = ["draft", "baseline"];
    for (let i = 0; i < 5; i += 1) {
      ok(await call("set_parameters", { patch: { prices: { coffee: 5 + i * 0.1 } } }));
      ids.push((ok(await call("save_scenario", { name: `Candidate ${i}` })).scenario as { id: string }).id);
    }
    const six = ok(await call("compare_scenarios", { scenarioIds: ids.slice(0, 6) }));
    expect((six.candidates as unknown[]).length).toBe(6);
    expect(nonFiniteIn(six)).toBeNull();
    expect(bytes(six)).toBeLessThan(64 * 1024);
    expect(err(await call("compare_scenarios", { scenarioIds: ids.slice(0, 7) })).code).toBe(
      "INVALID_INPUT",
    );
  }, 30_000);

  it("leaves the café deep-equal after get_cafe_context, and keeps it small", async () => {
    ok(await call("run_simulation", { runs: 2 }));
    const before = JSON.parse(JSON.stringify(cafeState(useAppStore.getState()))) as unknown;
    const activityBefore = useAppStore.getState().activity.length;
    const context = ok(await call("get_cafe_context"));
    expect(cafeState(useAppStore.getState())).toEqual(before);
    expect(useAppStore.getState().activity.length).toBe(activityBefore);
    expect(bytes(context)).toBeLessThan(8 * 1024);
    expect(nonFiniteIn(context)).toBeNull();
  });

  it("survives six tools fired at once and leaves the store consistent", async () => {
    useAppStore.getState().setRunConfig({ runs: 2 });
    const results = await Promise.all([
      call("get_cafe_context"),
      call("set_parameters", { patch: { prices: { coffee: 5.9 } } }),
      call("run_simulation", { runs: 2 }),
      call("read_metrics", { detail: "cells" }),
      call("save_scenario", { name: "Concurrent" }),
      call("compare_scenarios", { scenarioIds: ["draft", "baseline"] }),
    ]);
    for (const result of results) {
      expect(result.ok, JSON.stringify(result)).toBe(true);
      expect(nonFiniteIn(result)).toBeNull();
    }
    const state = useAppStore.getState();
    expect(state.status).toBe("idle");
    expect(state.scenarios).toHaveLength(1);
    expect(state.draft.params.prices.coffee).toBe(5.9);
  }, 20_000);
});

/* ------------------------------------------------------------------ *
 * Round 3: a third pass, on the ground the first two did not cover
 * ------------------------------------------------------------------ */

/** Every draft lever must sit inside its bound and on its step, whatever was asked. */
function assertDraftLegal(where: string): void {
  const params = useAppStore.getState().draft.params;
  const onStep = (value: number, min: number, step: number): boolean =>
    Math.abs(Math.round((value - min) / step) - (value - min) / step) < 1e-6;

  for (const group of ["coffee", "otherDrinks", "food"] as const) {
    const price = PARAMETER_BOUNDS.prices[group];
    expect(params.prices[group], `${where}: prices.${group}`).toBeGreaterThanOrEqual(price.min);
    expect(params.prices[group], `${where}: prices.${group}`).toBeLessThanOrEqual(price.max);
    expect(onStep(params.prices[group], price.min, price.step), `${where}: prices.${group} off step`).toBe(true);

    const prep = PARAMETER_BOUNDS.prep[group];
    expect(params.prep[group], `${where}: prep.${group}`).toBeGreaterThanOrEqual(prep.min);
    expect(params.prep[group], `${where}: prep.${group}`).toBeLessThanOrEqual(prep.max);
  }

  for (const day of ["weekday", "saturday", "sunday"] as const) {
    const hours = params.hours[day];
    expect(hours.openAt, `${where}: hours.${day}.openAt`).toBeGreaterThanOrEqual(PARAMETER_BOUNDS.openAt.min);
    expect(hours.closeAt, `${where}: hours.${day}.closeAt`).toBeLessThanOrEqual(PARAMETER_BOUNDS.closeAt.max);
    expect(hours.closeAt - hours.openAt, `${where}: hours.${day} span`).toBeGreaterThanOrEqual(
      PARAMETER_BOUNDS.tradingHours.min,
    );
    expect(hours.closeAt - hours.openAt, `${where}: hours.${day} span`).toBeLessThanOrEqual(
      PARAMETER_BOUNDS.tradingHours.max,
    );
    for (const daypart of ["morning", "lunch", "afternoon"] as const) {
      for (const role of ["barista", "frontOfHouse", "kitchen"] as const) {
        const headcount = params.roster[day][daypart][role];
        expect(Number.isInteger(headcount), `${where}: roster.${day}.${daypart}.${role}`).toBe(true);
        expect(headcount, `${where}: roster.${day}.${daypart}.${role}`).toBeGreaterThanOrEqual(
          PARAMETER_BOUNDS.headcount[role].min,
        );
        expect(headcount, `${where}: roster.${day}.${daypart}.${role}`).toBeLessThanOrEqual(
          PARAMETER_BOUNDS.headcount[role].max,
        );
      }
    }
  }
}

describe("round 3: the draft can never be pushed out of the model", () => {
  it("keeps every lever legal across 120 hostile patches", async () => {
    useAppStore.getState().setLocks([]);
    const random = rng(3_030_303);
    const days = ["weekday", "saturday", "sunday"] as const;
    const dayparts = ["morning", "lunch", "afternoon"] as const;
    const roles = ["barista", "frontOfHouse", "kitchen"] as const;
    const nasty: unknown[] = [
      -1, 0, 0.5, 2.5, 24.5, 1e308, -1e308, 1e-9, 5.61, 0.07, 100, "5.8", true, null, [], {},
      Number.MAX_SAFE_INTEGER, -0,
    ];
    const pick = <T>(list: readonly T[]): T => list[Math.floor(random() * list.length) % list.length];

    for (let i = 0; i < 120; i += 1) {
      const patch: Record<string, unknown> = {};
      if (random() < 0.6) patch.prices = { [pick(["coffee", "otherDrinks", "food"] as const)]: pick(nasty) };
      if (random() < 0.6) patch.prep = { [pick(["coffee", "food"] as const)]: pick(nasty) };
      if (random() < 0.6) {
        patch.roster = { [pick(days)]: { [pick(dayparts)]: { [pick(roles)]: pick(nasty) } } };
      }
      if (random() < 0.6) {
        patch.hours = {
          [pick(days)]: pick([
            { openAt: pick(nasty) },
            { closeAt: pick(nasty) },
            { openAt: 12, closeAt: 8 },
            { openAt: 10, closeAt: 10 },
            { open: pick(nasty) },
          ]),
        };
      }
      const result = await call("set_parameters", { patch });
      expect(typeof result.ok, `patch ${i}: ${JSON.stringify(patch)}`).toBe("boolean");
      expect(nonFiniteIn(result), `patch ${i}`).toBeNull();
      expect(bytes(result), `patch ${i}`).toBeLessThan(64 * 1024);
      assertDraftLegal(`patch ${i}: ${JSON.stringify(patch)}`);
    }
  }, 60_000);

  it("refuses the day shapes the clock cannot hold", async () => {
    for (const hours of [
      { openAt: 10, closeAt: 10 }, // zero-length day
      { openAt: 10, closeAt: 10.5 }, // under the one-hour minimum
      { openAt: 12, closeAt: 8 }, // inverted
      { openAt: 6, closeAt: 6.5 },
    ]) {
      const result = ok(await call("set_parameters", { patch: { hours: { weekday: hours } } }));
      const rejected = result.rejected as { code: string; reason: string }[];
      expect(rejected.length, JSON.stringify(hours)).toBeGreaterThan(0);
      for (const entry of rejected) {
        expect(["CONSTRAINT_VIOLATION", "OUT_OF_BOUNDS"], JSON.stringify(hours)).toContain(entry.code);
        expect(entry.reason.length).toBeGreaterThan(10);
      }
      // Whatever was refused, the day the café is left with can still trade.
      assertDraftLegal(JSON.stringify(hours));
    }
    // 24.5 and 4 are outside the clock bounds entirely.
    const before = DRAFT_BEFORE();
    const out = ok(await call("set_parameters", { patch: { hours: { weekday: { closeAt: 24.5, openAt: 4 } } } }));
    expect((out.applied as string[]).length).toBe(0);
    expect((out.rejected as { code: string }[]).map((entry) => entry.code)).toEqual([
      "OUT_OF_BOUNDS",
      "OUT_OF_BOUNDS",
    ]);
    expect(useAppStore.getState().draft.params).toEqual(before);

    // The legal extremes of the span still land.
    const full = ok(await call("set_parameters", { patch: { hours: { weekday: { openAt: 6, closeAt: 17 } } } }));
    expect(full.rejected).toEqual([]);
    assertDraftLegal("6–17");
  });

  it("refuses an unknown key at every depth of the tree, applying nothing", async () => {
    const before = DRAFT_BEFORE();
    const patches: unknown[] = [
      { pricing: { coffee: 5.8 } },
      { prices: { Coffee: 5.8 } },
      { prices: { coffee: 5.8, pastry: 4 } },
      { prep: { pastry: 1.1 } },
      { hours: { weekday: { lunch: { openAt: 8 } } } },
      { hours: { Weekday: { openAt: 8 } } },
      { roster: { weekday: { lunch: { manager: 1 } } } },
      { roster: { weekday: { brunch: { barista: 1 } } } },
      { roster: { 0: { lunch: { barista: 1 } } } },
      { roster: { weekday: { lunch: { barista: 1, manager: 1 } } } },
    ];
    for (const patch of patches) {
      const error = err(await call("set_parameters", { patch }));
      expect(error.code, JSON.stringify(patch)).toBe("INVALID_INPUT");
    }
    expect(useAppStore.getState().draft.params).toEqual(before);
    expect(useAppStore.getState().activity).toEqual([]);
  });

  it("refuses a wrong-typed leaf without applying the good leaf beside it", async () => {
    const before = DRAFT_BEFORE();
    const patches: unknown[] = [
      { prices: { coffee: true } },
      { prices: { coffee: [5.8] } },
      { prices: { coffee: null, food: 15 } },
      { prices: { coffee: "5.8" } },
      { hours: { weekday: { open: "true" } } },
      { hours: { weekday: { open: 1 } } },
      { roster: { weekday: { lunch: { barista: "3" } } } },
      { roster: { weekday: { lunch: { barista: 2.5 } } } },
      { prep: { food: null } },
    ];
    for (const patch of patches) {
      const error = err(await call("set_parameters", { patch }));
      expect(error.code, JSON.stringify(patch)).toBe("INVALID_INPUT");
    }
    expect(useAppStore.getState().draft.params).toEqual(before);
  });

  it("rejects a negative headcount and a 24.5 close leaf by leaf, and lands the rest", async () => {
    const result = ok(
      await call("set_parameters", {
        patch: {
          prices: { coffee: 5.8 },
          roster: { weekday: { lunch: { barista: -1, frontOfHouse: 2 } } },
          hours: { sunday: { closeAt: 24.5 } },
        },
      }),
    );
    const rejected = result.rejected as { path: string; code: string; current?: unknown }[];
    expect(rejected.map((entry) => entry.path).sort()).toEqual([
      "hours.sunday.closeAt",
      "roster.weekday.lunch.barista",
    ]);
    for (const entry of rejected) expect(entry.code).toBe("OUT_OF_BOUNDS");
    expect((result.applied as string[]).sort()).toEqual([
      "prices.coffee",
      "roster.weekday.lunch.frontOfHouse",
    ]);
    assertDraftLegal("mixed patch");
  });
});

describe("round 3: run and read edges", () => {
  it("holds the 1–200 run range and the seed range at every boundary", async () => {
    for (const runs of [0, 201, 2.5, "20", true, -1, 1e308, null]) {
      expect(err(await call("run_simulation", { runs })).code, `runs=${String(runs)}`).toBe(
        "INVALID_INPUT",
      );
    }
    for (const seed of [-1, 1.5, 2147483648, "42", 1e308]) {
      expect(err(await call("run_simulation", { seed })).code, `seed=${String(seed)}`).toBe(
        "INVALID_INPUT",
      );
    }
    expect(ok(await call("run_simulation", { runs: 1, seed: 0 })).runs).toBe(1);
    expect(ok(await call("run_simulation", { runs: 1, seed: 2147483647 })).seed).toBe(2147483647);
  }, 20_000);

  it("returns a finite, budgeted answer at every detail level", async () => {
    useAppStore.getState().setRunConfig({ runs: 3 });
    for (const detail of ["summary", "cells", "working", "full"] as const) {
      const result = ok(await call("read_metrics", { detail }));
      expect(nonFiniteIn(result), detail).toBeNull();
      expect(bytes(result), `${detail} is ${bytes(result)} bytes`).toBeLessThan(64 * 1024);
      if (detail === "summary") expect(bytes(result)).toBeLessThan(8 * 1024);
    }
  }, 20_000);

  it("answers while the interface has a simulation marked pending", async () => {
    useAppStore.setState({ status: "running" });
    const patched = ok(await call("set_parameters", { patch: { prices: { coffee: 6 } } }));
    expect(patched.rejected).toEqual([]);
    useAppStore.setState({ status: "running" });
    const saved = ok(await call("save_scenario", { name: "Mid-run save" }));
    expect(saved.scenario).toBeTruthy();
    expect(useAppStore.getState().status).toBe("idle");
  });

  it("keeps the café deep-equal across all three read-only tools", async () => {
    useAppStore.getState().setRunConfig({ runs: 2 });
    ok(await call("save_scenario", { name: "Reference" }));
    ok(await call("run_simulation", { runs: 2 }));
    const before = JSON.parse(JSON.stringify(cafeState(useAppStore.getState()))) as unknown;
    ok(await call("get_cafe_context"));
    ok(await call("read_metrics", { detail: "cells" }));
    ok(await call("compare_scenarios", { scenarioIds: ["draft", "baseline"] }));
    expect(cafeState(useAppStore.getState())).toEqual(before);
  }, 20_000);

  it("writes a tool-sourced ledger entry for every write tool", async () => {
    useAppStore.getState().setRunConfig({ runs: 2 });
    const seen: Record<string, { source: string; details?: readonly string[] }> = {};
    ok(await call("set_parameters", { patch: { prices: { coffee: 5.8 } } }));
    seen.setParameters = useAppStore.getState().activity[0];
    ok(await call("run_simulation", { runs: 2 }));
    seen.runSimulation = useAppStore.getState().activity[0];
    ok(await call("save_scenario", { name: "Ledger" }));
    seen.saveScenario = useAppStore.getState().activity[0];
    for (const [operation, entry] of Object.entries(seen)) {
      expect(entry.source, operation).toBe("tool");
    }
    expect(seen.setParameters.details).toEqual(["Coffee price → $5.80"]);
  }, 20_000);
});

describe("round 3: the owner's veto under pressure", () => {
  it("retires the stale card when the agent re-asks, and the old id cannot be answered", async () => {
    ok(await call("set_parameters", { patch: { prices: { coffee: 5.8 } } }));
    const first = ok(await call("save_scenario", { name: "Push", setAsBaseline: true }));
    const candidateId = (first.scenario as { id: string }).id;
    const firstApproval = (first.baselineChange as { approvalId: string }).approvalId;

    ok(await call("set_parameters", { patch: { prices: { coffee: 6.4 } } }));
    const second = ok(
      await call("save_scenario", { name: "Push", overwriteId: candidateId, setAsBaseline: true }),
    );
    const secondApproval = (second.baselineChange as { approvalId: string }).approvalId;
    expect(secondApproval).not.toBe(firstApproval);
    expect(useAppStore.getState().pendingApprovals).toHaveLength(1);

    // The card the owner was first shown no longer exists to be answered.
    expect(useAppStore.getState().approveRequest(firstApproval).ok).toBe(false);
    expect(useAppStore.getState().baseline.params.prices.coffee).toBe(5.6);

    expect(useAppStore.getState().approveRequest(secondApproval).ok).toBe(true);
    expect(useAppStore.getState().baseline.params.prices.coffee).toBe(6.4);
    expect(useAppStore.getState().pendingApprovals).toHaveLength(0);
  });

  it("answers one request without disturbing another", async () => {
    ok(await call("set_parameters", { patch: { prices: { coffee: 5.8 } } }));
    const a = ok(await call("save_scenario", { name: "A", setAsBaseline: true }));
    ok(await call("set_parameters", { patch: { prices: { coffee: 6.1 } } }));
    const b = ok(await call("save_scenario", { name: "B", setAsBaseline: true }));
    expect(useAppStore.getState().pendingApprovals).toHaveLength(2);

    useAppStore.getState().declineRequest((a.baselineChange as { approvalId: string }).approvalId);
    expect(useAppStore.getState().pendingApprovals).toHaveLength(1);
    expect(useAppStore.getState().baseline.params.prices.coffee).toBe(5.6);

    expect(
      useAppStore.getState().approveRequest((b.baselineChange as { approvalId: string }).approvalId).ok,
    ).toBe(true);
    expect(useAppStore.getState().baseline.params.prices.coffee).toBe(6.1);
    expect(useAppStore.getState().baseline.name).toBe("B");
  });

  it("caps the approval cards an agent can stack above the owner's numbers", async () => {
    // Twelve saves with `setAsBaseline` used to put twelve dashed cards above
    // the headline numbers, each needing an Approve or Decline: the one human
    // gate in the product was the one surface an agent could flood. Now only the
    // newest three wait, and every retirement is written into the ledger.
    for (let i = 0; i < 12; i += 1) {
      ok(await call("set_parameters", { patch: { prices: { coffee: 5 + i * 0.1 } } }));
      ok(await call("save_scenario", { name: `Ask ${i}`, setAsBaseline: true }));
    }
    const state = useAppStore.getState();
    expect(state.pendingApprovals).toHaveLength(MAX_PENDING_APPROVALS);
    expect(state.pendingApprovals.map((approval) => approval.scenarioName)).toEqual([
      "Ask 9",
      "Ask 10",
      "Ask 11",
    ]);
    // Nothing about the baseline moved, and nothing was dropped silently.
    expect(state.baseline.params.prices.coffee).toBe(5.6);
    const ledger = state.activity
      .map((entry) => `${entry.summary} ${(entry.details ?? []).join(" ")}`)
      .join("\n");
    expect(ledger).toContain("retired unanswered");
    expect(ledger).toContain('Retired: the request to make "Ask 8" the baseline.');

    const context = ok(await call("get_cafe_context"));
    expect((context.pendingApprovals as unknown[]).length).toBe(MAX_PENDING_APPROVALS);
  }, 30_000);

  it("keeps get_cafe_context bounded with a library of a hundred candidates", async () => {
    // The scenario library itself is uncapped — the owner's work is theirs to
    // keep — but the orientation call an agent is told to make first carries
    // only the most recent slice of it, and says how much it left behind.
    for (let i = 0; i < 100; i += 1) ok(await call("save_scenario", { name: `Candidate ${i}` }));
    expect(useAppStore.getState().scenarios).toHaveLength(100);
    const context = ok(await call("get_cafe_context"));
    expect(nonFiniteIn(context)).toBeNull();
    const saved = context.savedScenarios as { name: string }[];
    expect(saved).toHaveLength(CONTEXT_SCENARIO_LIMIT + 1); // the baseline, then the newest
    expect(saved[saved.length - 1].name).toBe("Candidate 99");
    expect(context.savedScenariosTruncated).toBe(100 - CONTEXT_SCENARIO_LIMIT);
    expect(bytes(context), `get_cafe_context is ${bytes(context)} bytes with 100 saved`).toBeLessThan(
      8 * 1024,
    );
  }, 30_000);
});

describe("round 3: comparison against a café that is shut", () => {
  it("reports null rather than an infinite percentage when the reference earns nothing", async () => {
    useAppStore.getState().setRunConfig({ runs: 2 });
    ok(
      await call("set_parameters", {
        patch: {
          hours: {
            weekday: { open: false },
            sunday: { open: false },
          },
        },
      }),
    );
    // Saturday is locked in the sample, so the shut week is closed where it can be.
    const shut = ok(await call("save_scenario", { name: "Shut" }));
    const shutId = (shut.scenario as { id: string }).id;
    const result = ok(
      await call("compare_scenarios", { scenarioIds: [shutId, "baseline"], against: shutId }),
    );
    expect(nonFiniteIn(result)).toBeNull();
    const candidates = result.candidates as {
      deltas: { metric: string; deltaPercent: number | null }[];
    }[];
    for (const candidate of candidates) {
      for (const delta of candidate.deltas) {
        expect(
          delta.deltaPercent === null || Number.isFinite(delta.deltaPercent),
          `${delta.metric} = ${String(delta.deltaPercent)}`,
        ).toBe(true);
      }
    }
    expect(bytes(result)).toBeLessThan(64 * 1024);
  }, 20_000);
});

describe("round 3: more hostile inputs, none of which may throw", () => {
  const inputs: Array<[string, unknown]> = [
    ["save_scenario", { name: " " }],
    ["save_scenario", { name: "line\nbreak\tname" }],
    ["save_scenario", { name: " ".repeat(30) }],
    ["save_scenario", { name: "x".repeat(61) }],
    ["save_scenario", { name: "☕".repeat(61) }],
    ["save_scenario", { name: "ok", fromScenarioId: "draft", overwriteId: "draft" }],
    ["save_scenario", { name: "ok", notes: "☕".repeat(400) }],
    ["save_scenario", { name: "ok", setAsBaseline: "yes" }],
    ["run_simulation", { scenarioId: "  draft  " }],
    ["run_simulation", { scenarioId: "DRAFT" }],
    ["read_metrics", { detail: "Summary" }],
    ["read_metrics", { detail: "FULL", scenarioId: "baseline" }],
    ["read_metrics", { scenarioId: "draft", detail: null }],
    ["compare_scenarios", { scenarioIds: ["draft", "baseline"], against: "" }],
    ["compare_scenarios", { scenarioIds: ["draft", "Draft"] }],
    ["compare_scenarios", { scenarioIds: ["draft", "baseline", "draft"] }],
    ["get_cafe_context", { verbose: true }],
    ["get_cafe_context", []],
    ["set_parameters", {}],
    ["set_parameters", { patch: {}, scenarioId: "baseline" }],
    ["set_parameters", { patch: { prices: {} } }],
    ["set_parameters", { patch: { prices: { coffee: 1e308 } } }],
    ["set_parameters", { patch: { prices: { coffee: -0 } } }],
  ];

  it("answers each one with a structured result and changes nothing it should not", async () => {
    const baselineBefore = JSON.parse(JSON.stringify(useAppStore.getState().baseline)) as unknown;
    for (const [name, input] of inputs) {
      const result = await call(name, input);
      expect(typeof result.ok, `${name} ${JSON.stringify(input)}`).toBe("boolean");
      expect(() => JSON.stringify(result)).not.toThrow();
      if (result.ok === false) {
        expect(result.error.message.length, `${name} ${JSON.stringify(input)}`).toBeGreaterThan(0);
        expect(
          ["INVALID_INPUT", "NOT_FOUND", "CONFLICT", "OUT_OF_BOUNDS", "LOCKED_PARAMETER", "CONSTRAINT_VIOLATION"],
          `${name} → ${result.error.code}`,
        ).toContain(result.error.code);
      }
      expect(nonFiniteIn(result), `${name} ${JSON.stringify(input)}`).toBeNull();
      expect(bytes(result)).toBeLessThan(64 * 1024);
      assertDraftLegal(`${name} ${JSON.stringify(input)}`);
    }
    expect(useAppStore.getState().baseline).toEqual(baselineBefore);
  }, 30_000);

  it("refuses the sample's locked Saturday however the patch is spelled", async () => {
    const before = DRAFT_BEFORE();
    expect(SAMPLE_LOCKS).toEqual(["hours.saturday"]);
    for (const patch of [
      { hours: { saturday: { closeAt: 15 } } },
      { hours: { saturday: { open: false } } },
      { hours: { saturday: { openAt: 8, closeAt: 15 } } },
    ]) {
      const result = ok(await call("set_parameters", { patch }));
      const rejected = result.rejected as { code: string; reason: string }[];
      expect(rejected.length, JSON.stringify(patch)).toBeGreaterThan(0);
      for (const entry of rejected) {
        expect(entry.code).toBe("LOCKED_PARAMETER");
        expect(entry.reason.length).toBeGreaterThan(10);
      }
      expect(result.applied).toEqual([]);
    }
    expect(useAppStore.getState().draft.params).toEqual(before);

    // A lock the owner adds later is honoured the same way, with a reason.
    useAppStore.getState().setLocks(["prices"]);
    const priced = ok(await call("set_parameters", { patch: { prices: { coffee: 5.8 } } }));
    expect((priced.rejected as { code: string }[])[0].code).toBe("LOCKED_PARAMETER");
    const context = ok(await call("get_cafe_context"));
    const locked = context.locked as { path: string; reason: string }[];
    expect(locked.map((entry) => entry.path)).toEqual(["prices"]);
    expect(locked[0].reason.length).toBeGreaterThan(10);
  });
});

