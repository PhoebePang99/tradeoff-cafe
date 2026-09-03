/**
 * `set_parameters` — change permitted scenario inputs.
 *
 * The whole point of this operation is that a refusal teaches. A patch is not
 * accepted or rejected as a block: every leaf is judged on its own and comes
 * back with a sentence saying why, so an agent that asked for a locked Saturday
 * and an $18 coffee learns both facts in one call instead of guessing.
 *
 * Only a *malformed* patch (keys that address nothing, or values of the wrong
 * kind) is refused outright, because there is nothing there to apply.
 */

import { formatAud, formatTime } from "../format";
import {
  clampValueToBounds,
  describeParameterPath,
  getParameterValue,
  isParameterPath,
  isPathLocked,
  listParameterPaths,
  setParameterValue,
  validateParameters,
} from "../model/constraints";
import type { ParameterValue } from "../model/constraints";
import type {
  ConstraintViolation,
  ParameterPath,
  ParameterPathInfo,
  ScenarioParameters,
} from "../model/types";
import { fail, invalidateResult, logActivity, notFound, ok, resolveScenario } from "./shared";
import { BASELINE_ID, DRAFT_ID } from "./types";
import type {
  AppState,
  OperationContext,
  OperationOutcome,
  RejectedParameter,
  SetParametersData,
  SetParametersInput,
} from "./types";

/* ------------------------------------------------------------------ *
 * Reading the patch
 * ------------------------------------------------------------------ */

const LEAF_PATHS: readonly ParameterPath[] = listParameterPaths();
const LEAF_ORDER = new Map(LEAF_PATHS.map((path, index) => [path, index]));

/** Every dotted prefix that has leaves beneath it, e.g. "roster.weekday". */
const BRANCH_PATHS: ReadonlySet<string> = new Set(
  LEAF_PATHS.flatMap((path) => {
    const parts = path.split(".");
    return parts.slice(0, -1).map((_, index) => parts.slice(0, index + 1).join("."));
  }),
);

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

interface PatchLeaf {
  path: ParameterPath;
  value: unknown;
}

interface FlattenedPatch {
  leaves: PatchLeaf[];
  unknownPaths: string[];
}

function flattenPatch(node: Record<string, unknown>, prefix: string, out: FlattenedPatch): void {
  for (const [key, value] of Object.entries(node)) {
    const path = prefix === "" ? key : `${prefix}.${key}`;
    // `undefined` is what a partially-filled object literal leaves behind; it is
    // an absent instruction, not a bad one.
    if (value === undefined) continue;
    if (isParameterPath(path)) {
      out.leaves.push({ path, value });
      continue;
    }
    if (BRANCH_PATHS.has(path) && isPlainObject(value)) {
      flattenPatch(value, path, out);
      continue;
    }
    out.unknownPaths.push(path);
  }
}

/** A leaf's value must be a boolean for `hours.<day>.open` and a number elsewhere. */
function hasWrongType(info: ParameterPathInfo, value: unknown): boolean {
  return info.kind === "tradingOpen" ? typeof value !== "boolean" : typeof value !== "number";
}

function typeNameOf(value: unknown): string {
  if (value === null) return "null";
  if (Array.isArray(value)) return "array";
  return typeof value;
}

/* ------------------------------------------------------------------ *
 * Judging one leaf
 * ------------------------------------------------------------------ */

/** Values are spoken in their own units so a refusal is readable on its own. */
function describeValue(info: ParameterPathInfo, value: ParameterValue): string {
  if (typeof value === "boolean") return value ? "open" : "closed";
  switch (info.kind) {
    case "price":
      return formatAud(value, { decimals: 2 });
    case "tradingTime":
      return formatTime(value);
    case "headcount":
      return `${value}`;
    case "prep":
      return `${value}× forecast demand`;
    default:
      return `${value}`;
  }
}

/**
 * How far off the step grid a number may be and still count as on it.
 *
 * Binary floating point does not hold 5.8 exactly, and a value that has been
 * through arithmetic — or through a JSON round trip — can arrive a hair off.
 * Anything inside this is the step it is trying to be; anything outside it is a
 * different number and is refused with a sentence.
 */
const STEP_TOLERANCE = 1e-9;

function boundsReason(info: ParameterPathInfo, value: number): string | null {
  const bounds = info.bounds;
  if (!bounds) return null;

  if (!Number.isFinite(value)) {
    return `${info.label} must be a real number; "${value}" is not one.`;
  }
  if (value < bounds.min || value > bounds.max) {
    const low = describeValue(info, bounds.min);
    const high = describeValue(info, bounds.max);
    return `${info.label} must be between ${low} and ${high}; ${describeValue(info, value)} is outside that range.`;
  }
  // Off-step values are refused rather than snapped: an owner who typed 5.63
  // should be told the menu moves in 10c steps, not quietly given 5.60.
  const snapped = clampValueToBounds(info.path, value);
  if (typeof snapped === "number" && Math.abs(snapped - value) > STEP_TOLERANCE) {
    if (info.integer) {
      return `${info.label} must be a whole number of people; ${value} is not.`;
    }
    // The requested number is printed raw on the left: formatting it as $5.80
    // when $5.80 is also the nearest allowed value reads as a refusal of the
    // very value being offered.
    return `${info.label} moves in steps of ${bounds.step}; ${value} falls between steps (nearest allowed: ${describeValue(info, snapped)}).`;
  }
  return null;
}

