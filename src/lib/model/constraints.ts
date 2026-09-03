/**
 * Parameter paths, bounds, structural validation and owner-constraint checks.
 *
 * Two very different kinds of rule live here and must not be confused:
 *
 *  - **Hard structural rules** describe parameter sets the simulation cannot
 *    meaningfully run (close before open, half a barista, a negative price).
 *    They are rejected.
 *  - **Soft rules** are the owner's own limits and award warnings. They never
 *    block a run; they come back as structured violations so a person or an
 *    agent can decide what to do about them.
 */

import { casualMinimumEngagementHours } from "./assumptions";
import {
  DAYPARTS,
  DAYPART_LABELS,
  DAYPART_WINDOWS,
  DAYS_PER_WEEK,
  DAY_TYPES,
  DAY_TYPE_LABELS,
  PARAMETER_BOUNDS,
  PRODUCT_GROUPS,
  PRODUCT_GROUP_LABELS,
  STAFF_ROLES,
  STAFF_ROLE_LABELS,
  UTILISATION_METRIC_BY_ROLE,
} from "./types";
import type {
  ConstraintViolation,
  DayType,
  Daypart,
  MetricsSummary,
  OwnerConstraints,
  ParameterBounds,
  ParameterPath,
  ParameterPathInfo,
  ProductGroup,
  ScenarioParameters,
  StaffRole,
  TradingHours,
} from "./types";

// `PARAMETER_BOUNDS` itself lives in types.ts (imported above) so that a single
// star re-export from index.ts can never see the same name from two modules.

export type ParameterValue = number | boolean;

export interface ValidationResult {
  valid: boolean;
  violations: ConstraintViolation[];
}

/** Floating-point comparisons on money and quarter-hours need a little slack. */
const EPSILON = 1e-6;

/* ------------------------------------------------------------------ *
 * Parameter paths
 * ------------------------------------------------------------------ */

function buildParameterPathInfos(): ParameterPathInfo[] {
  const infos: ParameterPathInfo[] = [];

  for (const group of PRODUCT_GROUPS) {
    infos.push({
      path: `prices.${group}`,
      kind: "price",
      label: `${PRODUCT_GROUP_LABELS[group]} price`,
      bounds: PARAMETER_BOUNDS.prices[group],
      integer: false,
    });
  }

  for (const day of DAY_TYPES) {
    infos.push({
      path: `hours.${day}.open`,
      kind: "tradingOpen",
      label: `${DAY_TYPE_LABELS[day]} open for trade`,
      integer: false,
    });
    infos.push({
      path: `hours.${day}.openAt`,
      kind: "tradingTime",
      label: `${DAY_TYPE_LABELS[day]} opening time`,
      bounds: PARAMETER_BOUNDS.openAt,
      integer: false,
    });
    infos.push({
      path: `hours.${day}.closeAt`,
      kind: "tradingTime",
      label: `${DAY_TYPE_LABELS[day]} closing time`,
      bounds: PARAMETER_BOUNDS.closeAt,
      integer: false,
    });
  }

  for (const day of DAY_TYPES) {
    for (const daypart of DAYPARTS) {
      for (const role of STAFF_ROLES) {
        infos.push({
          path: `roster.${day}.${daypart}.${role}`,
          kind: "headcount",
          label: `${DAY_TYPE_LABELS[day]} ${DAYPART_LABELS[daypart].toLowerCase()} — ${STAFF_ROLE_LABELS[role].toLowerCase()}`,
          bounds: PARAMETER_BOUNDS.headcount[role],
          integer: true,
        });
      }
    }
  }

  for (const group of PRODUCT_GROUPS) {
    infos.push({
      path: `prep.${group}`,
      kind: "prep",
      label: `${PRODUCT_GROUP_LABELS[group]} preparation level`,
      bounds: PARAMETER_BOUNDS.prep[group],
      integer: false,
    });
  }

  return infos;
}

const PARAMETER_PATH_INFOS: readonly ParameterPathInfo[] = buildParameterPathInfos();

