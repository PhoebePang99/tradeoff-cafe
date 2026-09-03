/**
 * The working must be the arithmetic, not a retelling of it.
 *
 * `ProfitAndLossWorking` exists so the interface can print the profit and loss
 * line by line without multiplying anything itself. That is only safe while
 * every part it prints still adds up to the total the headline shows, so these
 * tests reconcile every line against its own multiplicands *and* against the
 * figures `RunMetrics` and `MetricsSummary` already publish — at the sample
 * café, across seeds, and across fifty random legal weeks.
 */

import { describe, expect, it } from "vitest";

import {
  DAYPARTS,
  DAY_TYPES,
  OVERHEAD_KEYS,
  PARAMETER_BOUNDS,
  PRODUCT_GROUPS,
  SAMPLE_BASELINE_PARAMETERS,
  SAMPLE_CAFE,
  STAFF_ROLES,
} from "../model";
import type {
  ProfitAndLossWorking,
  RunMetrics,
  Roster,
  DayType,
  ScenarioParameters,
} from "../model/types";
import { runSimulation } from "./aggregate";
import { defaultEngineAssumptions } from "./costs";
import { simulateWeek, summariseRun } from "./simulate";

const cafe = SAMPLE_CAFE;
const baseline = SAMPLE_BASELINE_PARAMETERS;
const ASSUMPTIONS = defaultEngineAssumptions();

/** The brief's tolerance: the working may round, it may not disagree. */
const TOLERANCE = 1e-6;

function expectClose(actual: number, expected: number, what: string): void {
  expect(Number.isFinite(actual), `${what}: finite`).toBe(true);
  expect(Number.isFinite(expected), `${what}: expected finite`).toBe(true);
  expect(Math.abs(actual - expected), `${what}: ${actual} vs ${expected}`).toBeLessThanOrEqual(
    TOLERANCE,
  );
}

function sum(values: readonly number[]): number {
  return values.reduce((total, value) => total + value, 0);
}

/**
 * Every line of the working against the parts it claims to be made of. This is
 * the check the interface depends on: a printed row reads "1,812 sold × $5.60 =
 * $10,147", and all three of those numbers come from here.
 */
function expectWorkingIsSelfConsistent(working: ProfitAndLossWorking, label: string): void {
  const { revenue, costOfSales, labour, overheads, operatingProfit } = working;

  /* Revenue */
  for (const group of PRODUCT_GROUPS) {
    const line = revenue.byGroup[group];
    expectClose(line.incGst, line.itemsSold * line.price, `${label} revenue.${group}.incGst`);
  }
  expectClose(
    sum(PRODUCT_GROUPS.map((group) => revenue.byGroup[group].incGst)),
    revenue.incGst,
    `${label} revenue: groups sum to takings`,
  );
  expectClose(revenue.gstDivisor, 1 + revenue.gstRate, `${label} revenue.gstDivisor`);
  expectClose(revenue.exGst, revenue.incGst / revenue.gstDivisor, `${label} revenue.exGst`);
  expectClose(revenue.gst, revenue.incGst - revenue.exGst, `${label} revenue.gst`);

  /* Cost of sales */
  for (const group of PRODUCT_GROUPS) {
    const line = costOfSales.byGroup[group];
    expectClose(line.soldCost, line.itemsSold * line.unitCost, `${label} cos.${group}.soldCost`);
    expectClose(line.wasteCost, line.itemsWasted * line.unitCost, `${label} cos.${group}.wasteCost`);
    expectClose(line.total, line.soldCost + line.wasteCost, `${label} cos.${group}.total`);
  }
  expectClose(
    sum(PRODUCT_GROUPS.map((group) => costOfSales.byGroup[group].total)),
    costOfSales.total,
    `${label} cost of sales: groups sum to total`,
  );
  expectClose(
    sum(PRODUCT_GROUPS.map((group) => costOfSales.byGroup[group].wasteCost)),
    costOfSales.wasteCost,
    `${label} cost of sales: waste sums to waste cost`,
  );

  /* Labour */
  for (const role of STAFF_ROLES) {
    const line = labour.byRole[role];
    expectClose(
      sum(DAY_TYPES.map((dayType) => line.hoursByDayType[dayType])),
      line.hours,
      `${label} labour.${role}: day types sum to hours`,
    );
    expectClose(
      line.ordinaryWages,
      line.hours * line.baseHourlyRate,
      `${label} labour.${role}.ordinaryWages`,
    );
    expectClose(
      line.penaltyInclusive,
      line.ordinaryWages + line.penaltyLoading,
      `${label} labour.${role}.penaltyInclusive`,
    );
    expectClose(
      line.total,
      line.ordinaryWages + line.penaltyLoading + line.superannuation + line.onCosts,
      `${label} labour.${role}.total`,
    );
    // Superannuation and on-costs are charged on the penalty-inclusive wage, not
    // on the ordinary one — the difference is the whole point of showing both.
    expectClose(
      line.superannuation,
      line.penaltyInclusive * labour.superannuationRate,
      `${label} labour.${role}.superannuation`,
    );
    expectClose(
      line.onCosts,
      line.penaltyInclusive * labour.onCostRate,
      `${label} labour.${role}.onCosts`,
    );
  }
  for (const part of ["hours", "ordinaryWages", "penaltyLoading", "superannuation", "onCosts", "total"] as const) {
    expectClose(
      sum(STAFF_ROLES.map((role) => labour.byRole[role][part])),
      labour[part],
      `${label} labour.${part}: roles sum to total`,
    );
  }

  /* Overheads */
  expectClose(
    sum(OVERHEAD_KEYS.map((key) => overheads.fixed[key])),
    overheads.fixedTotal,
    `${label} overheads: fixed lines sum to fixed total`,
  );
  const card = overheads.cardFees;
  expectClose(
    card.cardRevenue,
    Math.max(0, card.revenueIncGst) * card.cardShareOfSales,
    `${label} overheads.cardFees.cardRevenue`,
  );
  expectClose(
    card.variable,
    (card.cardRevenue * card.cardFeePercent) / 100,
    `${label} overheads.cardFees.variable`,
  );
  expectClose(
    overheads.total,
    overheads.fixedTotal + card.variable,
    `${label} overheads.total: fixed + variable`,
  );

  /* Operating profit */
  expectClose(operatingProfit.revenueExGst, revenue.exGst, `${label} profit.revenueExGst`);
  expectClose(operatingProfit.costOfSales, costOfSales.total, `${label} profit.costOfSales`);
  expectClose(operatingProfit.labour, labour.total, `${label} profit.labour`);
  expectClose(operatingProfit.overheads, overheads.total, `${label} profit.overheads`);
  expectClose(
    operatingProfit.value,
    operatingProfit.revenueExGst -
      operatingProfit.costOfSales -
      operatingProfit.labour -
      operatingProfit.overheads,
    `${label} profit.value: the subtraction on screen`,
  );
}

