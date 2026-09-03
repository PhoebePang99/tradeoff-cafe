"use client";

/**
 * The one place in the top bar that says an agent can drive this café.
 *
 * Two jobs: report whether the browser actually registered the tools (and make
 * the honest offer to try them here when it did not), and show the last thing an
 * agent did, so a tool call is never something the owner has to go looking for.
 */

import { useSyncExternalStore } from "react";

import { TOOL_NAMES } from "@/lib/webmcp";
import type { ActivityEntry } from "@/lib/operations";
import { useAppStore, useHydrated } from "@/store/appStore";
import { useWebMcpUi } from "./status";

/** `setParameters` → `set_parameters`: the ledger's convention, kept. */
function toolName(operation: ActivityEntry["operation"]): string {
  return operation.replace(/([a-z0-9])([A-Z])/g, "$1_$2").toLowerCase();
}

/** "12 s ago", "4 min ago", "2 h ago" — coarse enough not to need a fast tick. */
function ago(iso: string, now: number): string {
  const at = new Date(iso).getTime();
  if (Number.isNaN(at)) return "";
  const seconds = Math.max(0, Math.round((now - at) / 1000));
  if (seconds < 60) return `${seconds} s ago`;
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes} min ago`;
  return `${Math.round(minutes / 60)} h ago`;
}

/** Ticks every five seconds; the value is stable inside a bucket, as the hook requires. */
const CLOCK_BUCKET_MS = 5000;

function subscribeToClock(onChange: () => void): () => void {
  const timer = setInterval(onChange, CLOCK_BUCKET_MS);
  return () => clearInterval(timer);
}

function clientClock(): number {
  return Math.floor(Date.now() / CLOCK_BUCKET_MS) * CLOCK_BUCKET_MS;
}

/** There is no "now" on the server, so the relative time simply is not drawn. */
function serverClock(): number | null {
  return null;
}

export function AgentToolsChip({ className = "" }: { className?: string }) {
  const hydrated = useHydrated();
  const status = useWebMcpUi((state) => state.status);
  const togglePanel = useWebMcpUi((state) => state.togglePanel);
  const panelOpen = useWebMcpUi((state) => state.panelOpen);
  const lastToolEntry = useAppStore((state) =>
    state.activity.find((entry) => entry.source === "tool"),
  );

  // "12 s ago" is a clock reading, which is an external system, not React
  // state: subscribing to it keeps the server render and the first client
  // render agreeing (both `null`) and re-renders only when the bucket turns.
  const now = useSyncExternalStore(subscribeToClock, clientClock, serverClock);

  const count = status?.tools.length ?? TOOL_NAMES.length;
  const registered = status?.status === "registered";

  const label = !hydrated
    ? `Agent tools · ${count}`
    : registered
      ? `Agent tools · ${count} ready`
      : `Agent tools · ${count} available (this browser has no WebMCP; try them here)`;

  return (
    <div className={`flex min-w-0 flex-col gap-0.5 ${className}`.trim()}>
      <button
        type="button"
        onClick={togglePanel}
        aria-expanded={panelOpen}
        aria-haspopup="dialog"
        data-testid="agent-tools-chip"
        className="tag max-w-full cursor-pointer text-left hover:bg-black/5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
        title={
          registered
            ? "This browser registered the tools with WebMCP. Open the panel to inspect or invoke them."
            : "WebMCP is not available in this browser, so the tools are exposed in the page instead. Open the panel to run them exactly as an agent would."
        }
      >
        <span aria-hidden="true">⌘ </span>
        {label}
      </button>

      {hydrated && lastToolEntry && now !== null ? (
        <p className="caption truncate" style={{ margin: 0 }} data-testid="agent-last-action">
          {`last agent action: ${toolName(lastToolEntry.operation)} · ${ago(lastToolEntry.at, now)}`}
        </p>
      ) : null}
    </div>
  );
}
