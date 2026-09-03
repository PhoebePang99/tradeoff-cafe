/**
 * Adversarial verification of the engine (Stage 2).
 *
 * These tests do not check that the café model is *plausible*; the calibration
 * suite does that. They check that the engine cannot be made to emit a number
 * the interface would be embarrassed to print — NaN, Infinity, a negative
 * customer, a utilisation of 1.4, a week that does not add up — no matter how
 * hostile the parameters are. Anything reachable through the bounds registry, or
 * through a direct `simulateWeek` call that bypasses it, is fair game.
 */

import { describe, expect, it } from "vitest";

import {
  DAYPARTS,
  DAY_TYPES,
  DAYS_PER_WEEK,
  METRIC_KEYS,
  PARAMETER_BOUNDS,
  PRODUCT_GROUPS,
  STAFF_ROLES,
} from "../model/types";
import type {
  CafeProfile,
  CellMetrics,
  DayType,
  ProductGroup,
  RunMetrics,
  Roster,
  ScenarioParameters,
  SimulationResult,
  StaffRole,
} from "../model/types";
import { SAMPLE_CAFE, SAMPLE_BASELINE_PARAMETERS } from "../model/sampleCafe";
import { QUEUE_SAMPLE_MINUTES } from "./service";
import { attachRatesAtPrices } from "./demand";
import { cloneParameters, runSimulation } from "./aggregate";
import { defaultEngineAssumptions } from "./costs";
import { deltaDisplay, describeDeltas, describeSummary, tradeoffSentences } from "./explain";
import { simulateWeek, summariseRun } from "./simulate";

/* ------------------------------------------------------------------ *
 * Helpers
 * ------------------------------------------------------------------ */

const EPSILON = 1e-6;

function clone<T>(value: T): T {
  return structuredClone(value);
}

/** Freeze every nested object so any write throws in ES module strict mode. */
function deepFreeze<T>(value: T): T {
  if (value === null || typeof value !== "object") return value;
  for (const child of Object.values(value as Record<string, unknown>)) deepFreeze(child);
  return Object.freeze(value);
}

/** Every non-finite number in an arbitrary result tree, named by its path. */
function collectNonFinite(value: unknown, path: string, out: string[]): void {
  if (typeof value === "number") {
    if (!Number.isFinite(value)) out.push(`${path} = ${String(value)}`);
    return;
  }
  if (Array.isArray(value)) {
    value.forEach((item, index) => collectNonFinite(item, `${path}[${index}]`, out));
    return;
  }
  if (value !== null && typeof value === "object") {
    for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
      collectNonFinite(child, `${path}.${key}`, out);
    }
  }
}

function expectAllFinite(value: unknown, label: string): void {
  const bad: string[] = [];
  collectNonFinite(value, label, bad);
  expect(bad).toEqual([]);
}

function uniformRoster(counts: Record<StaffRole, number>): Roster {
  const roster = {} as Roster;
  for (const day of DAY_TYPES) {
    const byDaypart = {} as Roster[DayType];
    for (const daypart of DAYPARTS) byDaypart[daypart] = { ...counts };
    roster[day] = byDaypart;
  }
  return roster;
}

function baseParams(): ScenarioParameters {
  return cloneParameters(SAMPLE_BASELINE_PARAMETERS);
}

function allDaysHours(open: boolean, openAt: number, closeAt: number): ScenarioParameters["hours"] {
  return {
    weekday: { open, openAt, closeAt },
    saturday: { open, openAt, closeAt },
    sunday: { open, openAt, closeAt },
  };
}

/** Expected number of 15-minute queue samples for a cell's open hours. */
function expectedQueueSamples(hoursOpen: number): number {
  const minutes = Math.round(hoursOpen * 60);
  return minutes > 0 ? Math.ceil(minutes / QUEUE_SAMPLE_MINUTES) : 0;
}

function sumCells(cells: readonly CellMetrics[], pick: (cell: CellMetrics) => number): number {
  return cells.reduce((total, cell) => total + pick(cell), 0);
}

/**
 * The whole invariant contract from ARCHITECTURE.md §5, applied to one week.
 * Every hostile scenario below runs through this, so a new failure mode shows up
 * as a named assertion rather than as an odd-looking headline number.
 */
function assertRunInvariants(run: RunMetrics, label: string): void {
  expectAllFinite(run, label);

  // --- customers ------------------------------------------------------------
  expect(run.customers.arrivals, `${label}: arrivals >= 0`).toBeGreaterThanOrEqual(0);
  expect(run.customers.served, `${label}: served >= 0`).toBeGreaterThanOrEqual(0);
  expect(run.customers.lost, `${label}: lost >= 0`).toBeGreaterThanOrEqual(0);
  expect(run.customers.served, `${label}: served <= arrivals`).toBeLessThanOrEqual(
    run.customers.arrivals + EPSILON,
  );
  // Exact, not "at most": a customer who is neither served nor lost has been
  // silently dropped, and the lost-customers headline would understate.
  expect(
    run.customers.served + run.customers.lost,
    `${label}: every arrival is either served or lost`,
  ).toBeCloseTo(run.customers.arrivals, 9);
  expect(run.customers.lostPercent).toBeGreaterThanOrEqual(0);
  expect(run.customers.lostPercent).toBeLessThanOrEqual(100 + EPSILON);

  // --- cells ----------------------------------------------------------------
  expect(run.cells).toHaveLength(DAY_TYPES.length * DAYPARTS.length);
  for (const cell of run.cells) {
    const where = `${label}: ${cell.dayType}/${cell.daypart}`;
    expect(cell.days, `${where}: days weighting`).toBe(DAYS_PER_WEEK[cell.dayType]);
    expect(cell.arrivals, `${where}: arrivals >= 0`).toBeGreaterThanOrEqual(0);
    expect(cell.served, `${where}: served <= arrivals`).toBeLessThanOrEqual(cell.arrivals + EPSILON);
    expect(cell.lost, `${where}: lost split`).toBeCloseTo(
      cell.lostToWait + cell.lostToCapacity + cell.lostToUnavailable,
      9,
    );
    expect(cell.served + cell.lost, `${where}: served + lost = arrivals`).toBeCloseTo(
      cell.arrivals,
      9,
    );
    expect(cell.avgWaitMinutes, `${where}: wait >= 0`).toBeGreaterThanOrEqual(0);
    expect(cell.avgWaitMinutes, `${where}: avg <= max wait`).toBeLessThanOrEqual(
      cell.maxWaitMinutes + EPSILON,
    );
    expect(cell.maxQueue, `${where}: queue >= 0`).toBeGreaterThanOrEqual(0);

    expect(cell.queueSeries.length, `${where}: queueSeries length vs hoursOpen`).toBe(
      expectedQueueSamples(cell.hoursOpen),
    );
    for (const sample of cell.queueSeries) {
      expect(sample, `${where}: queue sample >= 0`).toBeGreaterThanOrEqual(0);
    }

    for (const group of PRODUCT_GROUPS) {
      expect(cell.itemsSold[group], `${where}: ${group} sold >= 0`).toBeGreaterThanOrEqual(0);
      expect(cell.itemsPrepared[group], `${where}: ${group} prepared >= 0`).toBeGreaterThanOrEqual(0);
      expect(cell.itemsWasted[group], `${where}: ${group} waste >= 0`).toBeGreaterThanOrEqual(0);
      expect(cell.itemsSold[group], `${where}: ${group} sold <= demanded`).toBeLessThanOrEqual(
        cell.itemsDemanded[group] + EPSILON,
      );
      // Coffee is made to order (DECISIONS.md), so only the stocked groups are
      // bounded by what was prepared.
      if (group !== "coffee") {
        expect(cell.itemsSold[group], `${where}: ${group} sold <= prepared`).toBeLessThanOrEqual(
          cell.itemsPrepared[group] + EPSILON,
        );
      }
    }

    for (const role of STAFF_ROLES) {
      expect(cell.utilisation[role], `${where}: ${role} utilisation >= 0`).toBeGreaterThanOrEqual(0);
      expect(cell.utilisation[role], `${where}: ${role} utilisation <= 1`).toBeLessThanOrEqual(1);
      expect(cell.staffHours[role], `${where}: ${role} hours weighting`).toBeCloseTo(
        cell.staffing[role] * cell.hoursOpen * cell.days,
        9,
      );
    }
  }

  // --- the week adds up -----------------------------------------------------
  expect(sumCells(run.cells, (cell) => cell.arrivals)).toBeCloseTo(run.customers.arrivals, 6);
  expect(sumCells(run.cells, (cell) => cell.served)).toBeCloseTo(run.customers.served, 6);
  expect(sumCells(run.cells, (cell) => cell.lost)).toBeCloseTo(run.customers.lost, 6);
  expect(sumCells(run.cells, (cell) => cell.revenueIncGst)).toBeCloseTo(run.revenue.incGst, 6);
  for (const role of STAFF_ROLES) {
    expect(
      sumCells(run.cells, (cell) => cell.staffHours[role]),
      `${label}: ${role} weekly hours = sum of cells`,
    ).toBeCloseTo(run.labour.byRole[role].hours, 6);
  }

  // --- money ----------------------------------------------------------------
  expect(run.revenue.exGst + run.revenue.gst).toBeCloseTo(run.revenue.incGst, 6);
  expect(run.costOfSales.total).toBeGreaterThanOrEqual(0);
  expect(run.costOfSales.wasteCost).toBeGreaterThanOrEqual(0);
  expect(run.costOfSales.wasteCost).toBeLessThanOrEqual(run.costOfSales.total + EPSILON);
  expect(run.labour.total).toBeGreaterThanOrEqual(0);
  expect(run.labour.hours).toBeGreaterThanOrEqual(0);
  expect(run.overheads.total).toBeCloseTo(run.overheads.fixed + run.overheads.variable, 6);
  expect(run.operatingProfit).toBeCloseTo(
    run.revenue.exGst - run.costOfSales.total - run.labour.total - run.overheads.total,
    6,
  );
  expect(run.waste.cost).toBeCloseTo(run.costOfSales.wasteCost, 9);

  // --- utilisation ----------------------------------------------------------
  for (const role of STAFF_ROLES) {
    expect(run.utilisation[role], `${label}: ${role} weekly utilisation`).toBeGreaterThanOrEqual(0);
    expect(run.utilisation[role], `${label}: ${role} weekly utilisation`).toBeLessThanOrEqual(1);
  }

  // --- the flat headline set ------------------------------------------------
  const summary = summariseRun(run);
  expectAllFinite(summary, `${label}.summary`);
  for (const key of METRIC_KEYS) {
    expect(summary[key], `${label}: ${key} is a number`).toBeTypeOf("number");
  }
  expect(summary.utilisationOverall).toBeGreaterThanOrEqual(0);
  expect(summary.utilisationOverall).toBeLessThanOrEqual(1);
  expect(summary.customersLost).toBeGreaterThanOrEqual(0);
  expect(summary.wasteCost).toBeGreaterThanOrEqual(0);
}

