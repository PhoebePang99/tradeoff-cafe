/**
 * Registration, against a fake browser.
 *
 * Two worlds are tested because the product ships into both: a browser that
 * exposes `document.modelContext`, and every other browser, where the same six
 * tools must still be reachable at `window.tradeoffCafe` with identical
 * behaviour. If those two ever diverge, the in-page panel stops being evidence
 * of anything.
 */

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { createInitialState } from "@/lib/operations";
import { useAppStore } from "@/store/appStore";
import { registerWebMcpTools, resetRegistrationForTests } from "./register";
import type { LocalToolRegistry, ModelContext, ModelContextRegistration } from "./register";
import { TOOL_DEFINITIONS } from "./tools";
import type { ToolStore } from "./tools";

const NOW = "2026-09-03T09:00:00.000Z";
const store: ToolStore = useAppStore;

/* ------------------------------------------------------------------ *
 * A fake browser
 * ------------------------------------------------------------------ */

interface FakeModelContext extends ModelContext {
  registered: Map<string, ModelContextRegistration>;
  aborted: string[];
  listeners: (() => void)[];
  fire(): void;
}

function fakeModelContext(): FakeModelContext {
  const registered = new Map<string, ModelContextRegistration>();
  const aborted: string[] = [];
  const listeners: (() => void)[] = [];

  return {
    registered,
    aborted,
    listeners,
    fire() {
      for (const listener of listeners) listener();
    },
    async registerTool(tool, options) {
      registered.set(tool.name, tool);
      // The spec's only way to unregister: abort the signal you registered with.
      options?.signal?.addEventListener("abort", () => {
        registered.delete(tool.name);
        aborted.push(tool.name);
      });
      return undefined;
    },
    async getTools() {
      return [...registered.values()].map((tool) => ({
        name: tool.name,
        title: tool.title,
        description: tool.description,
        inputSchema: tool.inputSchema,
        annotations: tool.annotations,
      }));
    },
    async executeTool(tool, input) {
      const name = typeof tool === "string" ? tool : tool.name;
      const entry = registered.get(name);
      if (!entry) throw new Error(`no tool ${name}`);
      const result = await entry.execute(JSON.parse(input) as unknown);
      return JSON.stringify(result);
    },
    addEventListener(type, listener) {
      if (type === "toolchange") listeners.push(listener);
    },
    removeEventListener(type, listener) {
      const index = listeners.indexOf(listener);
      if (type === "toolchange" && index >= 0) listeners.splice(index, 1);
    },
  };
}

/**
 * Node has neither `document` nor `window`, which is exactly the point: the two
 * are installed here as the smallest objects `register.ts` actually looks at,
 * cast through `unknown` because a real `Document` has 260 other members none of
 * this code touches.
 */
interface Ambient {
  document?: { modelContext?: ModelContext };
  window?: { tradeoffCafe?: LocalToolRegistry };
}

const ambient = globalThis as unknown as Ambient;

function installWindow(): void {
  ambient.window = {};
}

beforeEach(() => {
  useAppStore.setState({ ...createInitialState(NOW), hydrated: true });
  installWindow();
});

afterEach(() => {
  resetRegistrationForTests();
  delete ambient.document;
  delete ambient.window;
});

/* ------------------------------------------------------------------ *
 * With WebMCP
 * ------------------------------------------------------------------ */

describe("registerWebMcpTools — a browser with WebMCP", () => {
  it("registers all six and reports what the browser now holds", async () => {
    const modelContext = fakeModelContext();
    ambient.document = { modelContext };

    const handle = registerWebMcpTools(store);
    expect(handle.status).toBe("registered");
    expect(handle.tools).toEqual(TOOL_DEFINITIONS.map((tool) => tool.name));

    const status = await handle.ready;
    expect([...modelContext.registered.keys()]).toEqual(handle.tools);
    expect(status.registeredNames.sort()).toEqual([...handle.tools].sort());
    expect(status.supported).toBe(true);
  });

  it("passes the description, schema and annotations through untouched", async () => {
    const modelContext = fakeModelContext();
    ambient.document = { modelContext };
    await registerWebMcpTools(store).ready;

    for (const tool of TOOL_DEFINITIONS) {
      const registered = modelContext.registered.get(tool.name);
      expect(registered?.description).toBe(tool.description);
      expect(registered?.inputSchema).toBe(tool.inputSchema);
      expect(registered?.annotations).toEqual(tool.annotations);
    }
  });

  it("round-trips JSON through executeTool and hits the real store", async () => {
    const modelContext = fakeModelContext();
    ambient.document = { modelContext };
    await registerWebMcpTools(store).ready;

    const raw = await modelContext.executeTool!(
      "set_parameters",
      JSON.stringify({ patch: { prices: { coffee: 5.8 } } }),
    );
    const parsed = JSON.parse(raw) as { ok: boolean; applied: string[] };
    expect(parsed.ok).toBe(true);
    expect(parsed.applied).toEqual(["prices.coffee"]);
    expect(useAppStore.getState().draft.params.prices.coffee).toBe(5.8);
  });

  it("refreshes its status snapshot when the browser fires toolchange", async () => {
    const modelContext = fakeModelContext();
    ambient.document = { modelContext };

    const seen: number[] = [];
    const handle = registerWebMcpTools(store, {
      onStatus: (status) => seen.push(status.registeredNames.length),
    });
    await handle.ready;

    modelContext.registered.delete("read_metrics");
    modelContext.fire();
    await Promise.resolve();
    await Promise.resolve();

    expect(seen.at(-1)).toBe(5);
  });

  it("disposing aborts the registration, which is how WebMCP unregisters", async () => {
    const modelContext = fakeModelContext();
    ambient.document = { modelContext };

    const handle = registerWebMcpTools(store);
    await handle.ready;
    handle.dispose();

    expect(modelContext.registered.size).toBe(0);
    expect(modelContext.aborted.sort()).toEqual([...handle.tools].sort());
    expect(ambient.window?.tradeoffCafe).toBeUndefined();
  });

  it("never registers twice, however many times the bridge mounts", async () => {
    const modelContext = fakeModelContext();
    ambient.document = { modelContext };

    const first = registerWebMcpTools(store);
    const second = registerWebMcpTools(store);
    await first.ready;

    expect(second).toBe(first);
    expect(modelContext.registered.size).toBe(TOOL_DEFINITIONS.length);
  });

  it("falls back to the deprecated navigator.modelContext when document has none", async () => {
    const modelContext = fakeModelContext();
    ambient.document = {};
    // Node defines `navigator` as a getter, so it has to be replaced rather
    // than assigned.
    const existing = Object.getOwnPropertyDescriptor(globalThis, "navigator");
    Object.defineProperty(globalThis, "navigator", {
      configurable: true,
      value: { modelContext },
    });

    try {
      const handle = registerWebMcpTools(store);
      await handle.ready;
      expect(handle.status).toBe("registered");
      expect(modelContext.registered.size).toBe(TOOL_DEFINITIONS.length);
    } finally {
      if (existing) Object.defineProperty(globalThis, "navigator", existing);
      else delete (globalThis as { navigator?: unknown }).navigator;
    }
  });
});

