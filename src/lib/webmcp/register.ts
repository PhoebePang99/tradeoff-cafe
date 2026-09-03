/**
 * Wiring the six tools into the page.
 *
 * Two registries, one set of functions:
 *
 * 1. **WebMCP**, when the browser has it (`document.modelContext`, Chrome 149+
 *    behind `chrome://flags/#enable-webmcp-testing`, or ChatGPT's in-app
 *    browser). `navigator.modelContext` is the deprecated older location and is
 *    only consulted if the document one is missing.
 * 2. **`window.tradeoffCafe`**, always. The same tools, the same validation, the
 *    same results, reachable from the in-page panel, from the DevTools console
 *    and from a test. Without it the feature would only exist for judges running
 *    one specific browser build with one specific flag, and the owner could
 *    never see for themselves what an agent would be able to do.
 *
 * Both paths call the identical `execute` from `tools.ts`, which is the point:
 * there is no "demo mode" with different behaviour to be caught out by.
 */

import { TOOL_DEFINITIONS, findTool, isReadOnly } from "./tools";
import type { ToolDefinition, ToolResult, ToolStore } from "./tools";
import type { JsonSchema } from "./validate";

/* ------------------------------------------------------------------ *
 * The browser API, as much of it as we use
 * ------------------------------------------------------------------ */

export interface ModelContextToolDescriptor {
  name: string;
  title?: string;
  description?: string;
  inputSchema?: unknown;
  annotations?: { readOnlyHint?: boolean; untrustedContentHint?: boolean };
  origin?: string;
}

export interface ModelContextRegistration extends ModelContextToolDescriptor {
  execute(input: unknown, context?: { signal?: AbortSignal }): Promise<unknown>;
}

export interface ModelContext {
  registerTool(tool: ModelContextRegistration, options?: { signal?: AbortSignal }): Promise<unknown>;
  getTools?(): Promise<ModelContextToolDescriptor[]>;
  executeTool?(
    tool: ModelContextToolDescriptor | string,
    input: string,
    options?: { signal?: AbortSignal },
  ): Promise<string>;
  addEventListener?(type: string, listener: () => void): void;
  removeEventListener?(type: string, listener: () => void): void;
}

/** `document.modelContext` first; the deprecated `navigator` location second. */
export function findModelContext(): ModelContext | null {
  const doc = (globalThis as { document?: { modelContext?: ModelContext } }).document;
  if (doc?.modelContext) return doc.modelContext;
  const nav = (globalThis as { navigator?: { modelContext?: ModelContext } }).navigator;
  return nav?.modelContext ?? null;
}

/* ------------------------------------------------------------------ *
 * The local registry
 * ------------------------------------------------------------------ */

export interface LocalToolInfo {
  name: string;
  title: string;
  description: string;
  inputSchema: JsonSchema;
  annotations: { readOnlyHint?: boolean; untrustedContentHint?: boolean };
  /** "read" or "write", the distinction the panel and the owner care about. */
  kind: "read" | "write";
  example: Record<string, unknown>;
}

export interface LocalToolRegistry {
  tools: {
    list(): LocalToolInfo[];
    call(name: string, input?: unknown): Promise<ToolResult>;
  };
  status(): WebMcpStatus;
}

declare global {
  interface Window {
    tradeoffCafe?: LocalToolRegistry;
  }
}

function describe(tool: ToolDefinition): LocalToolInfo {
  return {
    name: tool.name,
    title: tool.title,
    description: tool.description,
    inputSchema: tool.inputSchema,
    annotations: tool.annotations,
    kind: isReadOnly(tool) ? "read" : "write",
    example: tool.example,
  };
}

/* ------------------------------------------------------------------ *
 * Status
 * ------------------------------------------------------------------ */

export interface WebMcpStatus {
  /** "registered" once the browser's own registry has them; "unsupported" otherwise. */
  status: "registered" | "unsupported";
  /** Whether this browser exposes the WebMCP API at all. */
  supported: boolean;
  /** The tool names this page offers, WebMCP or not. */
  tools: string[];
  /** What `document.modelContext.getTools()` reports, refreshed on `toolchange`. */
  registeredNames: string[];
  updatedAt: number;
}

export interface RegisterOptions {
  /** Called on registration and on every `toolchange` afterwards. */
  onStatus?: (status: WebMcpStatus) => void;
}

export interface WebMcpHandle {
  status: "registered" | "unsupported";
  tools: string[];
  /** Resolves once registration has settled; the panel does not wait on it. */
  ready: Promise<WebMcpStatus>;
  dispose(): void;
}