function assertResultInvariants(result: SimulationResult, label: string): void {
  expectAllFinite(result, label);
  expect(result.perRun).toHaveLength(result.runs);
  expect(result.meanCells).toHaveLength(DAY_TYPES.length * DAYPARTS.length);
  for (const cell of result.meanCells) {
    expect(cell.served, `${label}: mean served <= mean arrivals`).toBeLessThanOrEqual(
      cell.arrivals + EPSILON,
    );
    expect(cell.queueSeries.length, `${label}: mean queueSeries length`).toBe(
      expectedQueueSamples(cell.hoursOpen),
    );
    // The averaged cells are what the WeekBoard draws. A cell whose typical wait
    // is longer than its own peak wait is not a rounding wart, it is a picture
    // that cannot be true.
    expect(
      cell.avgWaitMinutes,
      `${label}: ${cell.dayType}/${cell.daypart} mean avg wait <= mean peak wait`,
    ).toBeLessThanOrEqual(cell.maxWaitMinutes + EPSILON);
    for (const sample of cell.queueSeries) {
      expect(
        sample,
        `${label}: ${cell.dayType}/${cell.daypart} mean queue sample <= mean peak queue`,
      ).toBeLessThanOrEqual(cell.maxQueue + EPSILON);
    }
    for (const role of STAFF_ROLES) {
      expect(cell.utilisation[role]).toBeGreaterThanOrEqual(0);
      expect(cell.utilisation[role]).toBeLessThanOrEqual(1);
    }
  }
  for (const key of METRIC_KEYS) {
    const p10 = result.p10[key];
    const p90 = result.p90[key];
    expect(p10, `${label}: p10.${key} present`).toBeTypeOf("number");
    expect(p90, `${label}: p90.${key} present`).toBeTypeOf("number");
    if (typeof p10 === "number" && typeof p90 === "number") {
      expect(p10, `${label}: p10 <= p90 for ${key}`).toBeLessThanOrEqual(p90 + EPSILON);
    }
  }
}

const ASSUMPTIONS = defaultEngineAssumptions();

function run(params: ScenarioParameters, cafe: CafeProfile = SAMPLE_CAFE, seed = 7): RunMetrics {
  return simulateWeek(params, cafe, ASSUMPTIONS, seed);
}

/* ------------------------------------------------------------------ *
 * Hostile rosters
 * ------------------------------------------------------------------ */

describe("adversarial: rosters", () => {
  it("survives zero staff in every role while the doors are open", () => {
    const params: ScenarioParameters = {
      ...baseParams(),
      roster: uniformRoster({ barista: 0, frontOfHouse: 0, kitchen: 0 }),
    };
    const metrics = run(params);
    assertRunInvariants(metrics, "no staff");

    expect(metrics.customers.served).toBe(0);
    expect(metrics.revenue.incGst).toBe(0);
    expect(metrics.labour.total).toBe(0);
    expect(metrics.labour.hours).toBe(0);
    // Nobody can be served, so everyone who walks up walks away again.
    expect(metrics.customers.arrivals).toBeGreaterThan(0);
    expect(metrics.customers.lost).toBe(metrics.customers.arrivals);
    expect(metrics.customers.lostPercent).toBeCloseTo(100, 6);
    expect(metrics.wait.avgMinutes).toBe(0);
    expect(metrics.operatingProfit).toBeLessThan(0);
  });

  it.each(STAFF_ROLES)("survives zero %s with the other roles staffed", (missing) => {
    const counts: Record<StaffRole, number> = { barista: 2, frontOfHouse: 2, kitchen: 1 };
    counts[missing] = 0;
    const params: ScenarioParameters = { ...baseParams(), roster: uniformRoster(counts) };
    const metrics = run(params);
    assertRunInvariants(metrics, `no ${missing}`);

    if (missing === "barista") {
      // Nobody trained on the machine does not mean the machine is switched off:
      // whoever is on the floor covers it, at a crawl. Coffee stays on the menu
      // and becomes the bottleneck, so losing the last barista costs customers
      // instead of quietly making the cafe faster.
      const staffed = run({ ...baseParams(), roster: uniformRoster({ barista: 2, frontOfHouse: 2, kitchen: 1 }) });
      const coffeeSold = sumCells(metrics.cells, (cell) => cell.itemsSold.coffee);
      const staffedCoffee = sumCells(staffed.cells, (cell) => cell.itemsSold.coffee);
      expect(coffeeSold).toBeGreaterThan(0);
      expect(coffeeSold).toBeLessThan(staffedCoffee / 2);
      expect(metrics.customers.served).toBeLessThan(staffed.customers.served);
      expect(metrics.customers.lostPercent).toBeGreaterThan(staffed.customers.lostPercent);
      expect(metrics.utilisation.barista).toBe(0);
      expect(metrics.labour.byRole.barista.hours).toBe(0);
    }
    if (missing === "kitchen") {
      // Front of house can still hand over what was prepared ahead.
      const foodSold = sumCells(metrics.cells, (cell) => cell.itemsSold.food);
      expect(foodSold).toBeGreaterThanOrEqual(0);
      expect(metrics.labour.byRole.kitchen.hours).toBe(0);
      expect(metrics.labour.byRole.kitchen.cost).toBe(0);
    }
    expect(metrics.customers.served).toBeGreaterThanOrEqual(0);
  });

  it("survives the maximum roster the bounds allow", () => {
    const params: ScenarioParameters = {
      ...baseParams(),
      roster: uniformRoster({
        barista: PARAMETER_BOUNDS.headcount.barista.max,
        frontOfHouse: PARAMETER_BOUNDS.headcount.frontOfHouse.max,
        kitchen: PARAMETER_BOUNDS.headcount.kitchen.max,
      }),
    };
    const metrics = run(params);
    assertRunInvariants(metrics, "max roster");
    // Vastly over-staffed: nobody should be lost to the queue.
    expect(metrics.customers.lostPercent).toBeLessThan(5);
    expect(metrics.utilisation.barista).toBeLessThan(1);
  });

  it("only takes staff hours where a daypart is open", () => {
    const params: ScenarioParameters = {
      ...baseParams(),
      // Open only inside the morning window.
      hours: allDaysHours(true, 6.5, 10.5),
      roster: uniformRoster({ barista: 1, frontOfHouse: 1, kitchen: 1 }),
    };
    const metrics = run(params);
    assertRunInvariants(metrics, "morning only");

    for (const cell of metrics.cells) {
      if (cell.daypart === "morning") {
        expect(cell.hoursOpen).toBeCloseTo(4, 9);
        expect(cell.staffHours.barista).toBeCloseTo(4 * DAYS_PER_WEEK[cell.dayType], 9);
      } else {
        expect(cell.hoursOpen).toBe(0);
        expect(cell.arrivals).toBe(0);
        expect(cell.staffHours.barista).toBe(0);
        expect(cell.queueSeries).toEqual([]);
      }
    }
  });
});