const PARAMETER_PATH_INFO_BY_PATH = new Map<ParameterPath, ParameterPathInfo>(
  PARAMETER_PATH_INFOS.map((info) => [info.path, info]),
);

/** Every settable leaf of `ScenarioParameters`, in a stable order. */
export function listParameterPaths(): ParameterPath[] {
  return PARAMETER_PATH_INFOS.map((info) => info.path);
}

export function listParameterPathInfos(): ParameterPathInfo[] {
  return [...PARAMETER_PATH_INFOS];
}

export function describeParameterPath(path: ParameterPath): ParameterPathInfo | undefined {
  return PARAMETER_PATH_INFO_BY_PATH.get(path);
}

export function isParameterPath(path: ParameterPath): boolean {
  return PARAMETER_PATH_INFO_BY_PATH.has(path);
}

/* ------------------------------------------------------------------ *
 * Locks
 * ------------------------------------------------------------------ */

function isPrefixOf(prefix: string, path: string): boolean {
  // Segment-aware so "prices.cof" never locks "prices.coffee".
  return path === prefix || path.startsWith(`${prefix}.`);
}

/**
 * A path is locked when a lock sits on it, above it, or below it.
 *
 * Locking below matters: if the owner locks `roster.sunday.morning.barista`,
 * writing the whole of `roster.sunday` would quietly overwrite that leaf, so the
 * ancestor is refused too.
 */
export function isPathLocked(path: ParameterPath, locks: readonly ParameterPath[]): boolean {
  return locks.some((lock) => isPrefixOf(lock, path) || isPrefixOf(path, lock));
}

/**
 * How locked a *group* of levers is.
 *
 * `isPathLocked` deliberately answers true for a branch with a single locked
 * leaf under it, because writing the whole branch would overwrite that leaf. A
 * padlock on a whole day must not use that answer: one locked Saturday barista
 * would grey out the other eight cells. A group reads as locked only when every
 * leaf under it is.
 */
export type LockState = "unlocked" | "partial" | "locked";

export function lockStateFor(path: ParameterPath, locks: readonly ParameterPath[]): LockState {
  const leaves = listParameterPaths().filter((leaf) => isPrefixOf(path, leaf));
  if (leaves.length === 0) return "unlocked";
  const locked = leaves.filter((leaf) => isPathLocked(leaf, locks)).length;
  if (locked === 0) return "unlocked";
  return locked === leaves.length ? "locked" : "partial";
}

/** Locked leaves beneath a path — what an operation should report as rejected. */
export function lockedLeavesUnder(
  path: ParameterPath,
  locks: readonly ParameterPath[],
): ParameterPath[] {
  return listParameterPaths().filter(
    (leaf) => isPrefixOf(path, leaf) && isPathLocked(leaf, locks),
  );
}

/* ------------------------------------------------------------------ *
 * Reading and writing a single leaf
 * ------------------------------------------------------------------ */

export function getParameterValue(
  params: ScenarioParameters,
  path: ParameterPath,
): ParameterValue | undefined {
  const parts = path.split(".");
  if (parts[0] === "prices" && parts.length === 2) {
    return params.prices[parts[1] as ProductGroup];
  }
  if (parts[0] === "prep" && parts.length === 2) {
    return params.prep[parts[1] as ProductGroup];
  }
  if (parts[0] === "hours" && parts.length === 3) {
    const day = params.hours[parts[1] as DayType];
    if (!day) return undefined;
    if (parts[2] === "open") return day.open;
    if (parts[2] === "openAt") return day.openAt;
    if (parts[2] === "closeAt") return day.closeAt;
    return undefined;
  }
  if (parts[0] === "roster" && parts.length === 4) {
    return params.roster[parts[1] as DayType]?.[parts[2] as Daypart]?.[parts[3] as StaffRole];
  }
  return undefined;
}

