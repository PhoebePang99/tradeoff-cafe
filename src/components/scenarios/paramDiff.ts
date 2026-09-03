/**
 * What separates the working draft from the scenario it came from.
 *
 * This is a *parameter* diff, not a metric one: it compares the levers the owner
 * moved, which is the only number in this area the model does not already carry.
 * Every path, label and bound comes from `src/lib/model/constraints.ts`, and
 * every value is printed through `src/lib/format.ts`, so a change reads here
 * exactly as it reads on the lever itself.
 *
 * Pure TypeScript — no React, no store.
 */

import { describeParameterPath, getParameterValue, listParameterPaths } from "@/lib/model/constraints";
import type { ParameterValue } from "@/lib/model/constraints";
import type { ParameterKind, ParameterPath, ScenarioParameters } from "@/lib/model/types";
import { formatAud, formatCount, formatTime } from "@/lib/format";

export interface ParameterChange {
  path: ParameterPath;
  /** Owner-facing name of the lever, e.g. "Saturday lunch — barista". */
  label: string;
  kind: ParameterKind;
  from: ParameterValue;
  to: ParameterValue;
}

const PARAMETER_PATHS: readonly ParameterPath[] = listParameterPaths();

/** Money and quarter-hours are compared with a little slack, as elsewhere. */
const EPSILON = 1e-9;

/** A lever's value in its own units: "$5.60", "6:30 am", "2", "1.10×", "closed". */
export function formatParameterValue(kind: ParameterKind, value: ParameterValue): string {
  if (typeof value === "boolean") return value ? "open" : "closed";
  switch (kind) {
    case "price":
      return formatAud(value, { decimals: 2 });
    case "tradingTime":
      return formatTime(value);
    case "prep":
      return `${formatCount(value, 2)}×`;
    case "headcount":
    case "tradingOpen":
      return formatCount(value);
  }
}

/** "Coffee price $5.20 → $5.60" — one line an owner can check against the menu. */
export function describeChange(change: ParameterChange): string {
  return `${change.label} ${formatParameterValue(change.kind, change.from)} → ${formatParameterValue(
    change.kind,
    change.to,
  )}`;
}

/** Every leaf where `to` differs from `from`, in the model's own path order. */
export function diffParameters(
  from: ScenarioParameters,
  to: ScenarioParameters,
): ParameterChange[] {
  const changes: ParameterChange[] = [];

  for (const path of PARAMETER_PATHS) {
    const before = getParameterValue(from, path);
    const after = getParameterValue(to, path);
    if (before === undefined || after === undefined) continue;
    if (typeof before === "number" && typeof after === "number") {
      if (Math.abs(before - after) <= EPSILON) continue;
    } else if (before === after) {
      continue;
    }

    const info = describeParameterPath(path);
    if (!info) continue;
    changes.push({ path, label: info.label, kind: info.kind, from: before, to: after });
  }

  return changes;
}
