/**
 * Money out, and the GST split.
 *
 * Every dated Australian figure — award multipliers, superannuation, workers
 * compensation, payroll tax, GST — is read from the assumptions registry through
 * `EngineAssumptions` rather than written here, so the interface can show the
 * owner the same numbers the engine used and the date they applied from.
 */

import {
  casualMinimumEngagementHours,
  gstRate,
  labourOnCostRate,
  penaltyMultiplier,
  superannuationGuaranteeRate,
} from "../model/assumptions";
import { validateParameters } from "../model/constraints";
import { OVERHEAD_KEYS, PRODUCT_GROUPS } from "../model/types";
import type {
  CafeProfile,
  DayType,
  EmploymentType,
  ProductGroup,
  ScenarioParameters,
  StaffRoleProfile,
} from "../model/types";

/**
 * The dated assumptions the engine needs, resolved once per run.
 *
 * Passing them in (rather than reading the registry deep inside a loop) keeps
 * `simulateWeek` a pure function of its arguments and lets a test hold rates
 * fixed while it varies something else.
 */
export interface EngineAssumptions {
  gstRate: number;
  superannuationRate: number;
  /** Workers compensation plus payroll tax, as a share of penalty-inclusive wages. */
  onCostRate: number;
  penalty: Record<DayType, Record<EmploymentType, number>>;
  casualMinimumEngagementHours: number;
}

export function defaultEngineAssumptions(): EngineAssumptions {
  return {
    gstRate: gstRate(),
    superannuationRate: superannuationGuaranteeRate(),
    // labourOnCostRate() bundles super in as well; the engine keeps super
    // separate so the profit and loss can name it, so subtract it back out.
    onCostRate: labourOnCostRate() - superannuationGuaranteeRate(),
    penalty: {
      weekday: {
        casual: penaltyMultiplier("weekday", "casual"),
        partTime: penaltyMultiplier("weekday", "partTime"),
      },
      saturday: {
        casual: penaltyMultiplier("saturday", "casual"),
        partTime: penaltyMultiplier("saturday", "partTime"),
      },
      sunday: {
        casual: penaltyMultiplier("sunday", "casual"),
        partTime: penaltyMultiplier("sunday", "partTime"),
      },
    },
    casualMinimumEngagementHours: casualMinimumEngagementHours(),
  };
}

/* ------------------------------------------------------------------ *
 * Labour
 * ------------------------------------------------------------------ */

export interface LabourComponents {
  hours: number;
  /** Hours at the permanent ordinary rate, before any multiplier. */
  ordinaryWages: number;
  /** What casual loading and the weekend penalty add on top of ordinary wages. */
  penaltyLoading: number;
  superannuation: number;
  /** Workers compensation and payroll tax. */
  onCosts: number;
  total: number;
}

export function emptyLabourComponents(): LabourComponents {
  return { hours: 0, ordinaryWages: 0, penaltyLoading: 0, superannuation: 0, onCosts: 0, total: 0 };
}

export function addLabour(into: LabourComponents, add: LabourComponents): void {
  into.hours += add.hours;
  into.ordinaryWages += add.ordinaryWages;
  into.penaltyLoading += add.penaltyLoading;
  into.superannuation += add.superannuation;
  into.onCosts += add.onCosts;
  into.total += add.total;
}

/**
 * Labour for one role in one cell.
 *
 * `hoursOpen` is one day's open hours inside the daypart; `days` repeats it
 * across the representative week (five for a weekday cell). Penalties are a
 * multiplier on the permanent base rate and, for casuals, already include the
 * 25% loading — which is why the loading is never applied twice here.
 */
export function labourForCell(
  headcount: number,
  hoursOpen: number,
  days: number,
  role: StaffRoleProfile,
  dayType: DayType,
  assumptions: EngineAssumptions,
): LabourComponents {
  const people = Math.max(0, headcount);
  const hoursPerDay = Math.max(0, hoursOpen);
  const hours = people * hoursPerDay * Math.max(0, days);
  if (hours <= 0 || !Number.isFinite(hours)) return emptyLabourComponents();

  const multiplier = assumptions.penalty[dayType][role.employmentType];
  const ordinaryWages = hours * role.baseHourlyRate;
  const penaltyInclusive = ordinaryWages * multiplier;
  const penaltyLoading = penaltyInclusive - ordinaryWages;
  const superannuation = penaltyInclusive * assumptions.superannuationRate;
  const onCosts = penaltyInclusive * assumptions.onCostRate;

  return {
    hours,
    ordinaryWages,
    penaltyLoading,
    superannuation,
    onCosts,
    total: penaltyInclusive + superannuation + onCosts,
  };
}