/** Returns a new parameter object; never mutates the one passed in. */
export function setParameterValue(
  params: ScenarioParameters,
  path: ParameterPath,
  value: ParameterValue,
): ScenarioParameters {
  const parts = path.split(".");
  const next: ScenarioParameters = {
    prices: { ...params.prices },
    prep: { ...params.prep },
    hours: {
      weekday: { ...params.hours.weekday },
      saturday: { ...params.hours.saturday },
      sunday: { ...params.hours.sunday },
    },
    roster: cloneRoster(params),
  };

  if (parts[0] === "prices" && typeof value === "number") {
    next.prices[parts[1] as ProductGroup] = value;
  } else if (parts[0] === "prep" && typeof value === "number") {
    next.prep[parts[1] as ProductGroup] = value;
  } else if (parts[0] === "hours") {
    const day = next.hours[parts[1] as DayType];
    if (parts[2] === "open" && typeof value === "boolean") day.open = value;
    if (parts[2] === "openAt" && typeof value === "number") day.openAt = value;
    if (parts[2] === "closeAt" && typeof value === "number") day.closeAt = value;
  } else if (parts[0] === "roster" && typeof value === "number") {
    next.roster[parts[1] as DayType][parts[2] as Daypart][parts[3] as StaffRole] = value;
  }

  return next;
}

function cloneRoster(params: ScenarioParameters): ScenarioParameters["roster"] {
  const roster = {} as ScenarioParameters["roster"];
  for (const day of DAY_TYPES) {
    const byDaypart = {} as ScenarioParameters["roster"][DayType];
    for (const daypart of DAYPARTS) {
      byDaypart[daypart] = { ...params.roster[day][daypart] };
    }
    roster[day] = byDaypart;
  }
  return roster;
}

/* ------------------------------------------------------------------ *
 * Bounds
 * ------------------------------------------------------------------ */

function snap(value: number, bounds: ParameterBounds, integer: boolean): number {
  const clamped = Math.min(bounds.max, Math.max(bounds.min, value));
  const steps = Math.round((clamped - bounds.min) / bounds.step);
  const stepped = bounds.min + steps * bounds.step;
  const bounded = Math.min(bounds.max, Math.max(bounds.min, stepped));
  // Kill accumulated float dust so "5.6000000000000005" never reaches the UI.
  const rounded = Number(bounded.toFixed(6));
  return integer ? Math.round(rounded) : rounded;
}

/** Clamp one leaf into its bounds and onto its step. Booleans pass through. */
export function clampValueToBounds(path: ParameterPath, value: ParameterValue): ParameterValue {
  const info = describeParameterPath(path);
  if (!info || !info.bounds || typeof value !== "number") return value;
  if (!Number.isFinite(value)) return info.bounds.min;
  return snap(value, info.bounds, info.integer);
}

/**
 * Clamp every leaf, then repair the cross-field rule bounds cannot express: a
 * day that is open must close after it opens, by at least `tradingHours.min` and
 * at most `tradingHours.max`.
 */
export function clampToBounds(params: ScenarioParameters): ScenarioParameters {
  let next = params;
  for (const info of PARAMETER_PATH_INFOS) {
    const current = getParameterValue(next, info.path);
    if (current === undefined) continue;
    const clamped = clampValueToBounds(info.path, current);
    if (clamped !== current) next = setParameterValue(next, info.path, clamped);
  }

  for (const day of DAY_TYPES) {
    const hours = next.hours[day];
    const minSpan = PARAMETER_BOUNDS.tradingHours.min;
    const maxSpan = PARAMETER_BOUNDS.tradingHours.max;
    // Too long is as unrunnable as too short: pull the close time back to the
    // longest day the model covers, and if the open time is what makes that
    // impossible, push the open time forward instead.
    if (hours.closeAt > hours.openAt + maxSpan + EPSILON) {
      const closeAt = snap(hours.openAt + maxSpan, PARAMETER_BOUNDS.closeAt, false);
      next = setParameterValue(next, `hours.${day}.closeAt`, closeAt);
      const repaired = next.hours[day];
      if (repaired.closeAt > repaired.openAt + maxSpan + EPSILON) {
        next = setParameterValue(
          next,
          `hours.${day}.openAt`,
          snap(repaired.closeAt - maxSpan, PARAMETER_BOUNDS.openAt, false),
        );
      }
    }
    const spanned = next.hours[day];
    if (spanned.closeAt < spanned.openAt + minSpan) {
      const closeAt = snap(
        Math.min(PARAMETER_BOUNDS.closeAt.max, spanned.openAt + minSpan),
        PARAMETER_BOUNDS.closeAt,
        false,
      );
      next = setParameterValue(next, `hours.${day}.closeAt`, closeAt);
      const repaired = next.hours[day];
      if (repaired.closeAt < repaired.openAt + minSpan) {
        next = setParameterValue(
          next,
          `hours.${day}.openAt`,
          snap(repaired.closeAt - minSpan, PARAMETER_BOUNDS.openAt, false),
        );
      }
    }
  }

  return next;
}

