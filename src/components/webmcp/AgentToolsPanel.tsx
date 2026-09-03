"use client";

/**
 * The tool bench.
 *
 * Judges cannot be asked to install a browser flag before they believe a claim,
 * and an owner should be able to see for themselves exactly what an agent is
 * able to do to their café. So every tool is inspectable and runnable here, from
 * the page, through the *same* `execute` an agent reaches: when the browser has
 * WebMCP the panel goes through `document.modelContext.executeTool`, and when it
 * does not it goes through `window.tradeoffCafe.tools.call`. Same functions,
 * same validation, same JSON.
 *
 * "Run the sample journey" is the demonstration: six calls, 900 ms apart, so the
 * levers, the headline numbers, the week board, the library, the comparison and
 * the ledger can all be watched moving as they land.
 */

import { useCallback, useEffect, useRef, useState } from "react";

import { Button, Card, InlineConfirm, Sheet } from "@/components/ui";
import { TOOL_DEFINITIONS, findModelContext } from "@/lib/webmcp";
import type { ToolResult } from "@/lib/webmcp";
import { PARAMETER_BOUNDS } from "@/lib/model";
import { useAppStore } from "@/store/appStore";
import { useWebMcpUi } from "./status";

/* ------------------------------------------------------------------ *
 * Invoking a tool the way an agent would
 * ------------------------------------------------------------------ */

export interface InvocationRecord {
  id: string;
  name: string;
  input: unknown;
  result: unknown;
  durationMs: number;
  /** Which registry actually carried the call. */
  via: string;
  at: number;
}

let invocationCounter = 0;

function now(): number {
  return typeof performance === "undefined" ? Date.now() : performance.now();
}

/**
 * Prefers the browser's own registry so what the panel demonstrates is what an
 * agent gets, falling back to the in-page registry that is always installed.
 */
async function invokeTool(
  name: string,
  input: unknown,
): Promise<{ result: unknown; durationMs: number; via: string }> {
  const started = now();
  const modelContext = findModelContext();

  if (modelContext?.executeTool && modelContext.getTools) {
    try {
      const tools = await modelContext.getTools();
      const registered = tools.find((tool) => tool.name === name);
      if (registered) {
        const raw = await modelContext.executeTool(registered, JSON.stringify(input));
        return {
          result: typeof raw === "string" ? (JSON.parse(raw) as unknown) : raw,
          durationMs: now() - started,
          via: "document.modelContext.executeTool",
        };
      }
    } catch {
      // A browser that has the API but refuses the call still has the page's own
      // registry underneath it; falling through is better than a dead panel.
    }
  }

  const local = typeof window === "undefined" ? undefined : window.tradeoffCafe;
  if (!local) {
    const failure: ToolResult = {
      ok: false,
      error: { code: "INTERNAL", message: "The tools are not registered on this page yet." },
    };
    return { result: failure, durationMs: now() - started, via: "none" };
  }
  const result = await local.tools.call(name, input);
  return { result, durationMs: now() - started, via: "window.tradeoffCafe.tools.call" };
}

function pretty(value: unknown): string {
  try {
    return JSON.stringify(value, null, 2);
  } catch {
    return String(value);
  }
}

const SLEEP_BETWEEN_STEPS_MS = 900;

/** Every block of JSON on this surface is set the same way. */
const JSON_BLOCK_STYLE = {
  margin: 0,
  fontSize: 11,
  lineHeight: 1.5,
  maxHeight: 300,
  overflowY: "auto",
  padding: 12,
  border: "1px solid var(--oat)",
  borderRadius: "var(--radius-input)",
  background: "var(--cream-deep)",
} as const;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    window.setTimeout(resolve, ms);
  });
}

/* ------------------------------------------------------------------ *
 * The panel
 * ------------------------------------------------------------------ */