/* ------------------------------------------------------------------ *
 * Hostile trading hours
 * ------------------------------------------------------------------ */

describe("adversarial: trading hours", () => {
  it("closes the whole week without producing a single number out of place", () => {
    const params: ScenarioParameters = { ...baseParams(), hours: allDaysHours(false, 6.5, 15) };
    const metrics = run(params);
    assertRunInvariants(metrics, "closed all week");

    expect(metrics.customers.arrivals).toBe(0);
    expect(metrics.customers.served).toBe(0);
    expect(metrics.labour.total).toBe(0);
    expect(metrics.labour.hours).toBe(0);
    expect(metrics.revenue.incGst).toBe(0);
    expect(metrics.revenue.exGst).toBe(0);
    expect(metrics.costOfSales.total).toBe(0);
    expect(metrics.waste.cost).toBe(0);
    expect(metrics.operatingMarginPercent).toBe(0);
    expect(metrics.labourPercentOfRevenue).toBe(0);
    expect(metrics.wait.worstCell).toBeNull();
    // Only the fixed overheads survive, so the loss is exactly the overheads.
    expect(metrics.operatingProfit).toBeCloseTo(-metrics.overheads.fixed, 6);
    for (const cell of metrics.cells) expect(cell.queueSeries).toEqual([]);
  });

  it("opens for fifteen minutes a day", () => {
    const params: ScenarioParameters = { ...baseParams(), hours: allDaysHours(true, 6.5, 6.75) };
    const metrics = run(params);
    assertRunInvariants(metrics, "15 minute day");

    const morning = metrics.cells.filter((cell) => cell.daypart === "morning");
    for (const cell of morning) {
      expect(cell.hoursOpen).toBeCloseTo(0.25, 9);
      expect(cell.queueSeries).toHaveLength(1);
    }
    expect(metrics.customers.arrivals).toBeGreaterThan(0);
    expect(metrics.labour.hours).toBeGreaterThan(0);
  });

  it("handles a day whose closing time is before its opening time", () => {
    const params: ScenarioParameters = { ...baseParams(), hours: allDaysHours(true, 15, 6) };
    const metrics = run(params);
    assertRunInvariants(metrics, "inverted hours");
    expect(metrics.customers.arrivals).toBe(0);
    expect(metrics.labour.hours).toBe(0);
  });

  it("handles openAt exactly equal to closeAt", () => {
    const params: ScenarioParameters = { ...baseParams(), hours: allDaysHours(true, 9, 9) };
    const metrics = run(params);
    assertRunInvariants(metrics, "zero-length day");
    expect(metrics.customers.arrivals).toBe(0);
  });

  it("handles the widest day the bounds allow, and off-grid opening times", () => {
    const widest: ScenarioParameters = {
      ...baseParams(),
      hours: allDaysHours(true, PARAMETER_BOUNDS.openAt.min, PARAMETER_BOUNDS.closeAt.max),
    };
    assertRunInvariants(run(widest), "widest legal day");

    // Off the 15-minute step grid on purpose: the queue sample grid must still
    // line up with the reported open hours.
    const offGrid: ScenarioParameters = { ...baseParams(), hours: allDaysHours(true, 6.1, 14.9) };
    assertRunInvariants(run(offGrid), "off-grid hours");
  });
});

/* ------------------------------------------------------------------ *
 * Hostile prices and preparation
 * ------------------------------------------------------------------ */

describe("adversarial: prices and preparation", () => {
  it("runs at the minimum and the maximum of every price bound", () => {
    const cheap: ScenarioParameters = {
      ...baseParams(),
      prices: {
        coffee: PARAMETER_BOUNDS.prices.coffee.min,
        otherDrinks: PARAMETER_BOUNDS.prices.otherDrinks.min,
        food: PARAMETER_BOUNDS.prices.food.min,
      },
    };
    const dear: ScenarioParameters = {
      ...baseParams(),
      prices: {
        coffee: PARAMETER_BOUNDS.prices.coffee.max,
        otherDrinks: PARAMETER_BOUNDS.prices.otherDrinks.max,
        food: PARAMETER_BOUNDS.prices.food.max,
      },
    };

    const cheapRun = run(cheap);
    const dearRun = run(dear);
    assertRunInvariants(cheapRun, "min prices");
    assertRunInvariants(dearRun, "max prices");

    // Monotonicity: the dearest possible menu cannot draw a bigger crowd.
    expect(dearRun.customers.arrivals).toBeLessThan(cheapRun.customers.arrivals);
  });

  it("runs at the minimum and the maximum of every prep bound", () => {
    const lean: ScenarioParameters = {
      ...baseParams(),
      prep: {
        coffee: PARAMETER_BOUNDS.prep.coffee.min,
        otherDrinks: PARAMETER_BOUNDS.prep.otherDrinks.min,
        food: PARAMETER_BOUNDS.prep.food.min,
      },
    };
    const lavish: ScenarioParameters = {
      ...baseParams(),
      prep: {
        coffee: PARAMETER_BOUNDS.prep.coffee.max,
        otherDrinks: PARAMETER_BOUNDS.prep.otherDrinks.max,
        food: PARAMETER_BOUNDS.prep.food.max,
      },
    };

    const leanRun = run(lean);
    const lavishRun = run(lavish);
    assertRunInvariants(leanRun, "min prep");
    assertRunInvariants(lavishRun, "max prep");

    // prep up => waste weakly up.
    expect(lavishRun.waste.cost).toBeGreaterThan(leanRun.waste.cost);
    expect(leanRun.waste.cost).toBeGreaterThanOrEqual(0);
  });

  it("keeps sold <= prepared for stocked groups even at the leanest prep", () => {
    const params: ScenarioParameters = {
      ...baseParams(),
      prep: { coffee: 0.5, otherDrinks: 0.5, food: 0.5 },
    };
    const metrics = run(params);
    for (const cell of metrics.cells) {
      expect(cell.itemsSold.food).toBeLessThanOrEqual(cell.itemsPrepared.food + EPSILON);
      expect(cell.itemsSold.otherDrinks).toBeLessThanOrEqual(cell.itemsPrepared.otherDrinks + EPSILON);
    }
  });
});

/* ------------------------------------------------------------------ *
 * Hostile café profiles
 * ------------------------------------------------------------------ */

