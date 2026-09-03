/**
 * Many seeded weeks, one answer.
 *
 * A single simulated week is a story about one particular Tuesday; an owner
 * needs the distribution. `runSimulation` runs consecutive seeds and reports the
 * mean plus a p10–p90 band, so a scenario that only wins on a lucky week is
 * visibly not a win.
 */

import { evaluateOwnerConstraints, clampToBounds, validateParameters } from "../model/constraints";
import {
  DAYPARTS,
  DAY_TYPES,
  METRIC_KEYS,
  PARAMETER_BOUNDS,
  PRODUCT_GROUPS,
  STAFF_ROLES,
} from "../model/types";
import type {
  CafeProfile,
  CellMetrics,
  ConstraintViolation,
  DayType,
  MetricKey,
  MetricsSummary,
  OwnerConstraints,
  ProductGroup,
  ProfitAndLossWorking,
  RunMetrics,
  ScenarioParameters,
  SimulationResult,
  StaffRole,
  WorkingCostOfSalesGroup,
  WorkingLabourRole,
  WorkingRevenueGroup,
} from "../model/types";
import type { EngineAssumptions } from "./costs";
import { defaultEngineAssumptions } from "./costs";
import { percentileOf, simulateWeek, summariseRun } from "./simulate";

export interface RunSimulationOptions {
  /** Number of seeded weeks. Clamped to `PARAMETER_BOUNDS.runs` with a warning. */
  runs?: number;
  /** First seed; run `n` uses `seed + n`. */
  seed?: number;
  /** Labels the result so the store can key it. */
  scenarioId?: string;
  /** Dated rates; read from the registry when omitted. */
  assumptions?: EngineAssumptions;
  /** The owner's own limits, evaluated against the mean week as soft violations. */
  ownerConstraints?: OwnerConstraints;
  /** Fixed timestamp, so a test can compare two results field by field. */
  computedAt?: string;
}

export const DEFAULT_RUNS = 20;
export const DEFAULT_SEED = 1;

function zeroGroups(): Record<ProductGroup, number> {
  return { coffee: 0, otherDrinks: 0, food: 0 };
}

function zeroRoles(): Record<StaffRole, number> {
  return { barista: 0, frontOfHouse: 0, kitchen: 0 };
}

function emptySummary(): MetricsSummary {
  const summary = {} as MetricsSummary;
  for (const key of METRIC_KEYS) summary[key] = 0;
  return summary;
}

function meanSummary(perRun: readonly MetricsSummary[]): MetricsSummary {
  const mean = emptySummary();
  if (perRun.length === 0) return mean;
  for (const key of METRIC_KEYS) {
    let total = 0;
    for (const run of perRun) total += run[key];
    mean[key] = total / perRun.length;
  }
  return mean;
}

function percentileSummary(
  perRun: readonly MetricsSummary[],
  fraction: number,
): Partial<MetricsSummary> {
  const result: Partial<MetricsSummary> = {};
  if (perRun.length === 0) return result;
  for (const key of METRIC_KEYS) {
    result[key] = percentileOf(
      perRun.map((run) => run[key]),
      fraction,
    );
  }
  return result;
}

/**
 * Average the cells across runs. Cell order and `queueSeries` length are fixed
 * by the parameters, not by the seed, so element-wise averaging is safe.
 */