/* ------------------------------------------------------------------ *
 * Without WebMCP
 * ------------------------------------------------------------------ */

describe("registerWebMcpTools — a browser without WebMCP", () => {
  it("reports itself unsupported but still installs the local registry", async () => {
    const handle = registerWebMcpTools(store);
    expect(handle.status).toBe("unsupported");

    const status = await handle.ready;
    expect(status.supported).toBe(false);
    expect(status.tools).toHaveLength(6);
    expect(ambient.window?.tradeoffCafe).toBeDefined();
  });

  it("lists the same six tools, tagged read or write", () => {
    registerWebMcpTools(store);
    const listed = ambient.window!.tradeoffCafe!.tools.list();

    expect(listed.map((tool) => tool.name)).toEqual(TOOL_DEFINITIONS.map((tool) => tool.name));
    expect(listed.filter((tool) => tool.kind === "read").map((tool) => tool.name)).toEqual([
      "get_cafe_context",
      "read_metrics",
      "compare_scenarios",
    ]);
    for (const tool of listed) expect(tool.example).toBeDefined();
  });

  it("calls through the identical execute, with the identical validation", async () => {
    registerWebMcpTools(store);
    const registry = ambient.window!.tradeoffCafe!;

    const applied = await registry.tools.call("set_parameters", {
      patch: { prices: { coffee: 5.8 } },
    });
    expect(applied.ok).toBe(true);
    expect(useAppStore.getState().draft.params.prices.coffee).toBe(5.8);

    const refused = await registry.tools.call("set_parameters", { patch: { prices: { latte: 5 } } });
    expect(refused.ok).toBe(false);
    if (refused.ok === false) expect(refused.error.code).toBe("INVALID_INPUT");
  });

  it("answers a name it does not know without throwing", async () => {
    registerWebMcpTools(store);
    const result = await ambient.window!.tradeoffCafe!.tools.call("make_coffee", {});
    expect(result.ok).toBe(false);
    if (result.ok === false) {
      expect(result.error.code).toBe("NOT_FOUND");
      expect(result.error.message).toContain("get_cafe_context");
    }
  });

  it("defaults a missing input to an empty object", async () => {
    registerWebMcpTools(store);
    const result = await ambient.window!.tradeoffCafe!.tools.call("get_cafe_context");
    expect(result.ok).toBe(true);
  });

  it("removes itself on dispose", () => {
    const handle = registerWebMcpTools(store);
    expect(ambient.window?.tradeoffCafe).toBeDefined();
    handle.dispose();
    expect(ambient.window?.tradeoffCafe).toBeUndefined();
  });
});

/* ------------------------------------------------------------------ *
 * The two registries agree
 * ------------------------------------------------------------------ */

describe("the two registries are the same tools", () => {
  it("produces byte-identical results whichever way a tool is called", async () => {
    const modelContext = fakeModelContext();
    ambient.document = { modelContext };
    await registerWebMcpTools(store).ready;

    // Warm the cache first: whichever call simulates the week carries an extra
    // "no current result, so 20 runs were simulated" warning, and the point of
    // this test is the numbers, not who arrived first.
    await ambient.window!.tradeoffCafe!.tools.call("read_metrics", { scenarioId: "baseline" });

    const viaWebMcp = JSON.parse(
      await modelContext.executeTool!("read_metrics", JSON.stringify({ scenarioId: "baseline" })),
    ) as { computedAt: string };
    const viaLocal = (await ambient.window!.tradeoffCafe!.tools.call("read_metrics", {
      scenarioId: "baseline",
    })) as unknown as { computedAt: string };

    // The second read finds the first read's result already cached, so the two
    // answers are the same object's worth of numbers, not two simulations.
    expect(JSON.parse(JSON.stringify(viaLocal))).toEqual(viaWebMcp);
  });
});