/**
 * An accepted number, moved onto its step exactly.
 *
 * `boundsReason` has already agreed the value is on the grid to within
 * `STEP_TOLERANCE`, so this only kills the float dust: 5.8000000001 is stored
 * as 5.8. Without it a lever could sit a fraction off a step it was never
 * refused for, and every screen that formats it would round the evidence away.
 */
function snapAccepted(info: ParameterPathInfo, value: number): number {
  if (!info.bounds) return value;
  const snapped = clampValueToBounds(info.path, value);
  return typeof snapped === "number" ? snapped : value;
}

/* ------------------------------------------------------------------ *
 * Structural repair
 * ------------------------------------------------------------------ */

/**
 * The only cross-field rules a single leaf can break: the shape of the trading
 * day itself. Everything else bounds cannot express — an empty roster, most
 * obviously — is left to run and report itself, because "here is what closing
 * the kitchen would do" is a question the owner is entitled to ask and the
 * engine is built to answer.
 */
const STRUCTURAL_CODES: ReadonlySet<string> = new Set([
  "HOURS_CLOSE_BEFORE_OPEN",
  "TRADING_SPAN_TOO_SHORT",
  "TRADING_SPAN_TOO_LONG",
]);

function structuralSignatures(params: ScenarioParameters): Set<string> {
  const signatures = new Set<string>();
  for (const violation of validateParameters(params).violations) {
    if (violation.severity === "hard" && STRUCTURAL_CODES.has(violation.code)) {
      signatures.add(`${violation.code}@${violation.path ?? ""}`);
    }
  }
  return signatures;
}

function newStructuralViolations(
  before: Set<string>,
  params: ScenarioParameters,
): ConstraintViolation[] {
  return validateParameters(params).violations.filter(
    (violation) =>
      violation.severity === "hard" &&
      STRUCTURAL_CODES.has(violation.code) &&
      !before.has(`${violation.code}@${violation.path ?? ""}`),
  );
}

/* ------------------------------------------------------------------ *
 * The operation
 * ------------------------------------------------------------------ */

