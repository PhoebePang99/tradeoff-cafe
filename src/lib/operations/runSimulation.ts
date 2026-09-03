/**
 * `run_simulation` — run one or many seeded weeks for a scenario.
 *
 * The engine does the work; this operation decides *which* parameters, how many
 * runs and which seed, stores the result under the scenario's key, and reports
 * the headline summary with the owner's constraint breaches attached.
 */

import { formatAud, formatPercent } from "../format";
import { logActivity, clampRuns, notFound, ok, resolveScenario, resolveSeed, simulateScenario } from "./shared";
import { DRAFT_ID } from "./types";
import type {
  AppState,
  OperationContext,
  OperationOutcome,
  RunSimulationData,
  RunSimulationInput,
} from "./types";

export function runSimulation(
  state: AppState,
  input: RunSimulationInput,
  ctx: OperationContext,
): OperationOutcome<RunSimulationData> {
  const scenarioId = input.scenarioId ?? DRAFT_ID;
  const target = resolveScenario(state, scenarioId);
  if (!target) return { state, result: notFound(state, scenarioId) };

  const { runs, warning } = clampRuns(input.runs, state.runConfig.runs);
  const seed = resolveSeed(input.seed, state.runConfig.seed);

  const result = simulateScenario(state, target, { runs, seed, computedAt: ctx.now });

  const data: RunSimulationData = {
    scenarioId: target.id,
    name: target.name,
    summary: result.summary,
    violations: result.violations,
    runs: result.runs,
    seed: result.seed,
    computedAt: result.computedAt,
  };

  const warnings = [...(warning ? [warning] : []), ...result.warnings];

  const summary = `Ran ${result.runs} seeded week${result.runs === 1 ? "" : "s"} of ${target.name}: ${formatAud(
    result.summary.operatingProfit,
  )} operating profit, ${formatPercent(result.summary.operatingMarginPercent)} margin.`;

  const next: AppState = {
    ...state,
    results: { ...state.results, [target.id]: result },
    activity: logActivity(state, ctx, "runSimulation", summary, target.id),
  };

  return { state: next, result: ok(data, warnings) };
}