/* ------------------------------------------------------------------ *
 * Trading-hours helpers (shared with the engine)
 * ------------------------------------------------------------------ */

/** Open hours falling inside a daypart window. Zero when the day is closed. */
export function openHoursInDaypart(hours: TradingHours, daypart: Daypart): number {
  if (!hours.open) return 0;
  const window = DAYPART_WINDOWS[daypart];
  const start = Math.max(window.start, hours.openAt);
  const end = Math.min(window.end, hours.closeAt);
  return Math.max(0, end - start);
}

export function tradingHoursForDay(hours: TradingHours): number {
  return hours.open ? Math.max(0, hours.closeAt - hours.openAt) : 0;
}

/** Total hours the doors are open across the representative week (five weekdays). */
export function weeklyOpenHours(params: ScenarioParameters): number {
  return DAY_TYPES.reduce((total, day) => {
    const perDay = DAYPARTS.reduce(
      (sum, daypart) => sum + openHoursInDaypart(params.hours[day], daypart),
      0,
    );
    return total + perDay * DAYS_PER_WEEK[day];
  }, 0);
}

/* ------------------------------------------------------------------ *
 * Structural validation
 * ------------------------------------------------------------------ */

function outOfBounds(value: number, bounds: ParameterBounds): boolean {
  return value < bounds.min - EPSILON || value > bounds.max + EPSILON;
}

function onQuarterHour(value: number): boolean {
  const steps = value / PARAMETER_BOUNDS.openAt.step;
  return Math.abs(steps - Math.round(steps)) < EPSILON;
}

function violation(
  code: string,
  message: string,
  extra: Partial<ConstraintViolation> = {},
): ConstraintViolation {
  return { code, severity: "hard", message, ...extra };
}

/**
 * Contiguous stretches each individual person works, derived from the headcount
 * staircase: the k-th person of a role is on whenever headcount >= k. Used only
 * for the minimum-engagement warning.
 */
function shiftSpans(openHours: number[], headcounts: number[]): { start: number; hours: number }[] {
  const spans: { start: number; hours: number }[] = [];
  const seen = new Set<string>();
  const maxHeadcount = Math.max(0, ...headcounts);

  for (let person = 1; person <= maxHeadcount; person += 1) {
    let start = -1;
    let hours = 0;
    for (let i = 0; i <= openHours.length; i += 1) {
      const active = i < openHours.length && headcounts[i] >= person && openHours[i] > 0;
      if (active) {
        if (start < 0) start = i;
        hours += openHours[i];
      } else if (start >= 0) {
        const signature = `${start}:${i}`;
        if (!seen.has(signature)) {
          seen.add(signature);
          spans.push({ start, hours });
        }
        start = -1;
        hours = 0;
      }
    }
  }

  return spans;
}

/**
 * Hard rules reject the parameter set; soft rules only annotate it.
 * `valid` is true when nothing hard is broken.
 */