function meanCells(runs: readonly RunMetrics[]): CellMetrics[] {
  if (runs.length === 0) return [];
  const template = runs[0].cells;
  const count = runs.length;

  return template.map((first, index) => {
    const series = new Array<number>(first.queueSeries.length).fill(0);
    const itemsDemanded = zeroGroups();
    const itemsSold = zeroGroups();
    const itemsPrepared = zeroGroups();
    const itemsWasted = zeroGroups();
    const staffHours = zeroRoles();
    const utilisation = zeroRoles();

    let arrivals = 0;
    let served = 0;
    let lost = 0;
    let lostToWait = 0;
    let lostToCapacity = 0;
    let lostToUnavailable = 0;
    let avgWaitWeighted = 0;
    let maxWaitWeighted = 0;
    let maxQueue = 0;
    let revenueIncGst = 0;

    for (const run of runs) {
      const cell = run.cells[index];
      arrivals += cell.arrivals;
      served += cell.served;
      lost += cell.lost;
      lostToWait += cell.lostToWait;
      lostToCapacity += cell.lostToCapacity;
      lostToUnavailable += cell.lostToUnavailable;
      // Weight by served so a run that served nobody does not drag the average
      // wait to zero. The *peak* wait is weighted by the same denominator, for
      // the same reason and one further one: because `avg_r <= max_r` holds in
      // every run, two means taken over the same weights keep `avg <= max` by
      // construction. Weighting only the average — as this once did — lets a run
      // that served nobody contribute a peak of zero and nothing to the average,
      // so the "typical" wait overtakes the "peak" wait on a quiet cell.
      avgWaitWeighted += cell.avgWaitMinutes * cell.served;
      // Peaks are averaged, not maxed: the visualisation should show the queue a
      // typical week produces, not the worst of two hundred weeks.
      maxWaitWeighted += cell.maxWaitMinutes * cell.served;
      // `maxQueue` stays a plain mean so it keeps the same denominator as
      // `queueSeries`, which the WeekBoard draws it against.
      maxQueue += cell.maxQueue;
      revenueIncGst += cell.revenueIncGst;

      for (let i = 0; i < series.length; i += 1) series[i] += cell.queueSeries[i] ?? 0;
      for (const group of PRODUCT_GROUPS) {
        itemsDemanded[group] += cell.itemsDemanded[group];
        itemsSold[group] += cell.itemsSold[group];
        itemsPrepared[group] += cell.itemsPrepared[group];
        itemsWasted[group] += cell.itemsWasted[group];
      }
      for (const role of STAFF_ROLES) {
        staffHours[role] += cell.staffHours[role];
        utilisation[role] += cell.utilisation[role];
      }
    }

    for (let i = 0; i < series.length; i += 1) series[i] /= count;
    for (const group of PRODUCT_GROUPS) {
      itemsDemanded[group] /= count;
      itemsSold[group] /= count;
      itemsPrepared[group] /= count;
      itemsWasted[group] /= count;
    }
    for (const role of STAFF_ROLES) {
      staffHours[role] /= count;
      utilisation[role] /= count;
    }

    return {
      dayType: first.dayType,
      daypart: first.daypart,
      days: first.days,
      hoursOpen: first.hoursOpen,
      arrivals: arrivals / count,
      served: served / count,
      lost: lost / count,
      lostToWait: lostToWait / count,
      lostToCapacity: lostToCapacity / count,
      lostToUnavailable: lostToUnavailable / count,
      avgWaitMinutes: served > 0 ? avgWaitWeighted / served : 0,
      maxWaitMinutes: served > 0 ? maxWaitWeighted / served : 0,
      maxQueue: maxQueue / count,
      queueSeries: series,
      itemsDemanded,
      itemsSold,
      itemsPrepared,
      itemsWasted,
      revenueIncGst: revenueIncGst / count,
      staffHours,
      utilisation,
      staffing: { ...first.staffing },
    };
  });
}

/**
 * The line-by-line profit and loss, averaged the way `summary` is.
 *
 * Every numeric leaf is a plain element-wise mean across the runs, which is what
 * keeps the printed ledger reconciling with the headline: `summary` averages the
 * same per-run figures, and a mean is linear, so a subtotal of means is the mean
 * of the subtotals. The constants — prices, unit costs, waste factors, award
 * rates and multipliers, classification labels, fixed overheads — are identical
 * in every run and are carried across from `template` untouched rather than
 * averaged into an imperceptibly different number.
 */
