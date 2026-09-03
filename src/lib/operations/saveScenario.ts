/**
 * `save_scenario` — keep a named candidate without disturbing the baseline.
 *
 * Three shapes of save, one operation: a new candidate, an update to an
 * existing one, and promotion of a candidate to "how the café trades now".
 * The baseline keeps the reserved id `baseline` through all of them, so every
 * stored result and every comparison keyed on it stays addressable.
 *
 * Promoting a *saved* candidate consumes it: it is the baseline now, and a copy
 * of it left sitting in the library would be a second card with the same name
 * and the same week, still offering to promote itself. Promoting the draft or a
 * supplied set of parameters takes nothing away.
 *
 * Promotion is also the one write that can lose work that was never the
 * caller's to lose: the week the café actually trades today. So the outgoing
 * baseline steps sideways into the library as "<name> (previous)", carrying its
 * result with it, and only disappears when it described the very same week as
 * the scenario replacing it.
 */

import { cloneParameters } from "../engine/aggregate";
import { clampToBounds } from "../model/constraints";
import type { Scenario, SimulationResult } from "../model/types";
import {
  carryResultAcross,
  fail,
  isScenarioParametersShape,
  logActivity,
  notFound,
  ok,
  parametersEqual,
  resolveScenario,
} from "./shared";
import { BASELINE_ID, DRAFT_ID, MAX_SCENARIO_NAME_LENGTH } from "./types";
import type {
  AppState,
  OperationContext,
  OperationOutcome,
  SaveScenarioData,
  SaveScenarioInput,
} from "./types";

/**
 * "Current operation (previous)", or "… (previous 2)" when a promotion has
 * already used that name. Truncated so the result still fits the name field an
 * owner would have to type it into.
 */
function previousBaselineName(name: string, taken: ReadonlySet<string>): string {
  for (let attempt = 1; attempt <= 99; attempt += 1) {
    const suffix = attempt === 1 ? " (previous)" : ` (previous ${attempt})`;
    const stem = name.slice(0, Math.max(1, MAX_SCENARIO_NAME_LENGTH - suffix.length)).trimEnd();
    const candidate = `${stem}${suffix}`;
    if (!taken.has(candidate)) return candidate;
  }
  return name.slice(0, MAX_SCENARIO_NAME_LENGTH);
}