export function validateParameters(params: ScenarioParameters): ValidationResult {
  const violations: ConstraintViolation[] = [];
  const minEngagement = casualMinimumEngagementHours();

  for (const group of PRODUCT_GROUPS) {
    const price = params.prices[group];
    const bounds = PARAMETER_BOUNDS.prices[group];
    if (!Number.isFinite(price)) {
      violations.push(
        violation("PRICE_NOT_FINITE", `${PRODUCT_GROUP_LABELS[group]} price is not a number.`, {
          path: `prices.${group}`,
        }),
      );
    } else if (outOfBounds(price, bounds)) {
      violations.push(
        violation(
          "PRICE_OUT_OF_BOUNDS",
          `${PRODUCT_GROUP_LABELS[group]} price must be between $${bounds.min.toFixed(2)} and $${bounds.max.toFixed(2)} including GST.`,
          { path: `prices.${group}`, actual: price, limit: price < bounds.min ? bounds.min : bounds.max },
        ),
      );
    }

    const prep = params.prep[group];
    const prepBounds = PARAMETER_BOUNDS.prep[group];
    if (!Number.isFinite(prep)) {
      violations.push(
        violation("PREP_NOT_FINITE", `${PRODUCT_GROUP_LABELS[group]} preparation level is not a number.`, {
          path: `prep.${group}`,
        }),
      );
    } else if (outOfBounds(prep, prepBounds)) {
      violations.push(
        violation(
          "PREP_OUT_OF_BOUNDS",
          `${PRODUCT_GROUP_LABELS[group]} preparation level must be between ${prepBounds.min} and ${prepBounds.max} times forecast demand.`,
          { path: `prep.${group}`, actual: prep, limit: prep < prepBounds.min ? prepBounds.min : prepBounds.max },
        ),
      );
    }
  }

  for (const day of DAY_TYPES) {
    const hours = params.hours[day];
    const dayLabel = DAY_TYPE_LABELS[day];

    for (const [field, bounds] of [
      ["openAt", PARAMETER_BOUNDS.openAt],
      ["closeAt", PARAMETER_BOUNDS.closeAt],
    ] as const) {
      const value = hours[field];
      if (!Number.isFinite(value)) {
        violations.push(
          violation("HOURS_NOT_FINITE", `${dayLabel} ${field} is not a number.`, {
            path: `hours.${day}.${field}`,
          }),
        );
        continue;
      }
      if (outOfBounds(value, bounds)) {
        violations.push(
          violation(
            "HOURS_OUT_OF_BOUNDS",
            `${dayLabel} ${field === "openAt" ? "opening" : "closing"} time must be between ${bounds.min}:00 and ${bounds.max}:00.`,
            { path: `hours.${day}.${field}`, actual: value, limit: value < bounds.min ? bounds.min : bounds.max },
          ),
        );
      }
      if (!onQuarterHour(value)) {
        violations.push(
          violation(
            "HOURS_NOT_ON_STEP",
            `${dayLabel} ${field === "openAt" ? "opening" : "closing"} time must fall on a 15-minute step.`,
            { path: `hours.${day}.${field}`, actual: value },
          ),
        );
      }
    }

    if (!hours.open) continue;

    const span = hours.closeAt - hours.openAt;
    if (span <= 0) {
      violations.push(
        violation("HOURS_CLOSE_BEFORE_OPEN", `${dayLabel} closes at or before it opens.`, {
          path: `hours.${day}.closeAt`,
          actual: hours.closeAt,
          limit: hours.openAt,
        }),
      );
    } else if (span < PARAMETER_BOUNDS.tradingHours.min - EPSILON) {
      violations.push(
        violation(
          "TRADING_SPAN_TOO_SHORT",
          `${dayLabel} trades for ${span.toFixed(2)} h; a trading day must be at least ${PARAMETER_BOUNDS.tradingHours.min} h.`,
          { path: `hours.${day}.closeAt`, actual: span, limit: PARAMETER_BOUNDS.tradingHours.min },
        ),
      );
    } else if (span > PARAMETER_BOUNDS.tradingHours.max + EPSILON) {
      violations.push(
        violation(
          "TRADING_SPAN_TOO_LONG",
          `${dayLabel} trades for ${span.toFixed(2)} h; the model caps a trading day at ${PARAMETER_BOUNDS.tradingHours.max} h.`,
          { path: `hours.${day}.openAt`, actual: span, limit: PARAMETER_BOUNDS.tradingHours.max },
        ),
      );
    }
  }

  for (const day of DAY_TYPES) {
    const hours = params.hours[day];
    const openHours = DAYPARTS.map((daypart) => openHoursInDaypart(hours, daypart));

    for (const role of STAFF_ROLES) {
      const bounds = PARAMETER_BOUNDS.headcount[role];
      const headcounts = DAYPARTS.map((daypart) => params.roster[day][daypart][role]);

      headcounts.forEach((count, index) => {
        const daypart = DAYPARTS[index];
        const path: ParameterPath = `roster.${day}.${daypart}.${role}`;
        if (!Number.isFinite(count)) {
          violations.push(
            violation("HEADCOUNT_NOT_FINITE", `${DAY_TYPE_LABELS[day]} ${DAYPART_LABELS[daypart].toLowerCase()} ${STAFF_ROLE_LABELS[role].toLowerCase()} headcount is not a number.`, { path }),
          );
          return;
        }
        if (!Number.isInteger(count)) {
          violations.push(
            violation(
              "HEADCOUNT_NOT_INTEGER",
              `You cannot roster ${count} ${STAFF_ROLE_LABELS[role].toLowerCase()} staff — headcount must be a whole number.`,
              { path, actual: count },
            ),
          );
        }
        if (outOfBounds(count, bounds)) {
          violations.push(
            violation(
              "HEADCOUNT_OUT_OF_BOUNDS",
              `${DAY_TYPE_LABELS[day]} ${DAYPART_LABELS[daypart].toLowerCase()} ${STAFF_ROLE_LABELS[role].toLowerCase()} headcount must be between ${bounds.min} and ${bounds.max}.`,
              { path, actual: count, limit: count < bounds.min ? bounds.min : bounds.max },
            ),
          );
        }
      });

      // Award minimum engagement is a warning, never a silent adjustment.
      for (const span of shiftSpans(openHours, headcounts)) {
        if (span.hours < minEngagement - EPSILON) {
          const daypart = DAYPARTS[span.start];
          violations.push({
            code: "BELOW_MINIMUM_ENGAGEMENT",
            severity: "soft",
            message: `${DAY_TYPE_LABELS[day]} ${DAYPART_LABELS[daypart].toLowerCase()} rosters a ${STAFF_ROLE_LABELS[role].toLowerCase()} for ${span.hours.toFixed(2)} h, below the ${minEngagement} h casual minimum engagement.`,
            path: `roster.${day}.${daypart}.${role}`,
            actual: span.hours,
            limit: minEngagement,
          });
        }
      }
    }

    // Somebody has to be there. Any role counts — the service model has fallbacks.
    DAYPARTS.forEach((daypart, index) => {
      if (openHours[index] <= 0) return;
      const onShift = STAFF_ROLES.reduce(
        (total, role) => total + (params.roster[day][daypart][role] || 0),
        0,
      );
      if (onShift <= 0) {
        violations.push(
          violation(
            "NO_STAFF_WHILE_OPEN",
            `${DAY_TYPE_LABELS[day]} ${DAYPART_LABELS[daypart].toLowerCase()} is open for ${openHours[index].toFixed(2)} h with nobody rostered.`,
            { path: `roster.${day}.${daypart}.barista` },
          ),
        );
      }
    });
  }

  return { valid: !violations.some((v) => v.severity === "hard"), violations };
}