/** The working against the run's own published totals. */
function expectWorkingMatchesRun(run: RunMetrics, label: string): void {
  const working = run.working;
  expectWorkingIsSelfConsistent(working, label);

  expectClose(working.revenue.incGst, run.revenue.incGst, `${label} vs run: revenue incl GST`);
  expectClose(working.revenue.exGst, run.revenue.exGst, `${label} vs run: revenue ex GST`);
  expectClose(working.revenue.gst, run.revenue.gst, `${label} vs run: GST`);
  expectClose(working.costOfSales.total, run.costOfSales.total, `${label} vs run: cost of sales`);
  expectClose(working.costOfSales.wasteCost, run.costOfSales.wasteCost, `${label} vs run: waste`);
  expectClose(working.labour.total, run.labour.total, `${label} vs run: labour`);
  expectClose(working.labour.hours, run.labour.hours, `${label} vs run: labour hours`);
  expectClose(working.overheads.total, run.overheads.total, `${label} vs run: overheads`);
  expectClose(working.overheads.fixedTotal, run.overheads.fixed, `${label} vs run: fixed overheads`);
  expectClose(
    working.overheads.cardFees.variable,
    run.overheads.variable,
    `${label} vs run: card fees`,
  );
  expectClose(working.operatingProfit.value, run.operatingProfit, `${label} vs run: profit`);
  expectClose(
    working.operatingProfit.marginPercent,
    run.operatingMarginPercent,
    `${label} vs run: margin`,
  );
  expectClose(
    working.labour.percentOfRevenueExGst,
    run.labourPercentOfRevenue,
    `${label} vs run: labour share`,
  );

  for (const role of STAFF_ROLES) {
    expectClose(
      working.labour.byRole[role].hours,
      run.labour.byRole[role].hours,
      `${label} vs run: ${role} hours`,
    );
    expectClose(
      working.labour.byRole[role].total,
      run.labour.byRole[role].cost,
      `${label} vs run: ${role} cost`,
    );
  }
}

/** Every numeric leaf of the working, named by its path. */
function collectNonFinite(value: unknown, path: string, out: string[]): void {
  if (typeof value === "number") {
    if (!Number.isFinite(value)) out.push(`${path} = ${String(value)}`);
    return;
  }
  if (value !== null && typeof value === "object") {
    for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
      collectNonFinite(child, `${path}.${key}`, out);
    }
  }
}