describe("adversarial: café profile", () => {
  function withDemand(scale: number): CafeProfile {
    const cafe = clone(SAMPLE_CAFE);
    for (const day of DAY_TYPES) {
      for (const daypart of DAYPARTS) {
        cafe.demand.baseCustomersPerHour[day][daypart] *= scale;
      }
    }
    return cafe;
  }

  it("survives a café with literally no customers", () => {
    const cafe = withDemand(0);
    const metrics = run(baseParams(), cafe);
    assertRunInvariants(metrics, "zero demand");
    expect(metrics.customers.arrivals).toBe(0);
    expect(metrics.revenue.incGst).toBe(0);
    expect(metrics.costOfSales.total).toBe(0);
    expect(metrics.waste.percentOfCostOfSales).toBe(0);
    expect(metrics.operatingMarginPercent).toBe(0);
    // Staff are still rostered and still paid.
    expect(metrics.labour.total).toBeGreaterThan(0);
    for (const role of STAFF_ROLES) expect(metrics.utilisation[role]).toBe(0);
  });

  it("survives a stadium's worth of demand", () => {
    const cafe = withDemand(200);
    const metrics = run(baseParams(), cafe);
    assertRunInvariants(metrics, "huge demand");
    expect(metrics.customers.arrivals).toBeGreaterThan(10000);
    // The counter cannot cope, so almost everyone balks — but nothing breaks.
    expect(metrics.customers.lostPercent).toBeGreaterThan(50);
    expect(metrics.customers.served).toBeLessThan(metrics.customers.arrivals);
  });

  it("survives a fractional trickle of demand", () => {
    const cafe = withDemand(0.001);
    const metrics = run(baseParams(), cafe);
    assertRunInvariants(metrics, "tiny demand");
    expect(metrics.customers.arrivals).toBeLessThan(20);
  });

  it("survives a café where nobody buys anything", () => {
    const cafe = clone(SAMPLE_CAFE);
    cafe.demand.attachRates = { coffee: 0, otherDrinks: 0, food: 0 };
    const metrics = run(baseParams(), cafe);
    assertRunInvariants(metrics, "zero attach");
    expect(metrics.revenue.incGst).toBe(0);
    expect(metrics.costOfSales.total).toBe(0);
  });

  it("survives zero service rates in every role", () => {
    const cafe = clone(SAMPLE_CAFE);
    cafe.service.coffeesPerBaristaHour = 0;
    cafe.service.ordersPerFohHour = 0;
    cafe.service.foodItemsPerKitchenHour = 0;
    cafe.service.fallback.baristaOrdersPerHourWithoutFoh = 0;
    cafe.service.fallback.fohFoodItemsPerHourWithoutKitchen = 0;
    const metrics = run(baseParams(), cafe);
    assertRunInvariants(metrics, "zero service rates");
    expect(metrics.customers.served).toBe(0);
  });

  it("survives zero wait tolerance and zero balk steepness", () => {
    const impatient = clone(SAMPLE_CAFE);
    impatient.demand.waitToleranceMinutes = 0;
    assertRunInvariants(run(baseParams(), impatient), "zero wait tolerance");

    const indifferent = clone(SAMPLE_CAFE);
    indifferent.demand.balkSteepness = 0;
    assertRunInvariants(run(baseParams(), indifferent), "zero balk steepness");
  });

  it("survives zero demand noise and a zero-length opening ramp", () => {
    const cafe = clone(SAMPLE_CAFE);
    cafe.demand.demandNoiseCv = 0;
    cafe.demand.hoursRampMinutes = 0;
    const metrics = run(baseParams(), cafe);
    assertRunInvariants(metrics, "no noise, no ramp");
    // With the ramp switched off the cell is worth its full clock hours.
    const morning = metrics.cells.find(
      (cell) => cell.dayType === "weekday" && cell.daypart === "morning",
    );
    expect(morning?.hoursOpen).toBeCloseTo(4.5, 9);
  });
});

/* ------------------------------------------------------------------ *
 * Seeds, runs and determinism
 * ------------------------------------------------------------------ */