export function hasHardViolation(violations: readonly ConstraintViolation[]): boolean {
  return violations.some((v) => v.severity === "hard");
}

/* ------------------------------------------------------------------ *
 * Owner constraints (always soft)
 * ------------------------------------------------------------------ */

function soft(
  code: string,
  message: string,
  extra: Partial<ConstraintViolation> = {},
): ConstraintViolation {
  return { code, severity: "soft", message, ...extra };
}

/**
 * Compares a finished week against the owner's own non-negotiables. Returns an
 * empty array when nothing is breached, so it can be spread straight into a
 * result object.
 */
export function evaluateOwnerConstraints(
  summary: MetricsSummary,
  params: ScenarioParameters,
  constraints: OwnerConstraints,
): ConstraintViolation[] {
  const violations: ConstraintViolation[] = [];

  if (
    constraints.maxAverageWaitMinutes !== undefined &&
    summary.avgWaitMinutes > constraints.maxAverageWaitMinutes + EPSILON
  ) {
    violations.push(
      soft(
        "OWNER_MAX_AVERAGE_WAIT",
        `Average wait is ${summary.avgWaitMinutes.toFixed(1)} min against a limit of ${constraints.maxAverageWaitMinutes} min.`,
        { metric: "avgWaitMinutes", actual: summary.avgWaitMinutes, limit: constraints.maxAverageWaitMinutes },
      ),
    );
  }

  if (
    constraints.minWeeklyOperatingProfit !== undefined &&
    summary.operatingProfit < constraints.minWeeklyOperatingProfit - EPSILON
  ) {
    violations.push(
      soft(
        "OWNER_MIN_OPERATING_PROFIT",
        `Weekly operating profit is $${summary.operatingProfit.toFixed(0)} against a floor of $${constraints.minWeeklyOperatingProfit.toFixed(0)}.`,
        {
          metric: "operatingProfit",
          actual: summary.operatingProfit,
          limit: constraints.minWeeklyOperatingProfit,
        },
      ),
    );
  }

  if (
    constraints.maxLabourPercentOfRevenue !== undefined &&
    summary.labourPercentOfRevenue > constraints.maxLabourPercentOfRevenue + EPSILON
  ) {
    violations.push(
      soft(
        "OWNER_MAX_LABOUR_PERCENT",
        `Labour is ${summary.labourPercentOfRevenue.toFixed(1)}% of revenue against a ceiling of ${constraints.maxLabourPercentOfRevenue}%.`,
        {
          metric: "labourPercentOfRevenue",
          actual: summary.labourPercentOfRevenue,
          limit: constraints.maxLabourPercentOfRevenue,
        },
      ),
    );
  }

  if (
    constraints.maxWastePercentOfCostOfSales !== undefined &&
    summary.wastePercentOfCostOfSales > constraints.maxWastePercentOfCostOfSales + EPSILON
  ) {
    violations.push(
      soft(
        "OWNER_MAX_WASTE_PERCENT",
        `Waste is ${summary.wastePercentOfCostOfSales.toFixed(1)}% of cost of sales against a ceiling of ${constraints.maxWastePercentOfCostOfSales}%.`,
        {
          metric: "wastePercentOfCostOfSales",
          actual: summary.wastePercentOfCostOfSales,
          limit: constraints.maxWastePercentOfCostOfSales,
        },
      ),
    );
  }

  if (constraints.maxCustomersLostPercent !== undefined) {
    if (summary.customersLostPercent > constraints.maxCustomersLostPercent + EPSILON) {
      violations.push(
        soft(
          "OWNER_MAX_CUSTOMERS_LOST",
          `${summary.customersLostPercent.toFixed(1)}% of customers walk away, above the ${constraints.maxCustomersLostPercent}% the owner will accept.`,
          {
            metric: "customersLostPercent",
            actual: summary.customersLostPercent,
            limit: constraints.maxCustomersLostPercent,
          },
        ),
      );
    }
  }

  if (constraints.maxStaffUtilisation !== undefined) {
    // Report the worst role rather than an average, because that is where the
    // pressure is actually felt.
    for (const role of STAFF_ROLES) {
      const metric = UTILISATION_METRIC_BY_ROLE[role];
      const actual = summary[metric];
      if (actual > constraints.maxStaffUtilisation + EPSILON) {
        violations.push(
          soft(
            "OWNER_MAX_UTILISATION",
            `${STAFF_ROLE_LABELS[role]} utilisation is ${(actual * 100).toFixed(0)}%, above the ${(constraints.maxStaffUtilisation * 100).toFixed(0)}% ceiling.`,
            { metric, actual, limit: constraints.maxStaffUtilisation },
          ),
        );
      }
    }
  }

  for (const day of constraints.mustOpen ?? []) {
    if (!params.hours[day]?.open) {
      violations.push(
        soft("OWNER_MUST_OPEN", `${DAY_TYPE_LABELS[day]} must stay open, but this scenario closes it.`, {
          path: `hours.${day}.open`,
        }),
      );
    }
  }

  return violations;
}
