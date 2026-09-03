/**
 * `read_metrics` — retrieve structured metrics for a scenario.
 *
 * Read-only from the caller's point of view: it never edits a scenario and it
 * never writes to the activity log. It may still *compute* a result, because a
 * scenario whose parameters have moved since its last run has no honest metrics
 * to report; recomputing is cheaper than answering with stale ones.
 */

import { notFound, ok, resolveScenario, withFreshResult } from "./shared";
import { DRAFT_ID } from "./types";
import type {
  AppState,
  OperationContext,
  OperationOutcome,
  ReadMetricsData,
  ReadMetricsInput,
} from "./types";

const DETAILS: readonly ReadMetricsInput["detail"][] = ["summary", "cells", "full"];

export function readMetrics(
  state: AppState,
  input: ReadMetricsInput,
  ctx: OperationContext,
): OperationOutcome<ReadMetricsData> {
  const scenarioId = input.scenarioId ?? DRAFT_ID;
  const detail = input.detail ?? "summary";

  if (!DETAILS.includes(detail)) {
    return {
      state,
      result: {
        ok: false,
        error: {
          code: "INVALID_INPUT",
          message: `\`detail\` must be one of ${DETAILS.join(", ")}.`,
          details: { received: detail, allowed: DETAILS },
        },
      },
    };
  }

  const target = resolveScenario(state, scenarioId);
  if (!target) return { state, result: notFound(state, scenarioId) };

  const fresh = withFreshResult(state, target, ctx);
  const result = fresh.result;
  const recomputed = fresh.state !== state;

  const data: ReadMetricsData = {
    scenarioId: target.id,
    name: target.name,
    detail,
    summary: result.summary,
    violations: result.violations,
    runs: result.runs,
    seed: result.seed,
    computedAt: result.computedAt,
    ...(detail === "cells" || detail === "full" ? { meanCells: result.meanCells } : {}),
    ...(detail === "full" ? { result } : {}),
  };

  const warnings = [
    ...(recomputed
      ? [`No current result for "${target.id}", so ${result.runs} runs were simulated to answer this.`]
      : []),
    ...result.warnings,
  ];

  return { state: fresh.state, result: ok(data, warnings) };
}