describe("adversarial: seeds and run counts", () => {
  it.each([0, -1, -987654321, 1, 2147483647, Number.MAX_SAFE_INTEGER])(
    "produces a finite, identical week for seed %s",
    (seed) => {
      const first = simulateWeek(baseParams(), SAMPLE_CAFE, ASSUMPTIONS, seed);
      const second = simulateWeek(baseParams(), SAMPLE_CAFE, ASSUMPTIONS, seed);
      assertRunInvariants(first, `seed ${seed}`);
      expect(first).toEqual(second);
    },
  );

  it("still simulates a valid week when handed a non-finite seed", () => {
    // createRng/deriveSeed sanitise the seed internally, so the *simulation* is
    // sound; every metric below must therefore be finite.
    for (const seed of [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
      const metrics = simulateWeek(baseParams(), SAMPLE_CAFE, ASSUMPTIONS, seed);
      const withoutSeed: Record<string, unknown> = { ...metrics };
      delete withoutSeed.seed;
      expectAllFinite(withoutSeed, `seed ${String(seed)} (metrics)`);
      expect(metrics.customers.arrivals).toBeGreaterThan(0);
      expect(metrics.operatingProfit).toBeTypeOf("number");
    }
  });

  it("does not echo a non-finite seed back into RunMetrics.seed", () => {
    // ARCHITECTURE.md §5: engine outputs must contain no NaN/Infinity. The seed
    // is sanitised for the generator but copied verbatim into the result, so a
    // caller that reaches simulateWeek directly (it is exported from
    // engine/index.ts) can put NaN into a RunMetrics the UI may render.
    for (const seed of [Number.NaN, Number.POSITIVE_INFINITY]) {
      const metrics = simulateWeek(baseParams(), SAMPLE_CAFE, ASSUMPTIONS, seed);
      expect(Number.isFinite(metrics.seed), `RunMetrics.seed for input ${String(seed)}`).toBe(true);
    }
  });

  it("gives different seeds different weeks", () => {
    const a = simulateWeek(baseParams(), SAMPLE_CAFE, ASSUMPTIONS, 11);
    const b = simulateWeek(baseParams(), SAMPLE_CAFE, ASSUMPTIONS, 12);
    expect(a.customers.arrivals).not.toBe(b.customers.arrivals);
  });

  it.each([1, 2, 200])("runs %s seeded weeks and reports a usable band", (runs) => {
    const result = runSimulation(baseParams(), SAMPLE_CAFE, {
      runs,
      seed: 3,
      computedAt: "2026-09-02T00:00:00.000Z",
    });
    expect(result.runs).toBe(runs);
    expect(result.warnings.filter((warning) => warning.includes("runs"))).toEqual([]);
    assertResultInvariants(result, `runs=${runs}`);
  });

  it.each([
    [0, 1],
    [-10, 1],
    [201, 200],
    [1e9, 200],
    [2.6, 3],
  ])("clamps a run count of %s to %s", (requested, expected) => {
    const result = runSimulation(baseParams(), SAMPLE_CAFE, { runs: requested, seed: 5 });
    expect(result.runs).toBe(expected);
    expect(result.perRun).toHaveLength(expected);
    assertResultInvariants(result, `runs=${requested}`);
  });

  it("falls back to the default run count for a non-finite request", () => {
    const result = runSimulation(baseParams(), SAMPLE_CAFE, { runs: Number.NaN, seed: 5 });
    expect(result.runs).toBeGreaterThanOrEqual(PARAMETER_BOUNDS.runs.min);
    expect(result.runs).toBeLessThanOrEqual(PARAMETER_BOUNDS.runs.max);
    assertResultInvariants(result, "runs=NaN");
  });

  it("reproduces a whole SimulationResult from the same seed", () => {
    const options = { runs: 6, seed: 42, computedAt: "2026-09-02T00:00:00.000Z" } as const;
    const a = runSimulation(baseParams(), SAMPLE_CAFE, options);
    const b = runSimulation(baseParams(), SAMPLE_CAFE, options);
    // `durationMs` is how long the machine took, not something the model
    // decided: it is the one field two identical runs may legitimately differ
    // on, so determinism is asserted over everything else.
    const { durationMs: durationA, ...restA } = a;
    const { durationMs: durationB, ...restB } = b;
    expect(restA).toEqual(restB);
    expect(durationA).toBeGreaterThanOrEqual(0);
    expect(Number.isFinite(durationB)).toBe(true);
  });
});

/* ------------------------------------------------------------------ *
 * Purity
 * ------------------------------------------------------------------ */

describe("adversarial: purity", () => {
  it("does not mutate deep-frozen parameters or café profile", () => {
    const params = deepFreeze(cloneParameters(SAMPLE_BASELINE_PARAMETERS));
    const cafe = deepFreeze(clone(SAMPLE_CAFE));
    const assumptions = deepFreeze(defaultEngineAssumptions());

    expect(() => simulateWeek(params, cafe, assumptions, 9)).not.toThrow();
    expect(() =>
      runSimulation(params, cafe, { runs: 3, seed: 9, assumptions, ownerConstraints: {} }),
    ).not.toThrow();
  });

  it("does not mutate out-of-bounds parameters while clamping them", () => {
    const hostile = cloneParameters(SAMPLE_BASELINE_PARAMETERS);
    hostile.prices.coffee = 999;
    hostile.prep.food = -4;
    hostile.roster.weekday.morning.barista = 99;
    hostile.hours.weekday.closeAt = 3; // closes before it opens
    const frozen = deepFreeze(hostile);

    const result = runSimulation(frozen, SAMPLE_CAFE, { runs: 2, seed: 4 });
    assertResultInvariants(result, "out-of-bounds params");

    // The result records what was asked for, and says the run was clamped.
    expect(result.params.prices.coffee).toBe(999);
    expect(result.violations.length).toBeGreaterThan(0);
    expect(result.warnings.some((warning) => warning.includes("clamped"))).toBe(true);
    // ...and the metrics describe the clamped café, not the impossible one.
    expect(result.summary.revenueIncGst).toBeGreaterThan(0);
  });

  it("returns an independent params snapshot that later edits cannot reach", () => {
    const params = cloneParameters(SAMPLE_BASELINE_PARAMETERS);
    const result = runSimulation(params, SAMPLE_CAFE, { runs: 1, seed: 1 });
    params.prices.coffee = 11;
    params.roster.sunday.lunch.kitchen = 4;
    expect(result.params.prices.coffee).toBe(SAMPLE_BASELINE_PARAMETERS.prices.coffee);
    expect(result.params.roster.sunday.lunch.kitchen).toBe(
      SAMPLE_BASELINE_PARAMETERS.roster.sunday.lunch.kitchen,
    );
  });
});

/* ------------------------------------------------------------------ *
 * Weekly weighting
 * ------------------------------------------------------------------ */

describe("adversarial: DAYS_PER_WEEK weighting", () => {
  /** Identical hours, roster and demand on every day type isolates the ×5. */
  function flatCafe(): CafeProfile {
    const cafe = clone(SAMPLE_CAFE);
    for (const day of DAY_TYPES) {
      for (const daypart of DAYPARTS) {
        cafe.demand.baseCustomersPerHour[day][daypart] =
          SAMPLE_CAFE.demand.baseCustomersPerHour.weekday[daypart];
      }
    }
    return cafe;
  }

  const flatParams: ScenarioParameters = {
    ...baseParams(),
    hours: allDaysHours(true, 7, 15),
    roster: uniformRoster({ barista: 2, frontOfHouse: 2, kitchen: 1 }),
  };

  it("weights weekday cells by exactly five days for every counting field", () => {
    const result = runSimulation(flatParams, flatCafe(), { runs: 40, seed: 21 });
    assertResultInvariants(result, "flat week");

    for (const daypart of DAYPARTS) {
      const weekday = result.meanCells.find(
        (cell) => cell.dayType === "weekday" && cell.daypart === daypart,
      );
      const saturday = result.meanCells.find(
        (cell) => cell.dayType === "saturday" && cell.daypart === daypart,
      );
      expect(weekday).toBeDefined();
      expect(saturday).toBeDefined();
      if (!weekday || !saturday) return;

      // Counting fields carry the ×5; a factor-of-five slip shows up instantly.
      const ratio = weekday.arrivals / saturday.arrivals;
      expect(ratio, `${daypart}: weekday/saturday arrivals`).toBeGreaterThan(4.2);
      expect(ratio, `${daypart}: weekday/saturday arrivals`).toBeLessThan(5.8);

      // Rate-like fields describe one day, so they are directly comparable.
      expect(weekday.hoursOpen).toBeCloseTo(saturday.hoursOpen, 9);
      expect(weekday.queueSeries).toHaveLength(saturday.queueSeries.length);
      expect(weekday.staffHours.barista).toBeCloseTo(saturday.staffHours.barista * 5, 6);
      expect(weekday.utilisation.barista).toBeCloseTo(saturday.utilisation.barista, 1);
    }
  });

  it("makes the week exactly seven days of labour, not three", () => {
    const metrics = run(flatParams, flatCafe());
    const perRoleHours: Record<StaffRole, number> = { barista: 2, frontOfHouse: 2, kitchen: 1 };
    // 7 to 15 covers 4 h of morning, 3 h of lunch and 1 h of afternoon = 8 h/day.
    const openHoursPerDay = 8;
    const daysInWeek = DAY_TYPES.reduce((total, day) => total + DAYS_PER_WEEK[day], 0);
    expect(daysInWeek).toBe(7);
    for (const role of STAFF_ROLES) {
      expect(metrics.labour.byRole[role].hours, `${role} weekly hours`).toBeCloseTo(
        perRoleHours[role] * openHoursPerDay * daysInWeek,
        6,
      );
    }
  });
});

/* ------------------------------------------------------------------ *
 * Monotonicity — the levers must move the metrics the way the owner expects
 * ------------------------------------------------------------------ */

describe("adversarial: lever monotonicity", () => {
  function withRoster(counts: Record<StaffRole, number>): ScenarioParameters {
    return { ...baseParams(), roster: uniformRoster(counts) };
  }

  it("faces the same customers at the same seed no matter how the café is staffed", () => {
    // DECISIONS.md: each cell's arrivals come from its own stream, keyed by
    // position in the week, so a roster change cannot re-roll the crowd. If this
    // breaks, every comparison in the product silently stops meaning anything.
    const arrivals = [0, 1, 3, 6].map(
      (n) => run(withRoster({ barista: n, frontOfHouse: n, kitchen: Math.min(n, 4) }), SAMPLE_CAFE, 31)
        .customers.arrivals,
    );
    for (const total of arrivals) expect(total).toBe(arrivals[0]);
    expect(arrivals[0]).toBeGreaterThan(0);
  });

  it("weakly shortens waits and loses fewer customers as staff are added", () => {
    const results = [1, 2, 3, 4, 5, 6].map((n) =>
      run(withRoster({ barista: n, frontOfHouse: n, kitchen: Math.min(n, 4) }), SAMPLE_CAFE, 31),
    );
    for (let i = 1; i < results.length; i += 1) {
      const previous = results[i - 1];
      const current = results[i];
      expect(current.wait.avgMinutes, `wait at ${i + 1} staff`).toBeLessThanOrEqual(
        previous.wait.avgMinutes + EPSILON,
      );
      expect(current.customers.lost, `lost at ${i + 1} staff`).toBeLessThanOrEqual(
        previous.customers.lost + EPSILON,
      );
      expect(current.labour.total, `labour at ${i + 1} staff`).toBeGreaterThan(previous.labour.total);
    }
  });

  it("weakly reduces arrivals as the whole menu gets dearer", () => {
    const arrivals = [0.5, 0.75, 1, 1.5, 2, 2.5].map((factor) => {
      const params = baseParams();
      for (const group of PRODUCT_GROUPS) {
        params.prices[group] = SAMPLE_BASELINE_PARAMETERS.prices[group] * factor;
      }
      return run(params, SAMPLE_CAFE, 31).customers.arrivals;
    });
    for (let i = 1; i < arrivals.length; i += 1) {
      expect(arrivals[i], `arrivals at price step ${i}`).toBeLessThanOrEqual(arrivals[i - 1]);
    }
    expect(arrivals[arrivals.length - 1]).toBeLessThan(arrivals[0]);
  });

  it("weakly increases waste across the whole prep range", () => {
    const waste = [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2].map((level) => {
      const params = baseParams();
      params.prep = { coffee: level, otherDrinks: level, food: level };
      return run(params, SAMPLE_CAFE, 31).waste.cost;
    });
    for (let i = 1; i < waste.length; i += 1) {
      expect(waste[i], `waste at prep step ${i}`).toBeGreaterThanOrEqual(waste[i - 1] - EPSILON);
    }
    expect(waste[waste.length - 1]).toBeGreaterThan(waste[0]);
  });
});

/* ------------------------------------------------------------------ *
 * The explanation layer, fed degenerate metrics
 * ------------------------------------------------------------------ */

describe("adversarial: explanations", () => {
  const BAD_TOKENS = ["NaN", "Infinity", "undefined", "null", "$NaN", "[object"];

  function expectReadable(sentences: readonly string[], label: string): void {
    expect(sentences.length, `${label}: produced sentences`).toBeGreaterThan(0);
    for (const sentence of sentences) {
      expect(sentence.length, `${label}: non-empty`).toBeGreaterThan(0);
      for (const token of BAD_TOKENS) {
        expect(sentence, `${label}: contains "${token}"`).not.toContain(token);
      }
    }
  }

  const closed: ScenarioParameters = { ...baseParams(), hours: allDaysHours(false, 7, 15) };
  const noStaff: ScenarioParameters = {
    ...baseParams(),
    roster: uniformRoster({ barista: 0, frontOfHouse: 0, kitchen: 0 }),
  };

  it("describes a week in which the café never opened", () => {
    const summary = summariseRun(run(closed));
    expectReadable(describeSummary(summary), "closed week");
  });

  it("compares a normal week against a zero week without printing an infinite change", () => {
    const baseline = summariseRun(run(baseParams()));
    const shut = summariseRun(run(closed));

    const collapse = describeDeltas(baseline, shut);
    const revival = describeDeltas(shut, baseline);
    expect(collapse).toHaveLength(METRIC_KEYS.length);

    for (const delta of [...collapse, ...revival]) {
      expect(Number.isFinite(delta.delta), `${delta.metric}: finite delta`).toBe(true);
      if (delta.deltaPercent !== null) {
        expect(Number.isFinite(delta.deltaPercent), `${delta.metric}: finite %`).toBe(true);
      }
      expectReadable([delta.sentence, deltaDisplay(delta)], `${delta.metric}`);
    }

    // Dividing by a zero reference must yield null, never Infinity.
    const revenueFromZero = revival.find((delta) => delta.metric === "revenueExGst");
    expect(revenueFromZero?.deltaPercent).toBeNull();

    expectReadable(tradeoffSentences(collapse), "collapse trade-offs");
    expectReadable(tradeoffSentences(revival), "revival trade-offs");
  });

  it("reports no measurable change when a scenario is compared with itself", () => {
    const summary = summariseRun(run(baseParams()));
    const deltas = describeDeltas(summary, summary);
    expect(deltas.every((delta) => delta.direction === "same")).toBe(true);
    expect(tradeoffSentences(deltas)).toEqual([
      "Nothing measurable changes between these two scenarios.",
    ]);
  });

  it("survives comparing two zero weeks", () => {
    const shut = summariseRun(run(closed));
    const dead = summariseRun(run(noStaff));
    const deltas = describeDeltas(shut, dead);
    for (const delta of deltas) expectReadable([delta.sentence], delta.metric);
    expectReadable(tradeoffSentences(deltas), "zero vs zero");
  });
});

/* ------------------------------------------------------------------ *
 * A shotgun over the whole reachable parameter space
 * ------------------------------------------------------------------ */

describe("adversarial: randomised parameter sweep", () => {
  it("never emits an invalid number across 120 random legal scenarios", () => {
    // A tiny deterministic generator so a failure is reproducible from the index.
    let state = 123456789;
    const nextUnit = (): number => {
      state = (state * 1103515245 + 12345) % 2147483648;
      return state / 2147483648;
    };
    const pick = (min: number, max: number): number => min + (max - min) * nextUnit();
    const pickInt = (min: number, max: number): number => Math.round(pick(min, max));

    for (let index = 0; index < 120; index += 1) {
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
        const priceBounds = PARAMETER_BOUNDS.prices[group as ProductGroup];
        prices[group] = pick(priceBounds.min, priceBounds.max);
        const prepBounds = PARAMETER_BOUNDS.prep[group as ProductGroup];
        prep[group] = pick(prepBounds.min, prepBounds.max);
      }

      const hours = {} as ScenarioParameters["hours"];
      for (const day of DAY_TYPES) {
        const openAt = pick(5, 16);
        hours[day] = {
          open: nextUnit() > 0.15,
          openAt,
          closeAt: openAt + pick(-2, 10),
        };
      }

      const params: ScenarioParameters = { prices, hours, roster, prep };
      assertRunInvariants(simulateWeek(params, SAMPLE_CAFE, ASSUMPTIONS, index), `sweep #${index}`);
    }
  });
});