function meanWorking(
  template: ProfitAndLossWorking,
  runsMetrics: readonly RunMetrics[],
): ProfitAndLossWorking {
  const count = runsMetrics.length;
  const mean = (read: (working: ProfitAndLossWorking) => number): number => {
    let total = 0;
    for (const run of runsMetrics) total += read(run.working);
    return count > 0 ? total / count : 0;
  };

  const revenueByGroup = {} as Record<ProductGroup, WorkingRevenueGroup>;
  const costByGroup = {} as Record<ProductGroup, WorkingCostOfSalesGroup>;
  for (const group of PRODUCT_GROUPS) {
    revenueByGroup[group] = {
      itemsSold: mean((w) => w.revenue.byGroup[group].itemsSold),
      price: template.revenue.byGroup[group].price,
      incGst: mean((w) => w.revenue.byGroup[group].incGst),
    };
    costByGroup[group] = {
      itemsSold: mean((w) => w.costOfSales.byGroup[group].itemsSold),
      unitCost: template.costOfSales.byGroup[group].unitCost,
      soldCost: mean((w) => w.costOfSales.byGroup[group].soldCost),
      itemsWasted: mean((w) => w.costOfSales.byGroup[group].itemsWasted),
      wasteFactor: template.costOfSales.byGroup[group].wasteFactor,
      wasteCost: mean((w) => w.costOfSales.byGroup[group].wasteCost),
      total: mean((w) => w.costOfSales.byGroup[group].total),
    };
  }

  const labourByRole = {} as Record<StaffRole, WorkingLabourRole>;
  for (const role of STAFF_ROLES) {
    const roleTemplate = template.labour.byRole[role];
    const hoursByDayType = {} as Record<DayType, number>;
    for (const dayType of DAY_TYPES) {
      hoursByDayType[dayType] = mean((w) => w.labour.byRole[role].hoursByDayType[dayType]);
    }
    labourByRole[role] = {
      classificationLabel: roleTemplate.classificationLabel,
      employmentType: roleTemplate.employmentType,
      baseHourlyRate: roleTemplate.baseHourlyRate,
      hours: mean((w) => w.labour.byRole[role].hours),
      hoursByDayType,
      ordinaryWages: mean((w) => w.labour.byRole[role].ordinaryWages),
      penaltyLoading: mean((w) => w.labour.byRole[role].penaltyLoading),
      penaltyInclusive: mean((w) => w.labour.byRole[role].penaltyInclusive),
      superannuation: mean((w) => w.labour.byRole[role].superannuation),
      onCosts: mean((w) => w.labour.byRole[role].onCosts),
      total: mean((w) => w.labour.byRole[role].total),
    };
  }

  return {
    revenue: {
      byGroup: revenueByGroup,
      incGst: mean((w) => w.revenue.incGst),
      gstRate: template.revenue.gstRate,
      gstDivisor: template.revenue.gstDivisor,
      gst: mean((w) => w.revenue.gst),
      exGst: mean((w) => w.revenue.exGst),
    },
    costOfSales: {
      byGroup: costByGroup,
      total: mean((w) => w.costOfSales.total),
      wasteCost: mean((w) => w.costOfSales.wasteCost),
    },
    labour: {
      byRole: labourByRole,
      superannuationRate: template.labour.superannuationRate,
      onCostRate: template.labour.onCostRate,
      penaltyMultiplier: {
        weekday: { ...template.labour.penaltyMultiplier.weekday },
        saturday: { ...template.labour.penaltyMultiplier.saturday },
        sunday: { ...template.labour.penaltyMultiplier.sunday },
      },
      hours: mean((w) => w.labour.hours),
      ordinaryWages: mean((w) => w.labour.ordinaryWages),
      penaltyLoading: mean((w) => w.labour.penaltyLoading),
      superannuation: mean((w) => w.labour.superannuation),
      onCosts: mean((w) => w.labour.onCosts),
      total: mean((w) => w.labour.total),
      percentOfRevenueExGst: mean((w) => w.labour.percentOfRevenueExGst),
    },
    overheads: {
      fixed: { ...template.overheads.fixed },
      fixedTotal: template.overheads.fixedTotal,
      cardFees: {
        revenueIncGst: mean((w) => w.overheads.cardFees.revenueIncGst),
        cardShareOfSales: template.overheads.cardFees.cardShareOfSales,
        cardRevenue: mean((w) => w.overheads.cardFees.cardRevenue),
        cardFeePercent: template.overheads.cardFees.cardFeePercent,
        variable: mean((w) => w.overheads.cardFees.variable),
      },
      total: mean((w) => w.overheads.total),
    },
    operatingProfit: {
      revenueExGst: mean((w) => w.operatingProfit.revenueExGst),
      costOfSales: mean((w) => w.operatingProfit.costOfSales),
      labour: mean((w) => w.operatingProfit.labour),
      overheads: mean((w) => w.operatingProfit.overheads),
      value: mean((w) => w.operatingProfit.value),
      marginPercent: mean((w) => w.operatingProfit.marginPercent),
    },
  };
}

/**
 * Run a scenario.
 *
 * Invalid parameters do not block the run: the simulation uses a bounds-clamped
 * copy and the hard violations come back in the result, because an agent
 * exploring the space learns more from "here is what that would do, and here is
 * why it is not allowed" than from a bare rejection.
 */
/** Milliseconds, from the highest-resolution clock the runtime offers. */
function now(): number {
  return typeof performance !== "undefined" && typeof performance.now === "function"
    ? performance.now()
    : Date.now();
}

/** Mean waste cost per product group across the runs, in AUD per week. */
function meanWasteCostByGroup(runsMetrics: readonly RunMetrics[]): Record<ProductGroup, number> {
  const totals = { coffee: 0, otherDrinks: 0, food: 0 } as Record<ProductGroup, number>;
  if (runsMetrics.length === 0) return totals;
  for (const run of runsMetrics) {
    for (const group of PRODUCT_GROUPS) totals[group] += run.waste.costByGroup[group];
  }
  for (const group of PRODUCT_GROUPS) totals[group] /= runsMetrics.length;
  return totals;
}