/**
 * Award minimum engagement is reported, never enforced. Silently padding a
 * one-hour shift out to two would hide the very problem the owner needs to see.
 */
export function minimumEngagementWarnings(params: ScenarioParameters): string[] {
  return validateParameters(params)
    .violations.filter((violation) => violation.code === "BELOW_MINIMUM_ENGAGEMENT")
    .map((violation) => violation.message);
}

/* ------------------------------------------------------------------ *
 * Cost of sales
 * ------------------------------------------------------------------ */

export interface CostOfSales {
  total: number;
  byGroup: Record<ProductGroup, number>;
  wasteCost: number;
  /** The waste half of `byGroup`, so a chart can price waste per group. */
  wasteByGroup: Record<ProductGroup, number>;
}

/**
 * Cost of sales is what left the store cupboard: everything sold plus everything
 * prepared and thrown away. `itemsWasted` has already had the group's waste
 * factor applied, so a tray of unsold beans costs only what actually spoils.
 */
export function costOfSalesFor(
  itemsSold: Record<ProductGroup, number>,
  itemsWasted: Record<ProductGroup, number>,
  cafe: CafeProfile,
): CostOfSales {
  const byGroup = { coffee: 0, otherDrinks: 0, food: 0 } as Record<ProductGroup, number>;
  const wasteByGroup = { coffee: 0, otherDrinks: 0, food: 0 } as Record<ProductGroup, number>;
  let total = 0;
  let wasteCost = 0;

  for (const group of PRODUCT_GROUPS) {
    const unitCost = cafe.costs.unitCost[group];
    const soldCost = Math.max(0, itemsSold[group]) * unitCost;
    const wasted = Math.max(0, itemsWasted[group]) * unitCost;
    byGroup[group] = soldCost + wasted;
    wasteByGroup[group] = wasted;
    wasteCost += wasted;
    total += soldCost + wasted;
  }

  return { total, byGroup, wasteCost, wasteByGroup };
}

/**
 * Items written off: the unsold part of what was prepared, discounted by how
 * much of it is genuinely unrecoverable (food all of it, batched drinks some of
 * it, coffee almost none).
 */
export function wastedItems(
  itemsPrepared: Record<ProductGroup, number>,
  itemsSold: Record<ProductGroup, number>,
  cafe: CafeProfile,
): Record<ProductGroup, number> {
  const wasted = { coffee: 0, otherDrinks: 0, food: 0 } as Record<ProductGroup, number>;
  for (const group of PRODUCT_GROUPS) {
    const unsold = Math.max(0, itemsPrepared[group] - itemsSold[group]);
    wasted[group] = unsold * Math.max(0, cafe.costs.wasteFactor[group]);
  }
  return wasted;
}

/* ------------------------------------------------------------------ *
 * Overheads and GST
 * ------------------------------------------------------------------ */

export interface Overheads {
  fixed: number;
  /** Merchant fees — the only overhead that moves with trade. */
  variable: number;
  total: number;
}

/**
 * Card fees are charged on the GST-inclusive amount because that is the figure
 * the customer taps. Fixed overheads are summed over every registered key, so
 * adding a line to `WeeklyOverheads` needs no change here.
 */
export function overheadsFor(cafe: CafeProfile, revenueIncGst: number): Overheads {
  const fixed = OVERHEAD_KEYS.reduce((total, key) => total + (cafe.overheads[key] || 0), 0);
  const cardRevenue = Math.max(0, revenueIncGst) * cafe.costs.cardShareOfSales;
  const variable = (cardRevenue * cafe.costs.cardFeePercent) / 100;
  return { fixed, variable, total: fixed + variable };
}

export interface GstSplit {
  incGst: number;
  exGst: number;
  gst: number;
}

/** Menu prices include GST; the profit and loss is run ex GST. */
export function splitGst(incGst: number, rate: number): GstSplit {
  const safe = Number.isFinite(incGst) ? incGst : 0;
  const exGst = safe / (1 + rate);
  return { incGst: safe, exGst, gst: safe - exGst };
}