/* ------------------------------------------------------------------ *
 * Internal accounting — the seams where a total can silently stop
 * matching the parts it is made of
 * ------------------------------------------------------------------ */

/**
 * Every headline number the interface prints is a roll-up of cells, groups or
 * roles. `assertRunInvariants` proves each part is sane; this proves the
 * roll-ups actually add up, which is the failure an owner would never spot.
 */
function assertAccountingInvariants(
  metrics: RunMetrics,
  params: ScenarioParameters,
  cafe: CafeProfile,
  label: string,
): void {
  const attach = attachRatesAtPrices(params.prices, cafe.demand);

  // --- waits ----------------------------------------------------------------
  let waitWeighted = 0;
  let servedTotal = 0;
  let worstMaxWait = 0;
  for (const cell of metrics.cells) {
    waitWeighted += cell.avgWaitMinutes * cell.served;
    servedTotal += cell.served;
    worstMaxWait = Math.max(worstMaxWait, cell.maxWaitMinutes);
  }
  expect(
    metrics.wait.avgMinutes,
    `${label}: weekly average wait = served-weighted average of the cells`,
  ).toBeCloseTo(servedTotal > 0 ? waitWeighted / servedTotal : 0, 6);
  expect(metrics.wait.p90Minutes, `${label}: p90 wait <= worst cell max wait`).toBeLessThanOrEqual(
    worstMaxWait + EPSILON,
  );
  expect(metrics.wait.avgMinutes, `${label}: average wait <= worst max wait`).toBeLessThanOrEqual(
    worstMaxWait + EPSILON,
  );

  // --- items ----------------------------------------------------------------
  for (const cell of metrics.cells) {
    const where = `${label}: ${cell.dayType}/${cell.daypart}`;
    for (const group of PRODUCT_GROUPS) {
      // Demand is booked for every served customer in every group, whether or
      // not the café could fill it. If this drifts, cutting the last barista
      // starts to look free (see DECISIONS.md, unmet demand).
      expect(cell.itemsDemanded[group], `${where}: ${group} demanded = served x attach`).toBeCloseTo(
        cell.served * attach[group],
        6,
      );
    }
    for (const sample of cell.queueSeries) {
      expect(sample, `${where}: queue sample <= peak queue`).toBeLessThanOrEqual(
        cell.maxQueue + EPSILON,
      );
    }
  }

  // --- money ----------------------------------------------------------------
  const revenueByGroup = PRODUCT_GROUPS.reduce(
    (total, group) => total + metrics.revenue.byGroup[group],
    0,
  );
  expect(revenueByGroup, `${label}: revenue by group sums to revenue ex GST`).toBeCloseTo(
    metrics.revenue.exGst,
    6,
  );
  const costByGroup = PRODUCT_GROUPS.reduce(
    (total, group) => total + metrics.costOfSales.byGroup[group],
    0,
  );
  expect(costByGroup, `${label}: cost of sales by group sums to the total`).toBeCloseTo(
    metrics.costOfSales.total,
    6,
  );

  // --- labour ---------------------------------------------------------------
  let roleCost = 0;
  let roleHours = 0;
  for (const role of STAFF_ROLES) {
    roleCost += metrics.labour.byRole[role].cost;
    roleHours += metrics.labour.byRole[role].hours;
  }
  expect(roleCost, `${label}: labour by role sums to the labour total`).toBeCloseTo(
    metrics.labour.total,
    6,
  );
  expect(roleHours, `${label}: labour hours by role sum to the total`).toBeCloseTo(
    metrics.labour.hours,
    6,
  );
  expect(
    metrics.labour.penaltyLoading + metrics.labour.superannuation + metrics.labour.onCosts,
    `${label}: on-top components cannot exceed the labour bill`,
  ).toBeLessThanOrEqual(metrics.labour.total + EPSILON);

  // --- utilisation ----------------------------------------------------------
  for (const role of STAFF_ROLES) {
    let busy = 0;
    let staffed = 0;
    for (const cell of metrics.cells) {
      staffed += cell.staffHours[role];
      busy += cell.staffHours[role] * cell.utilisation[role];
    }
    expect(
      metrics.utilisation[role],
      `${label}: ${role} weekly utilisation is the hours-weighted cell mean`,
    ).toBeCloseTo(staffed > 0 ? busy / staffed : 0, 9);
  }

  // --- the flat headline set ------------------------------------------------
  const summary = summariseRun(metrics);
  expect(summary.grossProfit, `${label}: gross profit`).toBeCloseTo(
    metrics.revenue.exGst - metrics.costOfSales.total,
    6,
  );
  expect(summary.itemsSold, `${label}: items sold = sum of the cells`).toBeCloseTo(
    PRODUCT_GROUPS.reduce(
      (total, group) => total + sumCells(metrics.cells, (cell) => cell.itemsSold[group]),
      0,
    ),
    6,
  );
  expect(summary.itemsUnmet, `${label}: unmet items >= 0`).toBeGreaterThanOrEqual(0);
  if (metrics.labour.hours > 0) {
    expect(summary.revenuePerLabourHour, `${label}: revenue per labour hour`).toBeCloseTo(
      metrics.revenue.exGst / metrics.labour.hours,
      6,
    );
  } else {
    expect(summary.revenuePerLabourHour, `${label}: no hours, no rate`).toBe(0);
  }
}