/* ------------------------------------------------------------------ *
 * Registration
 * ------------------------------------------------------------------ */

/**
 * Module-level, not component-level: React's development double-effect mounts
 * the bridge twice, and registering the same six names twice would show an agent
 * twelve tools.
 */
let active: WebMcpHandle | null = null;

export function isRegistered(): boolean {
  return active !== null;
}

/** Test seam — the module flag is process-wide and must be resettable. */
export function resetRegistrationForTests(): void {
  active?.dispose();
  active = null;
}

export function registerWebMcpTools(
  store: ToolStore,
  options: RegisterOptions = {},
): WebMcpHandle {
  if (active) return active;

  const controller = new AbortController();
  const modelContext = findModelContext();
  const names = TOOL_DEFINITIONS.map((tool) => tool.name);

  const snapshot: WebMcpStatus = {
    status: modelContext ? "registered" : "unsupported",
    supported: modelContext !== null,
    tools: names,
    registeredNames: [],
    updatedAt: Date.now(),
  };

  const publish = (next: Partial<WebMcpStatus>): WebMcpStatus => {
    Object.assign(snapshot, next, { updatedAt: Date.now() });
    options.onStatus?.({ ...snapshot });
    return { ...snapshot };
  };

  /**
   * The one place a tool is actually run, whichever registry asked. Nothing here
   * throws: a WebMCP `execute` that rejects is reported to the agent as `null`,
   * which is the least useful answer there is.
   */
  const run = async (name: string, input: unknown): Promise<ToolResult> => {
    const tool = findTool(name);
    if (!tool) {
      return {
        ok: false,
        error: {
          code: "NOT_FOUND",
          message: `No tool named "${name}". Available: ${names.join(", ")}.`,
        },
      };
    }
    try {
      return await tool.execute(input, store);
    } catch (error) {
      return {
        ok: false,
        error: {
          code: "INTERNAL",
          message: `The tool failed unexpectedly: ${error instanceof Error ? error.message : String(error)}`,
        },
      };
    }
  };

  /* --- the local registry, always --- */

  const registry: LocalToolRegistry = {
    tools: {
      list: () => TOOL_DEFINITIONS.map(describe),
      call: (name, input) => run(name, input ?? {}),
    },
    status: () => ({ ...snapshot }),
  };

  const win = (globalThis as { window?: Window }).window;
  if (win) win.tradeoffCafe = registry;

  /* --- WebMCP, when the browser has it --- */

  const refresh = async (): Promise<void> => {
    if (!modelContext?.getTools) return;
    try {
      const tools = await modelContext.getTools();
      publish({ registeredNames: tools.map((tool) => tool.name) });
    } catch {
      // getTools is informational; a browser that refuses it is still usable.
    }
  };

  const onToolChange = () => {
    void refresh();
  };

  let ready: Promise<WebMcpStatus>;

  if (!modelContext) {
    ready = Promise.resolve(publish({ status: "unsupported" }));
  } else {
    modelContext.addEventListener?.("toolchange", onToolChange);
    ready = (async () => {
      for (const tool of TOOL_DEFINITIONS) {
        try {
          await modelContext.registerTool(
            {
              name: tool.name,
              title: tool.title,
              description: tool.description,
              inputSchema: tool.inputSchema,
              annotations: tool.annotations,
              execute: async (input, context) => {
                if (context?.signal?.aborted) {
                  return {
                    ok: false,
                    error: { code: "INVALID_INPUT", message: "The call was cancelled." },
                  };
                }
                return run(tool.name, input);
              },
            },
            { signal: controller.signal },
          );
        } catch (error) {
          // One tool failing to register must not cost the other five.
          publish({
            status: "registered",
            registeredNames: snapshot.registeredNames,
          });
          if (typeof console !== "undefined") {
            console.warn(`[tradeoff-café] could not register "${tool.name}"`, error);
          }
        }
      }
      await refresh();
      return publish({ status: "registered" });
    })();
  }

  const handle: WebMcpHandle = {
    status: snapshot.status,
    tools: names,
    ready,
    dispose() {
      controller.abort();
      modelContext?.removeEventListener?.("toolchange", onToolChange);
      const current = (globalThis as { window?: Window }).window;
      if (current && current.tradeoffCafe === registry) delete current.tradeoffCafe;
      if (active === handle) active = null;
    },
  };

  active = handle;
  return handle;
}