export function setParameters(
  state: AppState,
  input: SetParametersInput,
  ctx: OperationContext,
): OperationOutcome<SetParametersData> {
  const scenarioId = input.scenarioId ?? DRAFT_ID;
  const target = resolveScenario(state, scenarioId);
  if (!target) return { state, result: notFound(state, scenarioId) };

  if (!isPlainObject(input.patch)) {
    return {
      state,
      result: fail(
        "INVALID_INPUT",
        "`patch` must be an object shaped like a subset of the scenario parameters.",
        { received: typeNameOf(input.patch) },
      ),
    };
  }

  const flattened: FlattenedPatch = { leaves: [], unknownPaths: [] };
  flattenPatch(input.patch, "", flattened);

  if (flattened.unknownPaths.length > 0) {
    return {
      state,
      result: fail(
        "INVALID_INPUT",
        `The patch addresses ${flattened.unknownPaths.length} path${
          flattened.unknownPaths.length === 1 ? "" : "s"
        } that do not exist: ${flattened.unknownPaths.join(", ")}. Nothing was applied.`,
        { unknownPaths: flattened.unknownPaths, validPaths: LEAF_PATHS },
      ),
    };
  }

  const wrongTypes = flattened.leaves
    .map((leaf) => ({ leaf, info: describeParameterPath(leaf.path) }))
    .filter((entry) => entry.info !== undefined && hasWrongType(entry.info, entry.leaf.value))
    .map((entry) => ({ path: entry.leaf.path, expected: entry.info?.kind === "tradingOpen" ? "boolean" : "number", received: typeNameOf(entry.leaf.value) }));

  if (wrongTypes.length > 0) {
    return {
      state,
      result: fail(
        "INVALID_INPUT",
        `The patch carries ${wrongTypes.length} value${wrongTypes.length === 1 ? "" : "s"} of the wrong type: ${wrongTypes
          .map((entry) => `${entry.path} expects a ${entry.expected}, received ${entry.received}`)
          .join("; ")}. Nothing was applied.`,
        { wrongTypes },
      ),
    };
  }

  if (flattened.leaves.length === 0) {
    return {
      state,
      result: fail("INVALID_INPUT", "The patch is empty; there is nothing to change.", {
        validPaths: LEAF_PATHS,
      }),
    };
  }

  // Canonical order, so the same patch always produces the same report no matter
  // how its keys were written.
  const leaves = [...flattened.leaves].sort(
    (a, b) => (LEAF_ORDER.get(a.path) ?? 0) - (LEAF_ORDER.get(b.path) ?? 0),
  );

  const rejected: RejectedParameter[] = [];
  const accepted: PatchLeaf[] = [];

  for (const leaf of leaves) {
    const info = describeParameterPath(leaf.path);
    if (!info) continue; // unreachable: isParameterPath already vouched for it
    const current = getParameterValue(target.params, leaf.path);

    if (isPathLocked(leaf.path, state.locks)) {
      const lock = state.locks.find(
        (candidate) => leaf.path === candidate || leaf.path.startsWith(`${candidate}.`) || candidate.startsWith(`${leaf.path}.`),
      );
      rejected.push({
        path: leaf.path,
        code: "LOCKED_PARAMETER",
        reason: `${info.label} is locked${lock && lock !== leaf.path ? ` by the lock on "${lock}"` : ""} and cannot be changed until the owner unlocks it.`,
        ...(typeof leaf.value === "number" || typeof leaf.value === "boolean"
          ? { requested: leaf.value }
          : {}),
        ...(current === undefined ? {} : { current }),
      });
      continue;
    }

    if (typeof leaf.value === "number") {
      const reason = boundsReason(info, leaf.value);
      if (reason) {
        rejected.push({
          path: leaf.path,
          code: "OUT_OF_BOUNDS",
          reason,
          requested: leaf.value,
          ...(current === undefined ? {} : { current }),
        });
        continue;
      }
      // Accepted, so it is on the grid already to within float dust. Store the
      // grid value itself, so a stored lever is always exactly on a step.
      accepted.push({ path: leaf.path, value: snapAccepted(info, leaf.value) });
      continue;
    }

    accepted.push(leaf);
  }

  const before = structuralSignatures(target.params);

  let params = target.params;
  for (const leaf of accepted) {
    params = setParameterValue(params, leaf.path, leaf.value as ParameterValue);
  }

  // Optimistic first: a patch that moves opening *and* closing time is legal as
  // a pair even though either half alone would invert the day. Only if the whole
  // set breaks something structural do we find out which leaf to blame.
  const applied: PatchLeaf[] = [];
  if (newStructuralViolations(before, params).length > 0) {
    params = target.params;
    for (const leaf of accepted) {
      const candidate = setParameterValue(params, leaf.path, leaf.value as ParameterValue);
      const broken = newStructuralViolations(before, candidate);
      if (broken.length > 0) {
        const info = describeParameterPath(leaf.path);
        const current = getParameterValue(params, leaf.path);
        rejected.push({
          path: leaf.path,
          code: "CONSTRAINT_VIOLATION",
          reason: `${info?.label ?? leaf.path} was not changed: ${broken[0].message}`,
          ...(typeof leaf.value === "number" || typeof leaf.value === "boolean"
            ? { requested: leaf.value }
            : {}),
          ...(current === undefined ? {} : { current }),
        });
        continue;
      }
      params = candidate;
      applied.push(leaf);
    }
  } else {
    applied.push(...accepted);
  }

  rejected.sort((a, b) => (LEAF_ORDER.get(a.path) ?? 0) - (LEAF_ORDER.get(b.path) ?? 0));

  const appliedPaths = applied.map((leaf) => leaf.path);
  const data: SetParametersData = {
    scenarioId: target.id,
    applied: appliedPaths,
    rejected,
    params,
  };

  const warnings: string[] = [];
  if (rejected.length > 0) {
    warnings.push(
      `${rejected.length} of ${leaves.length} requested change${leaves.length === 1 ? "" : "s"} ${
        rejected.length === 1 ? "was" : "were"
      } rejected; see \`rejected\` for the reason on each.`,
    );
  }

  if (appliedPaths.length === 0) {
    return { state, result: ok(data, warnings) };
  }

  const summary = `${appliedPaths.length} parameter${appliedPaths.length === 1 ? "" : "s"} changed on ${target.name}${
    rejected.length > 0 ? `, ${rejected.length} rejected` : ""
  }.`;

  // What actually moved, in the owner's own words and units, so the visible log
  // reads "Coffee price → $5.60" rather than "1 parameter changed".
  const details = applied.map((leaf) => {
    const info = describeParameterPath(leaf.path);
    if (!info) return leaf.path;
    return `${info.label} → ${describeValue(info, leaf.value as ParameterValue)}`;
  });

  let next: AppState;
  if (target.kind === "draft") {
    next = {
      ...state,
      draft: { ...state.draft, params, dirty: true },
      results: invalidateResult(state.results, DRAFT_ID),
    };
  } else if (target.kind === "baseline") {
    next = {
      ...state,
      baseline: { ...state.baseline, params, updatedAt: ctx.now },
      results: invalidateResult(state.results, BASELINE_ID),
    };
  } else {
    next = {
      ...state,
      scenarios: state.scenarios.map((scenario) =>
        scenario.id === target.id ? { ...scenario, params, updatedAt: ctx.now } : scenario,
      ),
      results: invalidateResult(state.results, target.id),
    };
  }

  next = {
    ...next,
    activity: logActivity(next, ctx, "setParameters", summary, target.id, details),
  };

  return { state: next, result: ok(data, warnings) };
}