describe("adversarial: internal accounting", () => {
  const cases: Array<[string, ScenarioParameters]> = [
    ["baseline", baseParams()],
    [
      "no staff anywhere",
      { ...baseParams(), roster: uniformRoster({ barista: 0, frontOfHouse: 0, kitchen: 0 }) },
    ],
    [
      "no barista anywhere",
      { ...baseParams(), roster: uniformRoster({ barista: 0, frontOfHouse: 2, kitchen: 1 }) },
    ],
    [
      "no kitchen anywhere",
      { ...baseParams(), roster: uniformRoster({ barista: 2, frontOfHouse: 2, kitchen: 0 }) },
    ],
    [
      "the largest roster the bounds allow",
      {
        ...baseParams(),
        roster: uniformRoster({
          barista: PARAMETER_BOUNDS.headcount.barista.max,
          frontOfHouse: PARAMETER_BOUNDS.headcount.frontOfHouse.max,
          kitchen: PARAMETER_BOUNDS.headcount.kitchen.max,
        }),
      },
    ],
    ["a fifteen-minute trading day", { ...baseParams(), hours: allDaysHours(true, 6.5, 6.75) }],
    ["the widest trading day", { ...baseParams(), hours: allDaysHours(true, 5, 23) }],
    ["closed all week", { ...baseParams(), hours: allDaysHours(false, 7, 15) }],
    [
      "the leanest possible preparation",
      { ...baseParams(), prep: { coffee: 0.5, otherDrinks: 0.5, food: 0.5 } },
    ],
  ];

  it.each(cases)("adds up for %s", (label, params) => {
    for (const seed of [1, 2, 3]) {
      assertAccountingInvariants(
        simulateWeek(params, SAMPLE_CAFE, ASSUMPTIONS, seed),
        params,
        SAMPLE_CAFE,
        `${label} (seed ${seed})`,
      );
    }
  });

  it("keeps the averaged result consistent with the averaged cells", () => {
    const params = baseParams();
    const result = runSimulation(params, SAMPLE_CAFE, { runs: 12, seed: 9, computedAt: "fixed" });
    assertResultInvariants(result, "12-run mean");

    // The visualisation reads `meanCells` while the headline panel reads
    // `summary`; they are computed by different code paths and must agree.
    expect(sumCells(result.meanCells, (cell) => cell.arrivals)).toBeCloseTo(
      result.summary.customersArrived,
      6,
    );
    expect(sumCells(result.meanCells, (cell) => cell.served)).toBeCloseTo(
      result.summary.customersServed,
      6,
    );
    expect(sumCells(result.meanCells, (cell) => cell.lost)).toBeCloseTo(
      result.summary.customersLost,
      6,
    );
    expect(sumCells(result.meanCells, (cell) => cell.revenueIncGst)).toBeCloseTo(
      result.summary.revenueIncGst,
      6,
    );
    for (const role of STAFF_ROLES) {
      expect(sumCells(result.meanCells, (cell) => cell.staffHours[role])).toBeCloseTo(
        result.summary[
          role === "barista"
            ? "staffHoursBarista"
            : role === "frontOfHouse"
              ? "staffHoursFrontOfHouse"
              : "staffHoursKitchen"
        ],
        6,
      );
    }

    // A mean can never escape the sample it was taken from.
    for (const key of METRIC_KEYS) {
      const values = result.perRun.map((perRun) => perRun[key]);
      expect(result.summary[key], `mean of ${key} within its sample`).toBeGreaterThanOrEqual(
        Math.min(...values) - EPSILON,
      );
      expect(result.summary[key], `mean of ${key} within its sample`).toBeLessThanOrEqual(
        Math.max(...values) + EPSILON,
      );
    }
  });
});

/* ------------------------------------------------------------------ *
 * Hostile café profiles the bounds registry cannot police
 * ------------------------------------------------------------------ */

describe("adversarial: distorted café profiles", () => {
  const distortions: Array<[string, (cafe: CafeProfile) => void]> = [
    ["forty items per customer", (cafe) => {
      for (const group of PRODUCT_GROUPS) cafe.demand.attachRates[group] = 40;
    }],
    ["a negative attach rate", (cafe) => {
      for (const group of PRODUCT_GROUPS) cafe.demand.attachRates[group] = -2;
    }],
    ["wildly volatile demand", (cafe) => {
      cafe.demand.demandNoiseCv = 5;
    }],
    ["a ramp longer than the day", (cafe) => {
      cafe.demand.hoursRampMinutes = 100_000;
    }],
    ["customers who balk backwards", (cafe) => {
      cafe.demand.waitToleranceMinutes = -50;
      cafe.demand.balkSteepness = -3;
    }],
    ["free stock", (cafe) => {
      for (const group of PRODUCT_GROUPS) cafe.costs.unitCost[group] = 0;
    }],
    ["a hundred thousand customers an hour", (cafe) => {
      for (const day of DAY_TYPES) {
        for (const daypart of DAYPARTS) cafe.demand.baseCustomersPerHour[day][daypart] = 100_000;
      }
    }],
    ["an absurdly elastic crowd", (cafe) => {
      cafe.demand.arrivalPriceElasticity = -50;
    }],
    ["a crowd that likes high prices", (cafe) => {
      cafe.demand.arrivalPriceElasticity = 3;
    }],
    ["no waste at all", (cafe) => {
      for (const group of PRODUCT_GROUPS) cafe.costs.wasteFactor[group] = 0;
    }],
    ["every card, every fee", (cafe) => {
      cafe.costs.cardShareOfSales = 1;
      cafe.costs.cardFeePercent = 100;
    }],
  ];

  it.each(distortions)("survives %s", (label, distort) => {
    const cafe = clone(SAMPLE_CAFE);
    distort(cafe);
    const params = baseParams();

    const metrics = simulateWeek(params, cafe, ASSUMPTIONS, 13);
    assertRunInvariants(metrics, label);
    assertAccountingInvariants(metrics, params, cafe, label);

    const result = runSimulation(params, cafe, { runs: 3, seed: 13 });
    assertResultInvariants(result, label);
  });
});

/* ------------------------------------------------------------------ *
 * Seeds at the edge of what a double can hold
 * ------------------------------------------------------------------ */

describe("adversarial: seed arithmetic", () => {
  it("still reports a usable band at seeds where seed + 1 stops being distinct", () => {
    // `runSimulation` walks seed, seed + 1, ... Past 2^53 that addition is a
    // no-op, so the runs stop being independent. That must degrade into a
    // narrow band, never into a NaN or a crash.
    const result = runSimulation(baseParams(), SAMPLE_CAFE, {
      runs: 5,
      seed: Number.MAX_SAFE_INTEGER,
    });
    assertResultInvariants(result, "seed at MAX_SAFE_INTEGER");
    expect(result.seed).toBe(Number.MAX_SAFE_INTEGER);
  });

  it("gives genuinely different weeks to consecutive ordinary seeds", () => {
    const arrivals = new Set(
      [100, 101, 102, 103, 104].map(
        (seed) => simulateWeek(baseParams(), SAMPLE_CAFE, ASSUMPTIONS, seed).customers.arrivals,
      ),
    );
    expect(arrivals.size, "five consecutive seeds, five different weeks").toBe(5);
  });

  it("treats a fractional seed as its truncation", () => {
    const truncated = simulateWeek(baseParams(), SAMPLE_CAFE, ASSUMPTIONS, 7);
    for (const seed of [7.9, 7.0001, 7.5]) {
      expect(simulateWeek(baseParams(), SAMPLE_CAFE, ASSUMPTIONS, seed)).toEqual(truncated);
    }
  });
});

/* ------------------------------------------------------------------ *
 * The 0 -> 1 staffing boundary, one role at a time
 * ------------------------------------------------------------------ */

