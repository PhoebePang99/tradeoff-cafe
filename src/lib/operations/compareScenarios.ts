/**
 * `compare_scenarios` — measure candidates against a reference and say what the
 * trade-off is.
 *
 * Read-only like `readMetrics`: it may run simulations that were missing, but it
 * never edits a scenario and never writes to the activity log.
 *
 * The recommendation deliberately refuses to average things away. A candidate
 * qualifies only if it breaks nothing — no hard rule, none of the owner's own
 * limits — and among those the highest weekly operating profit wins. When
 * nothing qualifies the answer says so and names what stands in the way, which
 * is the sentence an agent needs in order to try again.
 */

import { HEADLINE_METRIC_KEYS } from "../engine/aggregate";
import { describeDeltas, tradeoffSentences, violationSource } from "../engine/explain";
import { formatAud } from "../format";
import { METRIC_KEYS } from "../model/types";
import type { ConstraintViolation, MetricDelta, MetricKey } from "../model/types";
import { fail, ok, resolveScenario, withFreshResult } from "./shared";
import type { ResolvedScenario } from "./shared";
import { BASELINE_ID, MAX_COMPARE_SCENARIOS, MIN_COMPARE_SCENARIOS } from "./types";
import type {
  AppState,
  ComparisonCandidate,
  CompareScenariosData,
  CompareScenariosInput,
  OperationContext,
  OperationOutcome,
} from "./types";

const METRIC_KEY_SET: ReadonlySet<string> = new Set(METRIC_KEYS);

function orderDeltas(all: readonly MetricDelta[], metrics: readonly MetricKey[]): MetricDelta[] {
  const byMetric = new Map(all.map((delta) => [delta.metric, delta]));
  return metrics
    .map((metric) => byMetric.get(metric))
    .filter((delta): delta is MetricDelta => delta !== undefined);
}

/**
 * A candidate is eligible when it breaks nothing hard and none of the owner's
 * own limits.
 *
 * Award warnings (a shift below the casual minimum engagement, say) deliberately
 * do *not* disqualify it: they are the law's rule about how a shift is written,
 * not the owner's answer to "what would I accept?", and the sample café's own
 * baseline carries one. Treating them as disqualifying would mean no scenario
 * was ever recommendable, including the café as it trades today. They are still
 * reported on the candidate and spoken in the recommendation.
 */
function blockingViolations(
  violations: readonly ConstraintViolation[],
): ConstraintViolation[] {
  return violations.filter(
    (violation) => violation.severity === "hard" || violationSource(violation) === "owner",
  );
}

function employmentWarnings(violations: readonly ConstraintViolation[]): ConstraintViolation[] {
  return violations.filter(
    (violation) => violation.severity !== "hard" && violationSource(violation) === "award",
  );
}

function recommendationFor(
  candidates: readonly ComparisonCandidate[],
  referenceId: string,
  referenceName: string,
  referenceProfit: number,
): string {
  const clean = candidates.filter((candidate) => candidate.satisfiesConstraints);

  if (clean.length > 0) {
    const best = clean.reduce((winner, candidate) =>
      candidate.summary.operatingProfit > winner.summary.operatingProfit ? candidate : winner,
    );

    // The reference can be in the field — a caller with one candidate puts it
    // there so the honest answer, "keep trading as you are", stays available.
    // Measuring it against itself would say "level with itself", so it speaks
    // for itself instead.
    if (best.scenarioId === referenceId) {
      const awardHere = employmentWarnings(best.violations);
      return `Keep trading as you are: nothing else compared beats ${referenceName} at ${formatAud(
        referenceProfit,
      )} a week without breaking one of the owner's non-negotiables.${
        awardHere.length > 0 ? ` It still needs a rostering fix: ${awardHere[0].message}` : ""
      }`;
    }

    const gap = best.summary.operatingProfit - referenceProfit;
    const against =
      Math.round(gap) === 0
        ? `level with ${referenceName}`
        : `${formatAud(Math.abs(gap))} ${gap > 0 ? "more" : "less"} than ${referenceName}`;
    const award = employmentWarnings(best.violations);
    return `${best.name} is the pick: it breaks none of the owner's non-negotiables and earns ${formatAud(
      best.summary.operatingProfit,
    )} a week, ${against}.${
      award.length > 0 ? ` It still needs a rostering fix: ${award[0].message}` : ""
    }`;
  }

  const strongest = candidates.reduce((winner, candidate) =>
    candidate.summary.operatingProfit > winner.summary.operatingProfit ? candidate : winner,
  );
  const blocker = blockingViolations(strongest.violations)[0];
  return `None of the ${candidates.length} scenarios compared satisfy the owner's non-negotiables. ${
    strongest.name
  } earns the most at ${formatAud(strongest.summary.operatingProfit)} a week${
    blocker ? `, but ${blocker.message.charAt(0).toLowerCase()}${blocker.message.slice(1)}` : "."
  }`;
}