export function AgentToolsPanel() {
  const open = useWebMcpUi((state) => state.panelOpen);
  const close = useWebMcpUi((state) => state.closePanel);
  const status = useWebMcpUi((state) => state.status);
  const resetToSample = useAppStore((state) => state.resetToSample);

  const [selected, setSelected] = useState(TOOL_DEFINITIONS[0].name);
  const [showSchema, setShowSchema] = useState(false);
  const [draftInput, setDraftInput] = useState(() => pretty(TOOL_DEFINITIONS[0].example));
  const [inputError, setInputError] = useState<string | null>(null);
  const [log, setLog] = useState<InvocationRecord[]>([]);
  const [busy, setBusy] = useState(false);
  const [journeyStep, setJourneyStep] = useState<string | null>(null);
  const cancelled = useRef(false);

  const tool = TOOL_DEFINITIONS.find((entry) => entry.name === selected) ?? TOOL_DEFINITIONS[0];

  // Armed on mount, not only disarmed on unmount: React's development
  // double-effect mounts, unmounts and mounts again, and a flag that was only
  // ever set by the cleanup stayed true for the life of the panel — which
  // stopped the sample journey dead after its first call.
  useEffect(() => {
    cancelled.current = false;
    return () => {
      cancelled.current = true;
    };
  }, []);

  const append = useCallback((record: Omit<InvocationRecord, "id" | "at">) => {
    // The id is taken here, not inside the updater: React batches, and two
    // appends whose updaters both read the counter afterwards would be handed
    // the same number — two rows with the same key.
    invocationCounter += 1;
    const entry: InvocationRecord = { ...record, id: `call_${invocationCounter}`, at: Date.now() };
    setLog((entries) => [entry, ...entries]);
  }, []);

  const runOne = useCallback(
    async (name: string, input: unknown) => {
      const outcome = await invokeTool(name, input);
      append({ name, input, result: outcome.result, durationMs: outcome.durationMs, via: outcome.via });
      return outcome.result;
    },
    [append],
  );

  const selectTool = (name: string) => {
    const next = TOOL_DEFINITIONS.find((entry) => entry.name === name);
    setSelected(name);
    setShowSchema(false);
    setInputError(null);
    setDraftInput(pretty(next?.example ?? {}));
  };

  const invoke = async () => {
    let parsed: unknown;
    try {
      parsed = draftInput.trim() === "" ? {} : JSON.parse(draftInput);
    } catch (error) {
      setInputError(
        `That is not valid JSON: ${error instanceof Error ? error.message : String(error)}`,
      );
      return;
    }
    setInputError(null);
    setBusy(true);
    try {
      await runOne(tool.name, parsed);
    } finally {
      setBusy(false);
    }
  };

  /**
   * The demonstration: orient, change two levers, run the week, read it back,
   * keep it, weigh it. Paused between steps because the point is not the JSON —
   * it is watching the page behind the sheet move on every call.
   */
  const runJourney = async () => {
    setBusy(true);
    try {
      const state = useAppStore.getState();
      const coffeeBounds = PARAMETER_BOUNDS.prices.coffee;
      const baristaBounds = PARAMETER_BOUNDS.headcount.barista;
      const coffee = Math.min(
        coffeeBounds.max,
        Math.round((state.draft.params.prices.coffee + 0.2) * 10) / 10,
      );
      const barista = Math.min(
        baristaBounds.max,
        state.draft.params.roster.saturday.lunch.barista + 1,
      );

      setJourneyStep("get_cafe_context");
      await runOne("get_cafe_context", {});
      await sleep(SLEEP_BETWEEN_STEPS_MS);
      if (cancelled.current) return;

      setJourneyStep("set_parameters");
      await runOne("set_parameters", {
        patch: {
          prices: { coffee },
          roster: { saturday: { lunch: { barista } } },
        },
      });
      await sleep(SLEEP_BETWEEN_STEPS_MS);
      if (cancelled.current) return;

      setJourneyStep("run_simulation");
      await runOne("run_simulation", { scenarioId: "draft" });
      await sleep(SLEEP_BETWEEN_STEPS_MS);
      if (cancelled.current) return;

      setJourneyStep("read_metrics");
      await runOne("read_metrics", { scenarioId: "draft", detail: "summary" });
      await sleep(SLEEP_BETWEEN_STEPS_MS);
      if (cancelled.current) return;

      setJourneyStep("save_scenario");
      const saved = await runOne("save_scenario", {
        name: "Agent: Saturday push",
        notes: "Coffee up 20c and one more barista on Saturday lunch.",
      });
      await sleep(SLEEP_BETWEEN_STEPS_MS);
      if (cancelled.current) return;

      const savedId = scenarioIdOf(saved);

      setJourneyStep("compare_scenarios");
      await runOne("compare_scenarios", {
        scenarioIds: savedId === null ? ["draft", "baseline"] : [savedId, "draft", "baseline"],
        against: "baseline",
      });

      // `compare_scenarios` is read-only: it answers the question and touches
      // nothing. Putting the new candidate on the owner's charts is a change to
      // what they are looking at, so it is the *panel* — a surface the owner
      // clicked — that does it, attributed to them and written into the
      // transcript so nothing happens off the record.
      if (savedId !== null) {
        useAppStore.getState().toggleCompare(savedId, "ui");
        append({
          name: "(the panel, not a tool) toggle_compare",
          input: { scenarioId: savedId },
          result: {
            ok: true,
            note: "Added the scenario the agent just saved to your comparison charts, exactly as pressing “Compare” on its card would. compare_scenarios itself changed nothing.",
          },
          durationMs: 0,
          via: "useAppStore.toggleCompare (source: ui)",
        });
      }
    } finally {
      setJourneyStep(null);
      setBusy(false);
    }
  };

  const registered = status?.status === "registered";

  return (
    <Sheet
      open={open}
      onClose={close}
      title="Agent tools"
      description={
        registered
          ? "This browser registered all six tools with WebMCP. Everything below runs through document.modelContext.executeTool — exactly the path an agent takes."
          : "This browser has no WebMCP, so the same six tools are exposed on the page as window.tradeoffCafe. Identical functions, identical validation, identical results."
      }
      width={680}
      footer={
        <div className="flex w-full flex-wrap items-center justify-between gap-3">
          {/* Armed, this row is a sentence plus two buttons, which at 680px ran
              past the sheet's 24px gutter. A shorter question and a row that is
              allowed to wrap keep it inside the panel. */}
          <InlineConfirm
            className="max-w-full flex-wrap gap-y-2"
            label="Reset the café to the sample"
            question="Discard everything?"
            confirmLabel="Reset"
            cancelLabel="Keep"
            size="sm"
            onConfirm={() => {
              resetToSample();
              setLog([]);
            }}
          />
          <Button variant="secondary" size="sm" onClick={close}>
            Close
          </Button>
        </div>
      }
    >
      <div className="flex flex-col gap-6">
        {/* The one primary action on this surface. */}
        <Card padding="sm" variant="warm">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="text-[14px] leading-snug" style={{ margin: 0 }}>
                Watch six tool calls drive the whole page.
              </p>
              <p className="caption" style={{ margin: "2px 0 0" }}>
                {journeyStep === null
                  ? "Orient, raise coffee 20c, add a Saturday-lunch barista, run the week, read it, save it, compare it."
                  : `Running ${journeyStep}…`}
              </p>
            </div>
            <Button variant="primary" size="sm" onClick={runJourney} disabled={busy} loading={busy}>
              Run the sample journey
            </Button>
          </div>
        </Card>

        {/* Tool list. Which tools can change the café is the first thing an
            owner wants off this row, so the chip itself carries it: filled ink
            writes, outline reads. Selection is the ring, not the fill. */}
        <div>
          <p className="caption" style={{ margin: "0 0 8px" }}>
            {`${TOOL_DEFINITIONS.length} tools · ink = changes the café · outline = read-only`}
          </p>
          <div className="flex flex-wrap gap-2">
            {TOOL_DEFINITIONS.map((entry) => {
              const active = entry.name === selected;
              const readOnly = entry.annotations.readOnlyHint === true;
              return (
                <button
                  key={entry.name}
                  type="button"
                  onClick={() => selectTool(entry.name)}
                  aria-pressed={active}
                  data-kind={readOnly ? "read-only" : "write"}
                  title={readOnly ? "Read-only: changes nothing" : "Write: changes the café"}
                  className={`num tag ${readOnly ? "tag-soft" : "tag-ink"} cursor-pointer hover:opacity-80 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink`}
                  style={{
                    fontSize: 12,
                    ...(active ? { outline: "2px solid var(--ink)", outlineOffset: 2 } : {}),
                  }}
                >
                  <span className="sr-only">{readOnly ? "Read-only tool: " : "Write tool: "}</span>
                  {entry.name}
                </button>
              );
            })}
          </div>
        </div>

        {/* Selected tool */}
        <Card
          padding="sm"
          eyebrow={
            <span className="num">
              {tool.name} · {tool.annotations.readOnlyHint ? "read-only" : "write"}
              {tool.annotations.untrustedContentHint ? " · untrusted content" : ""}
            </span>
          }
          title={tool.title}
        >
          <div className="flex flex-col gap-4">
            <p className="text-[13px] leading-relaxed text-char" style={{ margin: 0 }}>
              {tool.description}
            </p>

            <div>
              <Button variant="ghost" size="sm" onClick={() => setShowSchema((value) => !value)} aria-expanded={showSchema}>
                {showSchema ? "Hide input schema" : "Show input schema"}
              </Button>
              {showSchema ? (
                <pre className="num mt-2 overflow-x-auto" style={{ ...JSON_BLOCK_STYLE, maxHeight: 260 }}>
                  {pretty(tool.inputSchema)}
                </pre>
              ) : null}
            </div>

            <div className="flex flex-col gap-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="caption" htmlFor="agent-tool-input" style={{ margin: 0 }}>
                  Input JSON
                </label>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    setDraftInput(pretty(tool.example));
                    setInputError(null);
                  }}
                >
                  Use the example
                </Button>
              </div>
              <textarea
                id="agent-tool-input"
                className="input num"
                data-testid="agent-tool-input"
                rows={7}
                spellCheck={false}
                value={draftInput}
                onChange={(event) => setDraftInput(event.target.value)}
                style={{ fontSize: 12, lineHeight: 1.5, resize: "vertical" }}
              />
              {inputError ? (
                <p className="text-[12px]" style={{ margin: 0 }} role="alert">
                  {inputError}
                </p>
              ) : null}
              <div>
                <Button variant="ink" size="sm" onClick={invoke} disabled={busy}>
                  {`Invoke ${tool.name}`}
                </Button>
              </div>
            </div>
          </div>
        </Card>

        {/* Transcript */}
        <div data-testid="agent-tool-log">
          <p className="caption" style={{ margin: "0 0 8px" }}>
            {log.length === 0 ? "No calls yet" : `${log.length} call${log.length === 1 ? "" : "s"}, newest first`}
          </p>
          <div className="flex flex-col">
            {log.map((record, index) => (
              <TranscriptRow key={record.id} record={record} first={index === 0} />
            ))}
          </div>
        </div>
      </div>
    </Sheet>
  );
}