function expectAllFinite(working: ProfitAndLossWorking, label: string): void {
  const bad: string[] = [];
  collectNonFinite(working, label, bad);
  expect(bad).toEqual([]);
}

/* ------------------------------------------------------------------ *
 * The sample café
 * ------------------------------------------------------------------ */

describe("the working reconciles with one seeded week", () => {
  for (const seed of [1, 2, 7, 41, 1009]) {
    it(`adds up at seed ${seed}`, () => {
      const run = simulateWeek(baseline, cafe, ASSUMPTIONS, seed);
      expectAllFinite(run.working, `seed ${seed}`);
      expectWorkingMatchesRun(run, `seed ${seed}`);
    });
  }

  it("carries the prices, unit costs, waste factors and award rates it was run with", () => {
    const run = simulateWeek(baseline, cafe, ASSUMPTIONS, 3);
    const working = run.working;

    for (const group of PRODUCT_GROUPS) {
      expect(working.revenue.byGroup[group].price).toBe(baseline.prices[group]);
      expect(working.costOfSales.byGroup[group].unitCost).toBe(cafe.costs.unitCost[group]);
      expect(working.costOfSales.byGroup[group].wasteFactor).toBe(cafe.costs.wasteFactor[group]);
    }
    for (const role of STAFF_ROLES) {
      expect(working.labour.byRole[role].baseHourlyRate).toBe(cafe.staff[role].baseHourlyRate);
      expect(working.labour.byRole[role].employmentType).toBe(cafe.staff[role].employmentType);
      expect(working.labour.byRole[role].classificationLabel).toBe(
        cafe.staff[role].classificationLabel,
      );
    }
    for (const key of OVERHEAD_KEYS) {
      expect(working.overheads.fixed[key]).toBe(cafe.overheads[key]);
    }
    expect(working.revenue.gstRate).toBe(ASSUMPTIONS.gstRate);
    expect(working.labour.superannuationRate).toBe(ASSUMPTIONS.superannuationRate);
    expect(working.labour.onCostRate).toBe(ASSUMPTIONS.onCostRate);
    for (const dayType of DAY_TYPES) {
      expect(working.labour.penaltyMultiplier[dayType]).toEqual(ASSUMPTIONS.penalty[dayType]);
    }
  });

  it("is deterministic, so two runs of a seed are the same working", () => {
    expect(simulateWeek(baseline, cafe, ASSUMPTIONS, 12).working).toEqual(
      simulateWeek(baseline, cafe, ASSUMPTIONS, 12).working,
    );
  });

  it("survives a week nobody worked and nobody bought anything in", () => {
    const shut: ScenarioParameters = {
      ...baseline,
      hours: {
        weekday: { open: false, openAt: 7, closeAt: 15 },
        saturday: { open: false, openAt: 7, closeAt: 15 },
        sunday: { open: false, openAt: 7, closeAt: 15 },
      },
    };
    const run = simulateWeek(shut, cafe, ASSUMPTIONS, 5);
    expectAllFinite(run.working, "closed week");
    expectWorkingMatchesRun(run, "closed week");
    // No revenue means no margin to quote, so the placeholder is a flat zero
    // rather than a division by nothing.
    expect(run.working.operatingProfit.marginPercent).toBe(0);
    expect(run.working.labour.percentOfRevenueExGst).toBe(0);
  });
});

/* ------------------------------------------------------------------ *
 * Fifty random legal weeks
 * ------------------------------------------------------------------ */

describe("the working reconciles across the reachable parameter space", () => {
  it("adds up for 50 random legal parameter sets", () => {
    // A tiny deterministic generator, so a failure is reproducible from its index.
    let state = 987654321;
    const nextUnit = (): number => {
      state = (state * 1103515245 + 12345) % 2147483648;
      return state / 2147483648;
    };
    const pick = (min: number, max: number): number => min + (max - min) * nextUnit();
    const pickInt = (min: number, max: number): number => Math.round(pick(min, max));

    for (let index = 0; index < 50; index += 1) {
      const roster = {} as Roster;
      for (const day of DAY_TYPES) {
        const byDaypart = {} as Roster[DayType];
        for (const daypart of DAYPARTS) {
          byDaypart[daypart] = {
            barista: pickInt(0, PARAMETER_BOUNDS.headcount.barista.max),
            frontOfHouse: pickInt(0, PARAMETER_BOUNDS.headcount.frontOfHouse.max),
            kitchen: pickInt(0, PARAMETER_BOUNDS.headcount.kitchen.max),
          };
        }
        roster[day] = byDaypart;
      }

      const prices = {} as ScenarioParameters["prices"];
      const prep = {} as ScenarioParameters["prep"];
      for (const group of PRODUCT_GROUPS) {
        prices[group] = pick(
          PARAMETER_BOUNDS.prices[group].min,
          PARAMETER_BOUNDS.prices[group].max,
        );
        prep[group] = pick(PARAMETER_BOUNDS.prep[group].min, PARAMETER_BOUNDS.prep[group].max);
      }

      const hours = {} as ScenarioParameters["hours"];
      for (const day of DAY_TYPES) {
        const openAt = pick(PARAMETER_BOUNDS.openAt.min, PARAMETER_BOUNDS.openAt.max);
        hours[day] = {
          open: nextUnit() > 0.15,
          openAt,
          closeAt: Math.min(PARAMETER_BOUNDS.closeAt.max, openAt + pick(1, 10)),
        };
      }

      const params: ScenarioParameters = { prices, hours, roster, prep };
      const run = simulateWeek(params, cafe, ASSUMPTIONS, index);
      expectAllFinite(run.working, `random #${index}`);
      expectWorkingMatchesRun(run, `random #${index}`);
    }
  });
});