describe("adversarial: adding the first person in a role", () => {
  /** Baseline roster with one role forced to a fixed headcount everywhere. */
  function withRole(role: StaffRole, headcount: number): ScenarioParameters {
    const params = baseParams();
    for (const day of DAY_TYPES) {
      for (const daypart of DAYPARTS) params.roster[day][daypart][role] = headcount;
    }
    return params;
  }

  function meanOf(params: ScenarioParameters): SimulationResult["summary"] {
    return runSimulation(params, SAMPLE_CAFE, { runs: 20, seed: 42 }).summary;
  }

  // ARCHITECTURE.md §5: "staff ↑ ⇒ wait ↓ (weakly)". The uniform-roster sweep
  // above starts at one of each; this crosses the boundary the fallbacks live
  // on, one role at a time, because that is where a fallback can make the café
  // *faster* by taking a product off the menu.
  it.each(STAFF_ROLES)("never makes the café quicker by removing the last %s", (role) => {
    const without = meanOf(withRole(role, 0));
    const withOne = meanOf(withRole(role, 1));

    expect(withOne.avgWaitMinutes, `${role}: 0 -> 1 must not lengthen the wait`).toBeLessThanOrEqual(
      without.avgWaitMinutes + EPSILON,
    );
    expect(
      withOne.customersLostPercent,
      `${role}: 0 -> 1 must not lose more customers`,
    ).toBeLessThanOrEqual(without.customersLostPercent + EPSILON);
    expect(
      withOne.customersServed,
      `${role}: 0 -> 1 must not serve fewer customers`,
    ).toBeGreaterThanOrEqual(without.customersServed - EPSILON);
  });
});

/* ------------------------------------------------------------------ *
 * Hours the bounds registry permits but the daypart grid cannot hold
 * ------------------------------------------------------------------ */

describe("adversarial: trading hours outside the modelled day", () => {
  /** Every day traded on the same window. */
  function everyDay(openAt: number, closeAt: number): ScenarioParameters {
    return { ...baseParams(), hours: allDaysHours(true, openAt, closeAt) };
  }

  // DAYPART_WINDOWS spans 06:00-17:00, but PARAMETER_BOUNDS allows openAt up to
  // 22:00 and closeAt up to 23:00. Everything in the gap is silently discarded:
  // no arrivals, and — the part that actually costs money — no labour either,
  // even though the roster says three people are on.
  it("does not silently discard a legal evening trading window", () => {
    const evening = everyDay(18, 22);
    const result = runSimulation(evening, SAMPLE_CAFE, { runs: 3, seed: 1 });
    assertResultInvariants(result, "evening trade");

    const blank =
      result.summary.customersArrived === 0 &&
      result.summary.revenueExGst === 0 &&
      result.summary.staffHours === 0;
    const flagged = result.violations.length > 0 || result.warnings.length > 0;

    // Either the engine models the window, or it tells the owner it cannot.
    // Reporting a $0 week for a roster of three, with no violation and no
    // warning, is the one outcome the interface cannot explain.
    expect(
      !blank || flagged,
      "18:00-22:00 is inside PARAMETER_BOUNDS and passes validateParameters, yet the " +
        "week comes back completely empty with no violation and no warning",
    ).toBe(true);
  });

  it("charges for the staff it rosters outside the daypart grid", () => {
    const evening = everyDay(18, 22);
    const metrics = run(evening);
    assertRunInvariants(metrics, "evening trade");

    // Somebody is rostered on every daypart of every day in the sample baseline.
    // Hours nobody works are free; hours the model refuses to simulate are not.
    const rosteredHeads = DAY_TYPES.reduce(
      (total, day) =>
        total +
        DAYPARTS.reduce(
          (sum, daypart) =>
            sum +
            STAFF_ROLES.reduce((people, role) => people + evening.roster[day][daypart][role], 0),
          0,
        ),
      0,
    );
    expect(rosteredHeads, "the scenario really does roster people").toBeGreaterThan(0);
    expect(
      metrics.labour.total,
      "a rostered evening shift costs nothing because the daypart grid stops at 17:00",
    ).toBeGreaterThan(0);
  });

  it("keeps the trading day the owner asked for accounted for somewhere", () => {
    // 05:00 is a legal opening time; the morning daypart starts at 06:00. The
    // baker's hour vanishes from both the revenue and the wage bill.
    const early = run(everyDay(5, 15));
    const later = run(everyDay(6, 15));
    assertRunInvariants(early, "05:00 open");
    expect(
      early.labour.hours,
      "opening an hour earlier adds no wage cost at all",
    ).toBeGreaterThan(later.labour.hours + EPSILON);
  });
});

/* ------------------------------------------------------------------ *
 * The averaged cells — a different code path from the per-run cells
 * ------------------------------------------------------------------ */

describe("adversarial: averaged cells", () => {
  /** A café so quiet that most runs of most cells serve nobody at all. */
  function sparseCafe(scale: number): CafeProfile {
    const cafe = clone(SAMPLE_CAFE);
    for (const day of DAY_TYPES) {
      for (const daypart of DAYPARTS) {
        cafe.demand.baseCustomersPerHour[day][daypart] *= scale;
      }
    }
    return cafe;
  }

  // `meanCells` averages `avgWaitMinutes` weighted by customers served, but
  // averages `maxWaitMinutes` flat across every run — including the runs that
  // served nobody and contributed a peak of zero. On a sparse cell the two
  // averages are taken over different denominators and the "typical" wait
  // overtakes the "peak" wait.
  it("never reports a mean cell whose average wait beats its peak wait", () => {
    const result = runSimulation(baseParams(), sparseCafe(0.002), { runs: 30, seed: 1 });
    const broken = result.meanCells
      .filter((cell) => cell.avgWaitMinutes > cell.maxWaitMinutes + EPSILON)
      .map(
        (cell) =>
          `${cell.dayType}/${cell.daypart}: avg ${cell.avgWaitMinutes.toFixed(2)} > peak ${cell.maxWaitMinutes.toFixed(2)}`,
      );
    expect(broken, "mean cells with an impossible wait profile").toEqual([]);
  });

  it("holds the same invariant across a range of demand levels", () => {
    for (const scale of [0.002, 0.02, 0.2, 1]) {
      const result = runSimulation(baseParams(), sparseCafe(scale), { runs: 12, seed: 5 });
      assertResultInvariants(result, `demand x${scale}`);
    }
  });

  it("gives run zero the same week no matter how many runs were asked for", () => {
    const one = runSimulation(baseParams(), SAMPLE_CAFE, { runs: 1, seed: 77 });
    const many = runSimulation(baseParams(), SAMPLE_CAFE, { runs: 9, seed: 77 });
    expect(many.perRun[0]).toEqual(one.perRun[0]);
  });
});

/* ------------------------------------------------------------------ *
 * Non-finite parameters reaching simulateWeek directly
 * ------------------------------------------------------------------ */

describe("adversarial: non-finite parameters", () => {
  // `simulateWeek` is exported from engine/index.ts and is the function
  // ARCHITECTURE.md §5 states the invariants for, so it has to survive rubbish
  // on its own rather than relying on `runSimulation` to clamp first. Both
  // failures below are invisible through `runSimulation`, which is exactly why
  // they are worth pinning here.
  const hourFields = ["openAt", "closeAt"] as const;

  it.each(hourFields)("does not crash on a non-finite hours.%s", (field) => {
    for (const bad of [Number.NaN, Number.POSITIVE_INFINITY]) {
      const params = baseParams();
      params.hours.weekday[field] = bad;
      expect(
        () => simulateWeek(params, SAMPLE_CAFE, ASSUMPTIONS, 1),
        `hours.weekday.${field} = ${String(bad)}`,
      ).not.toThrow();
    }
  });

  it("does not leak a non-finite price into the profit and loss", () => {
    for (const group of PRODUCT_GROUPS) {
      const params = baseParams();
      params.prices[group] = Number.NaN;
      const metrics = simulateWeek(params, SAMPLE_CAFE, ASSUMPTIONS, 1);
      expectAllFinite(metrics, `NaN ${group} price`);
    }
  });

  it("keeps revenue.incGst and the cells telling the same story", () => {
    // splitGst sanitises a non-finite total to zero, but the per-cell revenue and
    // the overhead calculation both read the raw figure, so the headline and the
    // visualisation can disagree about whether the café took any money.
    const params = baseParams();
    params.prices.coffee = Number.NaN;
    const metrics = simulateWeek(params, SAMPLE_CAFE, ASSUMPTIONS, 1);
    expect(sumCells(metrics.cells, (cell) => cell.revenueIncGst)).toBeCloseTo(
      metrics.revenue.incGst,
      6,
    );
  });
});