export function saveScenario(
  state: AppState,
  input: SaveScenarioInput,
  ctx: OperationContext,
): OperationOutcome<SaveScenarioData> {
  if (typeof input.name !== "string") {
    return {
      state,
      result: fail("INVALID_INPUT", "`name` is required and must be a string.", {
        received: typeof input.name,
      }),
    };
  }

  const name = input.name.trim();
  if (name.length === 0) {
    return { state, result: fail("INVALID_INPUT", "A scenario needs a name.") };
  }
  if (name.length > MAX_SCENARIO_NAME_LENGTH) {
    return {
      state,
      result: fail(
        "INVALID_INPUT",
        `A scenario name may be at most ${MAX_SCENARIO_NAME_LENGTH} characters; this one is ${name.length}.`,
        { name, maxLength: MAX_SCENARIO_NAME_LENGTH },
      ),
    };
  }

  const notes = typeof input.notes === "string" ? input.notes.trim() : undefined;

  // Parameters may be supplied outright — that is how an import becomes a
  // scenario without first writing through the owner's working draft.
  if (input.params !== undefined && !isScenarioParametersShape(input.params)) {
    return {
      state,
      result: fail(
        "INVALID_INPUT",
        "`params` is not a complete set of scenario parameters (prices, prep, hours and roster for every day).",
      ),
    };
  }

  const fromId = input.fromScenarioId ?? DRAFT_ID;
  const source = resolveScenario(state, fromId);
  if (!source) return { state, result: notFound(state, fromId) };

  const setAsBaseline = input.setAsBaseline === true;
  const overwriteId = input.overwriteId;

  // Two contradictory instructions in one call: refuse rather than guess which
  // one the caller meant.
  if (setAsBaseline && overwriteId !== undefined && overwriteId !== BASELINE_ID) {
    return {
      state,
      result: fail(
        "CONFLICT",
        `Cannot both overwrite scenario "${overwriteId}" and set these parameters as the baseline in one call.`,
        { overwriteId, setAsBaseline },
      ),
    };
  }

  const params =
    input.params === undefined
      ? cloneParameters(source.params)
      : clampToBounds(cloneParameters(input.params));

  // A supplied set of parameters is nobody's copy, so the draft that happened to
  // be the default `fromScenarioId` has not found a home and stays as it was.
  const sourceIsDraft = source.kind === "draft" && input.params === undefined;

  const targetsBaseline = setAsBaseline || overwriteId === BASELINE_ID;

  // Moving the baseline is the owner's decision. A tool call may ask for it —
  // `save_scenario` turns that into a pending approval the owner answers on
  // screen — but it may never perform it, by whichever route it is spelled.
  if (targetsBaseline && ctx.source === "tool") {
    return {
      state,
      result: fail(
        "CONFLICT",
        `Only the café owner can change the baseline. Save the week as a candidate and ask for it with \`setAsBaseline\`, which queues an approval for them to answer on screen.`,
        { overwriteId, setAsBaseline, source: ctx.source },
      ),
    };
  }

  let next: AppState;
  let scenario: Scenario;
  let replacedId: string | undefined;
  // Set when a saved candidate was the thing promoted: it has *become* the
  // baseline, so leaving it in the library too would show the owner two cards
  // with the same name and the same figures, one of them still offering to make
  // itself the baseline.
  let promotedFromScenarioId: string | undefined;
  // The outgoing baseline, kept as a candidate so promotion is reversible.
  let keptPreviousBaseline: Scenario | undefined;

  if (targetsBaseline) {
    scenario = {
      ...state.baseline,
      id: BASELINE_ID,
      name,
      ...(notes === undefined ? {} : { notes }),
      params,
      updatedAt: ctx.now,
      isBaseline: true,
    };
    replacedId = BASELINE_ID;
    promotedFromScenarioId =
      source.kind === "scenario" && input.params === undefined ? source.id : undefined;

    const outgoing = state.baseline;
    const outgoingResult: SimulationResult | undefined = state.results[BASELINE_ID];
    // Nothing is lost when the new baseline trades exactly the way the old one
    // did, and a card identical to the baseline is only clutter.
    const survivors = state.scenarios.filter(
      (candidate) => candidate.id !== promotedFromScenarioId,
    );
    if (!parametersEqual(outgoing.params, params)) {
      keptPreviousBaseline = {
        ...outgoing,
        id: ctx.idGen(),
        name: previousBaselineName(
          outgoing.name,
          new Set(survivors.map((candidate) => candidate.name)),
        ),
        updatedAt: ctx.now,
        isBaseline: false,
      };
    }

    let results = carryResultAcross(state.results, source.id, BASELINE_ID, params);
    if (promotedFromScenarioId !== undefined) {
      const remaining = { ...results };
      delete remaining[promotedFromScenarioId];
      results = remaining;
    }
    // The week the old baseline produced is still true of the card it becomes,
    // so the library shows figures rather than "simulating…".
    if (
      keptPreviousBaseline !== undefined &&
      outgoingResult !== undefined &&
      parametersEqual(outgoingResult.params, outgoing.params)
    ) {
      results = {
        ...results,
        [keptPreviousBaseline.id]: { ...outgoingResult, scenarioId: keptPreviousBaseline.id },
      };
    }

    const scenarios =
      keptPreviousBaseline === undefined ? survivors : [...survivors, keptPreviousBaseline];

    next = {
      ...state,
      baseline: scenario,
      results,
      scenarios,
      ...(promotedFromScenarioId === undefined
        ? {}
        : {
            // Every reference to the id that has just gone follows it up, so no
            // panel is left pointing at a scenario that no longer exists.
            compareIds: state.compareIds.filter((id) => id !== promotedFromScenarioId),
            selectedScenarioId:
              state.selectedScenarioId === promotedFromScenarioId
                ? null
                : state.selectedScenarioId,
            draft:
              state.draft.sourceScenarioId === promotedFromScenarioId
                ? { ...state.draft, sourceScenarioId: BASELINE_ID }
                : state.draft,
          }),
    };
  } else if (overwriteId !== undefined) {
    const existing = state.scenarios.find((candidate) => candidate.id === overwriteId);
    if (!existing) return { state, result: notFound(state, overwriteId) };
    scenario = {
      ...existing,
      name,
      ...(notes === undefined ? {} : { notes }),
      params,
      updatedAt: ctx.now,
    };
    replacedId = overwriteId;
    next = {
      ...state,
      scenarios: state.scenarios.map((candidate) =>
        candidate.id === overwriteId ? scenario : candidate,
      ),
      results: carryResultAcross(state.results, source.id, overwriteId, params),
    };
  } else {
    const id = ctx.idGen();
    scenario = {
      id,
      name,
      ...(notes === undefined ? {} : { notes }),
      params,
      createdAt: ctx.now,
      updatedAt: ctx.now,
      isBaseline: false,
    };
    next = {
      ...state,
      scenarios: [...state.scenarios, scenario],
      results: carryResultAcross(state.results, source.id, id, params),
    };
  }

  // The draft has found a home: it is now a view of the scenario just saved,
  // and no longer carries unsaved changes.
  if (sourceIsDraft) {
    next = {
      ...next,
      draft: { ...next.draft, sourceScenarioId: scenario.id, dirty: false },
    };
  }

  const summary = targetsBaseline
    ? `"${name}" is now the baseline the café is measured against.${
        promotedFromScenarioId === undefined
          ? ""
          : " It moved up out of the library, so it is no longer a candidate."
      }${
        keptPreviousBaseline === undefined
          ? ""
          : ` The previous baseline is kept as "${keptPreviousBaseline.name}".`
      }`
    : replacedId !== undefined
      ? `Scenario "${name}" updated.`
      : `Scenario "${name}" saved.`;

  next = { ...next, activity: logActivity(next, ctx, "saveScenario", summary, scenario.id) };

  const data: SaveScenarioData = {
    scenario,
    ...(replacedId === undefined ? {} : { replacedId }),
    ...(promotedFromScenarioId === undefined ? {} : { promotedFromScenarioId }),
    ...(keptPreviousBaseline === undefined
      ? {}
      : { keptPreviousBaselineId: keptPreviousBaseline.id }),
  };

  const warnings = targetsBaseline
    ? [
        keptPreviousBaseline === undefined
          ? "The previous baseline described this same week, so there was nothing to keep."
          : `The previous baseline was kept as the candidate "${keptPreviousBaseline.name}", so it can be put back.`,
        ...(promotedFromScenarioId === undefined
          ? []
          : [
              `Scenario "${promotedFromScenarioId}" is now the baseline and has been removed from the saved candidates.`,
            ]),
      ]
    : [];

  return { state: next, result: ok(data, warnings) };
}