/**
 * One call in the transcript: what was asked, then what came back.
 *
 * The input is what makes a row evidence rather than an anecdote — a reader can
 * see the exact JSON that produced the result underneath it — but it is also the
 * half they already know, so it starts collapsed and the result stays the thing
 * the eye lands on.
 */
function TranscriptRow({ record, first }: { record: InvocationRecord; first: boolean }) {
  const [showInput, setShowInput] = useState(false);

  return (
    <article className="py-3" style={{ borderTop: first ? "none" : "1px solid var(--oat)" }}>
      <header className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <span className="num text-[12px]">{record.name}</span>
        <span className="tag tag-soft" style={{ fontSize: 11, padding: "2px 8px" }}>
          {`${Math.round(record.durationMs)} ms`}
        </span>
        <span className="caption truncate">{record.via}</span>
      </header>

      <div className="mt-1">
        <Button
          variant="ghost"
          size="sm"
          onClick={() => setShowInput((value) => !value)}
          aria-expanded={showInput}
        >
          {showInput ? "Hide input" : "Show input"}
        </Button>
        {showInput ? (
          <pre
            className="num mt-2 overflow-x-auto"
            data-testid="agent-tool-log-input"
            style={{ ...JSON_BLOCK_STYLE, maxHeight: 200 }}
          >
            {pretty(record.input)}
          </pre>
        ) : null}
      </div>

      <pre className="num mt-2 overflow-x-auto" style={JSON_BLOCK_STYLE}>
        {pretty(record.result)}
      </pre>
    </article>
  );
}

/** Digs the new scenario's id out of a `save_scenario` result, if it worked. */
function scenarioIdOf(result: unknown): string | null {
  if (typeof result !== "object" || result === null) return null;
  const record = result as { ok?: unknown; scenario?: unknown };
  if (record.ok !== true) return null;
  const scenario = record.scenario;
  if (typeof scenario !== "object" || scenario === null) return null;
  const id = (scenario as { id?: unknown }).id;
  return typeof id === "string" ? id : null;
}