export function runSimulation(
  params: ScenarioParameters,
  cafe: CafeProfile,
  options: RunSimulationOptions = {},
): SimulationResult {
  const warnings: string[] = [];

  const requestedRuns = options.runs ?? DEFAULT_RUNS;
  const bounds = PARAMETER_BOUNDS.runs;
  let runs = Number.isFinite(requestedRuns) ? Math.round(requestedRuns) : DEFAULT_RUNS;
  if (runs < bounds.min || runs > bounds.max) {
    const clamped = Math.min(bounds.max, Math.max(bounds.min, runs));
    warnings.push(
      `Requested ${requestedRuns} runs; the model allows ${bounds.min}–${bounds.max}, so ${clamped} were run.`,
    );
    runs = clamped;
  }

  const seed = Number.isFinite(options.seed) ? Math.trunc(options.seed as number) : DEFAULT_SEED;
  const assumptions = options.assumptions ?? defaultEngineAssumptions();

  const validation = validateParameters(params);
  const safeParams = validation.valid ? params : clampToBounds(params);
  if (!validation.valid && !sameParameters(params, safeParams)) {
    warnings.push(
      "Some parameters were outside their bounds; the simulation ran on clamped values. See the violations for what was rejected.",
    );
  }

  const startedAt = now();
  const perRunMetrics: RunMetrics[] = [];
  const perRun: MetricsSummary[] = [];
  for (let index = 0; index < runs; index += 1) {
    const run = simulateWeek(safeParams, cafe, assumptions, seed + index);
    perRunMetrics.push(run);
    perRun.push(summariseRun(run));
  }

  // Every run sees the same parameters, so run zero's warnings are the week's
  // warnings; they are deduplicated anyway in case that ever stops being true.
  for (const warning of perRunMetrics[0]?.warnings ?? []) {
    if (!warnings.includes(warning)) warnings.push(warning);
  }

  // `runs` was clamped to at least one above, so there is always a first run to
  // read the working's constants from.
  const [firstRun] = perRunMetrics;

  const summary = meanSummary(perRun);
  const violations: ConstraintViolation[] = [...validation.violations];
  if (options.ownerConstraints) {
    violations.push(...evaluateOwnerConstraints(summary, params, options.ownerConstraints));
  }

  // Already computed above; recomputing would validate the same parameters twice.
  for (const violation of validation.violations) {
    if (violation.code === "BELOW_MINIMUM_ENGAGEMENT") warnings.push(violation.message);
  }

  return {
    scenarioId: options.scenarioId ?? "draft",
    params: cloneParameters(params),
    runs,
    seed,
    computedAt: options.computedAt ?? new Date().toISOString(),
    summary,
    p10: percentileSummary(perRun, 0.1),
    p90: percentileSummary(perRun, 0.9),
    meanCells: meanCells(perRunMetrics),
    working: meanWorking(firstRun.working, perRunMetrics),
    perRun,
    wasteCostByGroup: meanWasteCostByGroup(perRunMetrics),
    durationMs: Math.max(0, now() - startedAt),
    violations,
    warnings,
  };
}

/** Deep copy so a stored result can never be changed by a later edit to the draft. */
export function cloneParameters(params: ScenarioParameters): ScenarioParameters {
  const roster = {} as ScenarioParameters["roster"];
  for (const day of DAY_TYPES) {
    const byDaypart = {} as ScenarioParameters["roster"][typeof day];
    for (const daypart of DAYPARTS) byDaypart[daypart] = { ...params.roster[day][daypart] };
    roster[day] = byDaypart;
  }
  return {
    prices: { ...params.prices },
    prep: { ...params.prep },
    hours: {
      weekday: { ...params.hours.weekday },
      saturday: { ...params.hours.saturday },
      sunday: { ...params.hours.sunday },
    },
    roster,
  };
}

function sameParameters(a: ScenarioParameters, b: ScenarioParameters): boolean {
  for (const group of PRODUCT_GROUPS) {
    if (a.prices[group] !== b.prices[group]) return false;
    if (a.prep[group] !== b.prep[group]) return false;
  }
  for (const day of DAY_TYPES) {
    if (a.hours[day].open !== b.hours[day].open) return false;
    if (a.hours[day].openAt !== b.hours[day].openAt) return false;
    if (a.hours[day].closeAt !== b.hours[day].closeAt) return false;
    for (const daypart of DAYPARTS) {
      for (const role of STAFF_ROLES) {
        if (a.roster[day][daypart][role] !== b.roster[day][daypart][role]) return false;
      }
    }
  }
  return true;
}

/** Metric keys a headline panel shows first, most consequential first. */
export const HEADLINE_METRIC_KEYS: readonly MetricKey[] = [
  "operatingProfit",
  "operatingMarginPercent",
  "revenueExGst",
  "labourPercentOfRevenue",
  "customersServed",
  "customersLostPercent",
  "avgWaitMinutes",
  "wastePercentOfCostOfSales",
  "utilisationOverall",
];