/* ------------------------------------------------------------------ *
 * The mean across runs
 * ------------------------------------------------------------------ */

describe("the mean working reconciles with the summary it sits under", () => {
  it("adds up, and agrees with every headline figure", () => {
    const result = runSimulation(baseline, cafe, { runs: 12, seed: 4 });
    const working = result.working;
    const summary = result.summary;

    expectAllFinite(working, "mean working");
    expectWorkingIsSelfConsistent(working, "mean working");

    expectClose(working.revenue.incGst, summary.revenueIncGst, "mean: revenue incl GST");
    expectClose(working.revenue.exGst, summary.revenueExGst, "mean: revenue ex GST");
    expectClose(working.revenue.gst, summary.gst, "mean: GST");
    expectClose(working.costOfSales.total, summary.costOfSales, "mean: cost of sales");
    expectClose(working.costOfSales.wasteCost, summary.wasteCost, "mean: waste");
    expectClose(working.labour.total, summary.labourCost, "mean: labour");
    expectClose(working.labour.hours, summary.staffHours, "mean: labour hours");
    expectClose(
      working.labour.percentOfRevenueExGst,
      summary.labourPercentOfRevenue,
      "mean: labour share",
    );
    expectClose(working.overheads.total, summary.overheads, "mean: overheads");
    expectClose(working.operatingProfit.value, summary.operatingProfit, "mean: operating profit");
    expectClose(
      working.operatingProfit.marginPercent,
      summary.operatingMarginPercent,
      "mean: operating margin",
    );

    for (const role of STAFF_ROLES) {
      expectClose(
        working.labour.byRole[role].hours,
        summary[
          role === "barista"
            ? "staffHoursBarista"
            : role === "frontOfHouse"
              ? "staffHoursFrontOfHouse"
              : "staffHoursKitchen"
        ],
        `mean: ${role} hours`,
      );
    }
  });

  it("is the element-wise mean of the runs it averaged", () => {
    const result = runSimulation(baseline, cafe, { runs: 6, seed: 21 });
    const runs = Array.from({ length: 6 }, (_, index) =>
      simulateWeek(baseline, cafe, defaultEngineAssumptions(), 21 + index),
    );

    const meanOf = (read: (run: RunMetrics) => number): number =>
      runs.reduce((total, run) => total + read(run), 0) / runs.length;

    expectClose(
      result.working.revenue.byGroup.coffee.itemsSold,
      meanOf((run) => run.working.revenue.byGroup.coffee.itemsSold),
      "mean coffees sold",
    );
    expectClose(
      result.working.labour.byRole.barista.hoursByDayType.saturday,
      meanOf((run) => run.working.labour.byRole.barista.hoursByDayType.saturday),
      "mean Saturday barista hours",
    );
    expectClose(
      result.working.operatingProfit.value,
      meanOf((run) => run.operatingProfit),
      "mean operating profit",
    );
    // Constants are carried across, not averaged into something slightly else.
    expect(result.working.revenue.byGroup.coffee.price).toBe(baseline.prices.coffee);
    expect(result.working.overheads.fixedTotal).toBe(runs[0].working.overheads.fixedTotal);
  });

  it("still reconciles when only one week was run", () => {
    const result = runSimulation(baseline, cafe, { runs: 1, seed: 99 });
    expectWorkingIsSelfConsistent(result.working, "single run");
    expectClose(
      result.working.operatingProfit.value,
      summariseRun(simulateWeek(baseline, cafe, defaultEngineAssumptions(), 99)).operatingProfit,
      "single run: profit",
    );
  });
});