export function compareScenarios(
  state: AppState,
  input: CompareScenariosInput,
  ctx: OperationContext,
): OperationOutcome<CompareScenariosData> {
  const ids = input.scenarioIds;

  if (!Array.isArray(ids) || ids.some((id) => typeof id !== "string")) {
    return {
      state,
      result: fail("INVALID_INPUT", "`scenarioIds` must be an array of scenario ids."),
    };
  }
  if (ids.length < MIN_COMPARE_SCENARIOS || ids.length > MAX_COMPARE_SCENARIOS) {
    return {
      state,
      result: fail(
        "INVALID_INPUT",
        `Compare between ${MIN_COMPARE_SCENARIOS} and ${MAX_COMPARE_SCENARIOS} scenarios; ${ids.length} were given.`,
        { scenarioIds: ids },
      ),
    };
  }
  const duplicates = ids.filter((id, index) => ids.indexOf(id) !== index);
  if (duplicates.length > 0) {
    return {
      state,
      result: fail("INVALID_INPUT", `Each scenario may appear once; repeated: ${[...new Set(duplicates)].join(", ")}.`, {
        duplicates: [...new Set(duplicates)],
      }),
    };
  }

  const referenceId = input.against ?? BASELINE_ID;
  const reference = resolveScenario(state, referenceId);
  const resolved: ResolvedScenario[] = [];
  const missing: string[] = [];
  for (const id of ids) {
    const scenario = resolveScenario(state, id);
    if (scenario) resolved.push(scenario);
    else missing.push(id);
  }
  if (!reference) missing.push(referenceId);

  if (missing.length > 0 || !reference) {
    return {
      state,
      result: fail("NOT_FOUND", `Unknown scenario id${missing.length === 1 ? "" : "s"}: ${missing.join(", ")}.`, {
        missing,
        knownScenarioIds: [
          "draft",
          BASELINE_ID,
          ...state.scenarios.map((scenario) => scenario.id),
        ],
      }),
    };
  }

  const requestedMetrics = input.metrics;
  if (requestedMetrics !== undefined) {
    const unknown = requestedMetrics.filter((metric) => !METRIC_KEY_SET.has(metric));
    if (unknown.length > 0) {
      return {
        state,
        result: fail("INVALID_INPUT", `Unknown metric key${unknown.length === 1 ? "" : "s"}: ${unknown.join(", ")}.`, {
          unknown,
          validMetrics: METRIC_KEYS,
        }),
      };
    }
  }
  const metrics = requestedMetrics ?? HEADLINE_METRIC_KEYS;

  let working = state;
  const referenceRun = withFreshResult(working, reference, ctx, state.runConfig);
  working = referenceRun.state;

  const candidates: ComparisonCandidate[] = [];
  for (const scenario of resolved) {
    const run = withFreshResult(working, scenario, ctx, state.runConfig);
    working = run.state;

    const deltas = orderDeltas(
      describeDeltas(referenceRun.result.summary, run.result.summary),
      metrics,
    );
    const violations = run.result.violations;

    candidates.push({
      scenarioId: scenario.id,
      name: scenario.name,
      summary: run.result.summary,
      deltas,
      violations,
      tradeoffs: tradeoffSentences(deltas, violations),
      satisfiesConstraints: blockingViolations(violations).length === 0,
    });
  }

  const data: CompareScenariosData = {
    reference: {
      scenarioId: reference.id,
      name: reference.name,
      summary: referenceRun.result.summary,
      violations: referenceRun.result.violations,
    },
    candidates,
    recommendation: recommendationFor(
      candidates,
      reference.id,
      reference.name,
      referenceRun.result.summary.operatingProfit,
    ),
    runs: referenceRun.result.runs,
    seed: referenceRun.result.seed,
  };

  return { state: working, result: ok(data) };
}
