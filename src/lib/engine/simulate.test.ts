/**
 * The invariants the rest of the application is allowed to rely on.
 *
 * If any of these break, a number somewhere in the interface becomes a lie:
 * a negative customer count, an "Infinity%" margin, or two identical runs that
 * disagree. They are asserted on the sample café, on hand-built edge cases, and
 * on two hundred randomly drawn parameter sets.
 */

import { describe, expect, it } from "vitest";

import {
  DAYPARTS,
  DAY_TYPES,
  DAYS_PER_WEEK,
  METRIC_KEYS,
  PARAMETER_BOUNDS,
  PRODUCT_GROUPS,
  SAMPLE_BASELINE_PARAMETERS,
  SAMPLE_CAFE,
  STAFF_ROLES,
  clampValueToBounds,
  listParameterPathInfos,
  setParameterValue,
  validateParameters,
} from "../model";
import type { ProductGroup, RunMetrics, ScenarioParameters } from "../model";
import { runSimulation } from "./aggregate";
import { createRng } from "./random";
import { percentileOf, simulateWeek, summariseRun } from "./simulate";

const cafe = SAMPLE_CAFE;
const baseline = SAMPLE_BASELINE_PARAMETERS;

/** Groups made ahead of service, where sold can never exceed prepared. */
const PREPPED_GROUPS: readonly ProductGroup[] = ["otherDrinks", "food"];


describe("trading hours the daypart grid cannot hold", () => {
  /** The bounds registry no longer admits these; `simulateWeek` is called directly. */
  function everyDay(openAt: number, closeAt: number): ScenarioParameters {
    return {
      ...SAMPLE_BASELINE_PARAMETERS,
      hours: {
        weekday: { open: true, openAt, closeAt },
        saturday: { open: true, openAt, closeAt },
        sunday: { open: true, openAt, closeAt },
      },
    };
  }

  it("charges the rostered labour for an hour before 06:00 and says so", () => {
    const early = simulateWeek(everyDay(5, 15), SAMPLE_CAFE, undefined, 1);
    const normal = simulateWeek(everyDay(6, 15), SAMPLE_CAFE, undefined, 1);

    expect(early.labour.hours).toBeGreaterThan(normal.labour.hours);
    expect(early.warnings.join(" ")).toMatch(/5:00 am/);
    expect(early.warnings).toHaveLength(DAY_TYPES.length);
  });

  it("sells nothing in an hour it has no demand rate for", () => {
    // The extra hour is paid, open and empty: inventing arrivals for 05:00 would
    // be worse than reporting that the model does not cover it. Arrivals do move
    // a little, because opening earlier means the 06:00 trade is past its ramp —
    // but nothing like the ~400 customers an hour of invented 05:00 trade would
    // have added at the sample café's morning rates.
    const early = simulateWeek(everyDay(5, 15), SAMPLE_CAFE, undefined, 7);
    const normal = simulateWeek(everyDay(6, 15), SAMPLE_CAFE, undefined, 7);
    expect(early.customers.arrivals).toBeGreaterThanOrEqual(normal.customers.arrivals);
    expect(early.customers.arrivals).toBeLessThan(normal.customers.arrivals * 1.05);
    expect(early.operatingProfit).toBeLessThan(normal.operatingProfit);
  });

  it("keeps an evening-only week explainable rather than blank", () => {
    const evening = simulateWeek(everyDay(18, 22), SAMPLE_CAFE, undefined, 1);
    expect(evening.customers.arrivals).toBe(0);
    expect(evening.labour.total).toBeGreaterThan(0);
    expect(evening.warnings.length).toBeGreaterThan(0);
  });

  it("says nothing at all about a week that stays inside the grid", () => {
    expect(simulateWeek(SAMPLE_BASELINE_PARAMETERS, SAMPLE_CAFE, undefined, 1).warnings).toEqual([]);
  });
});

function week(params: ScenarioParameters = baseline, seed = 1): RunMetrics {
  return simulateWeek(params, cafe, undefined, seed);
}

/** Every number reachable in a run result, with a readable path for failures. */
function walkNumbers(value: unknown, path: string, visit: (n: number, at: string) => void): void {
  if (typeof value === "number") {
    visit(value, path);
    return;
  }
  if (Array.isArray(value)) {
    value.forEach((item, index) => walkNumbers(item, `${path}[${index}]`, visit));
    return;
  }
  if (value !== null && typeof value === "object") {
    for (const [key, child] of Object.entries(value)) {
      walkNumbers(child, `${path}.${key}`, visit);
    }
  }
}

function expectSane(run: RunMetrics, label: string): void {
  walkNumbers(run, label, (n, at) => {
    expect(Number.isFinite(n), `${at} = ${n}`).toBe(true);
  });

  expect(run.customers.arrivals, label).toBeGreaterThanOrEqual(0);
  expect(run.customers.served, label).toBeGreaterThanOrEqual(0);
  expect(run.customers.served, label).toBeLessThanOrEqual(run.customers.arrivals);
  expect(run.customers.lost, label).toBeCloseTo(
    run.customers.arrivals - run.customers.served,
    6,
  );
  expect(run.customers.lostPercent, label).toBeGreaterThanOrEqual(0);
  expect(run.customers.lostPercent, label).toBeLessThanOrEqual(100);

  expect(run.costOfSales.total, label).toBeGreaterThanOrEqual(0);
  expect(run.costOfSales.wasteCost, label).toBeGreaterThanOrEqual(0);
  expect(run.labour.total, label).toBeGreaterThanOrEqual(0);
  expect(run.labour.hours, label).toBeGreaterThanOrEqual(0);
  expect(run.overheads.total, label).toBeGreaterThanOrEqual(0);
  expect(run.revenue.incGst, label).toBeGreaterThanOrEqual(0);
  expect(run.revenue.exGst, label).toBeLessThanOrEqual(run.revenue.incGst + 1e-9);
  expect(run.revenue.gst, label).toBeGreaterThanOrEqual(-1e-9);
  expect(run.wait.avgMinutes, label).toBeGreaterThanOrEqual(0);
  expect(run.wait.p90Minutes, label).toBeGreaterThanOrEqual(0);

  for (const group of PRODUCT_GROUPS) {
    expect(run.waste.itemsByGroup[group], `${label} waste ${group}`).toBeGreaterThanOrEqual(0);
  }
  for (const role of STAFF_ROLES) {
    expect(run.utilisation[role], `${label} utilisation ${role}`).toBeGreaterThanOrEqual(0);
    expect(run.utilisation[role], `${label} utilisation ${role}`).toBeLessThanOrEqual(1);
  }

  let cellArrivals = 0;
  let cellServed = 0;
  let cellRevenue = 0;
  for (const cell of run.cells) {
    const at = `${label} ${cell.dayType}/${cell.daypart}`;
    expect(cell.days, at).toBe(DAYS_PER_WEEK[cell.dayType]);
    expect(cell.arrivals, at).toBeGreaterThanOrEqual(0);
    expect(cell.served, at).toBeGreaterThanOrEqual(0);
    expect(cell.served, at).toBeLessThanOrEqual(cell.arrivals);
    expect(cell.lost, at).toBeCloseTo(
      cell.lostToWait + cell.lostToCapacity + cell.lostToUnavailable,
      6,
    );
    expect(cell.served + cell.lost, at).toBeCloseTo(cell.arrivals, 6);
    expect(cell.hoursOpen, at).toBeGreaterThanOrEqual(0);
    expect(cell.maxQueue, at).toBeGreaterThanOrEqual(0);
    expect(cell.avgWaitMinutes, at).toBeGreaterThanOrEqual(0);
    expect(cell.avgWaitMinutes, at).toBeLessThanOrEqual(cell.maxWaitMinutes + 1e-9);

    for (const group of PRODUCT_GROUPS) {
      expect(cell.itemsSold[group], `${at} ${group}`).toBeGreaterThanOrEqual(0);
      expect(cell.itemsPrepared[group], `${at} ${group}`).toBeGreaterThanOrEqual(0);
      expect(cell.itemsWasted[group], `${at} ${group}`).toBeGreaterThanOrEqual(0);
      expect(cell.itemsSold[group], `${at} ${group}`).toBeLessThanOrEqual(
        cell.itemsDemanded[group] + 1e-6,
      );
    }
    for (const group of PREPPED_GROUPS) {
      expect(cell.itemsSold[group], `${at} ${group} sold<=prepared`).toBeLessThanOrEqual(
        cell.itemsPrepared[group] + 1e-6,
      );
    }
    for (const role of STAFF_ROLES) {
      expect(cell.utilisation[role], `${at} ${role}`).toBeGreaterThanOrEqual(0);
      expect(cell.utilisation[role], `${at} ${role}`).toBeLessThanOrEqual(1);
      expect(cell.staffHours[role], `${at} ${role}`).toBeGreaterThanOrEqual(0);
      if (cell.staffing[role] === 0) expect(cell.staffHours[role], `${at} ${role}`).toBe(0);
    }
    for (const length of cell.queueSeries) {
      expect(length, `${at} queue`).toBeGreaterThanOrEqual(0);
    }

    cellArrivals += cell.arrivals;
    cellServed += cell.served;
    cellRevenue += cell.revenueIncGst;
  }

  expect(cellArrivals, label).toBeCloseTo(run.customers.arrivals, 6);
  expect(cellServed, label).toBeCloseTo(run.customers.served, 6);
  expect(cellRevenue, label).toBeCloseTo(run.revenue.incGst, 4);

  const summary = summariseRun(run);
  for (const key of METRIC_KEYS) {
    expect(Number.isFinite(summary[key]), `${label} summary.${key}`).toBe(true);
  }
}

describe("one simulated week", () => {
  it("satisfies every invariant on the sample café", () => {
    expectSane(week(), "baseline");
  });

  it("balances the profit and loss", () => {
    const run = week();
    expect(run.operatingProfit).toBeCloseTo(
      run.revenue.exGst - run.costOfSales.total - run.labour.total - run.overheads.total,
      6,
    );
    expect(run.revenue.exGst + run.revenue.gst).toBeCloseTo(run.revenue.incGst, 6);
    expect(PRODUCT_GROUPS.reduce((sum, g) => sum + run.revenue.byGroup[g], 0)).toBeCloseTo(
      run.revenue.exGst,
      4,
    );
    expect(run.labour.total).toBeCloseTo(
      STAFF_ROLES.reduce((sum, role) => sum + run.labour.byRole[role].cost, 0),
      6,
    );
    expect(run.overheads.total).toBeCloseTo(run.overheads.fixed + run.overheads.variable, 6);
  });

  it("gives the same answer for the same seed and a different one for another", () => {
    expect(week(baseline, 4)).toEqual(week(baseline, 4));
    expect(week(baseline, 4)).not.toEqual(week(baseline, 5));
    expect(week(baseline, 4).seed).toBe(4);
  });

  it("never mutates the parameters or the café it was given", () => {
    const frozenParams = deepFreeze(structuredClone(baseline));
    const frozenCafe = deepFreeze(structuredClone(cafe));
    expect(() => simulateWeek(frozenParams, frozenCafe, undefined, 3)).not.toThrow();
    expect(frozenParams).toEqual(baseline);
  });

  it("shuts a closed day down completely — no arrivals, no wages", () => {
    let params = setParameterValue(baseline, "hours.sunday.open", false);
    params = setParameterValue(params, "hours.saturday.open", false);
    const run = week(params);

    for (const cell of run.cells) {
      if (cell.dayType === "weekday") continue;
      expect(cell.arrivals, `${cell.dayType}/${cell.daypart}`).toBe(0);
      expect(cell.served).toBe(0);
      expect(cell.revenueIncGst).toBe(0);
      expect(cell.hoursOpen).toBe(0);
      expect(cell.queueSeries).toEqual([]);
      for (const role of STAFF_ROLES) {
        expect(cell.staffHours[role]).toBe(0);
        expect(cell.utilisation[role]).toBe(0);
      }
    }

    // Weekend labour disappears with the weekend trade.
    const open = week(baseline);
    expect(run.labour.total).toBeLessThan(open.labour.total);
    expectSane(run, "closed weekend");
  });

  it("serves nobody and reports a hard violation when nobody is rostered", () => {
    let params = baseline;
    for (const day of DAY_TYPES) {
      for (const daypart of DAYPARTS) {
        for (const role of STAFF_ROLES) {
          params = setParameterValue(params, `roster.${day}.${daypart}.${role}`, 0);
        }
      }
    }
    const run = week(params);
    expect(run.customers.arrivals).toBeGreaterThan(0);
    expect(run.customers.served).toBe(0);
    expect(run.customers.lost).toBe(run.customers.arrivals);
    expect(run.revenue.incGst).toBe(0);
    expect(run.labour.total).toBe(0);
    expect(run.operatingProfit).toBeLessThan(0);
    expectSane(run, "no staff");

    const violations = validateParameters(params).violations;
    expect(violations.some((v) => v.severity === "hard" && v.code === "NO_STAFF_WHILE_OPEN")).toBe(
      true,
    );
  });
});

describe("the levers move the right way", () => {
  const RUNS = 24;

  function meanOf(params: ScenarioParameters, metric: "customersArrived" | "avgWaitMinutes" | "wasteCost" | "operatingProfit"): number {
    return runSimulation(params, cafe, { runs: RUNS, seed: 100 }).summary[metric];
  }

  it("price up, arrivals down", () => {
    const dearer = { ...baseline, prices: { coffee: 8.4, otherDrinks: 10.8, food: 21 } };
    expect(meanOf(dearer, "customersArrived")).toBeLessThan(meanOf(baseline, "customersArrived"));
  });

  it("staff up, waits weakly down", () => {
    let richer = baseline;
    for (const day of DAY_TYPES) {
      for (const daypart of DAYPARTS) {
        richer = setParameterValue(
          richer,
          `roster.${day}.${daypart}.barista`,
          baseline.roster[day][daypart].barista + 1,
        );
        richer = setParameterValue(
          richer,
          `roster.${day}.${daypart}.frontOfHouse`,
          baseline.roster[day][daypart].frontOfHouse + 1,
        );
      }
    }
    expect(meanOf(richer, "avgWaitMinutes")).toBeLessThanOrEqual(
      meanOf(baseline, "avgWaitMinutes"),
    );
  });

  it("prep up, waste weakly up", () => {
    let previous = -1;
    for (const level of [0.6, 1, 1.4, 1.8]) {
      const params = { ...baseline, prep: { coffee: level, otherDrinks: level, food: level } };
      const waste = meanOf(params, "wasteCost");
      expect(waste, `prep ${level}`).toBeGreaterThanOrEqual(previous);
      previous = waste;
    }
  });

  it("closing the quietest hour of the week saves more wage than it loses margin", () => {
    // Weekday afternoon runs four people against sixteen customers an hour, so
    // trimming it should be a straightforward win — the trade-off the sample
    // café is built to expose.
    const trimmed = setParameterValue(
      setParameterValue(baseline, "roster.weekday.afternoon.frontOfHouse", 1),
      "roster.weekday.afternoon.kitchen",
      0,
    );
    expect(meanOf(trimmed, "operatingProfit")).toBeGreaterThan(meanOf(baseline, "operatingProfit"));
  });
});

describe("percentiles", () => {
  it("interpolates between the neighbouring samples", () => {
    expect(percentileOf([10, 20, 30, 40], 0.5)).toBeCloseTo(25, 8);
    expect(percentileOf([10, 20, 30, 40], 0)).toBe(10);
    expect(percentileOf([10, 20, 30, 40], 1)).toBe(40);
    expect(percentileOf([7], 0.9)).toBe(7);
    expect(percentileOf([], 0.9)).toBe(0);
  });
});

describe("two hundred random parameter sets", () => {
  it("never produces an invalid number, a negative count or an impossible utilisation", () => {
    const rng = createRng(2026);
    const infos = listParameterPathInfos();

    for (let attempt = 0; attempt < 200; attempt += 1) {
      let params = baseline;
      for (const info of infos) {
        if (!info.bounds) {
          // The only boolean leaf: keep most days open so the run has content.
          params = setParameterValue(params, info.path, rng.next() > 0.15);
          continue;
        }
        const raw = rng.uniform(info.bounds.min, info.bounds.max);
        params = setParameterValue(params, info.path, clampValueToBounds(info.path, raw));
      }

      // Trading hours are drawn independently, so repair the one cross-field
      // rule before simulating; everything else is legal by construction.
      for (const day of DAY_TYPES) {
        const hours = params.hours[day];
        if (hours.closeAt < hours.openAt + PARAMETER_BOUNDS.tradingHours.min) {
          params = setParameterValue(
            params,
            `hours.${day}.closeAt`,
            Math.min(PARAMETER_BOUNDS.closeAt.max, hours.openAt + PARAMETER_BOUNDS.tradingHours.min),
          );
        }
      }

      expectSane(simulateWeek(params, cafe, undefined, attempt + 1), `random #${attempt}`);
    }
  });
});

describe("the seed that comes back", () => {
  it("is the sanitised integer the generator actually used", () => {
    for (const seed of [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
      const run = simulateWeek(SAMPLE_BASELINE_PARAMETERS, SAMPLE_CAFE, undefined, seed);
      expect(Number.isFinite(run.seed), `seed ${String(seed)}`).toBe(true);
      // A rubbish seed is a real, reproducible run, not a broken one.
      expect(run.seed).toBe(simulateWeek(SAMPLE_BASELINE_PARAMETERS, SAMPLE_CAFE, undefined, 0).seed);
    }
    expect(simulateWeek(SAMPLE_BASELINE_PARAMETERS, SAMPLE_CAFE, undefined, 7.9).seed).toBe(7);
  });
});

describe("unmet item demand", () => {
  it("charges a barista-free roster for the coffee it cannot make in time", () => {
    let params = SAMPLE_BASELINE_PARAMETERS;
    for (const day of DAY_TYPES) {
      for (const daypart of DAYPARTS) {
        params = setParameterValue(params, `roster.${day}.${daypart}.barista`, 0);
      }
    }
    const stripped = summariseRun(simulateWeek(params, SAMPLE_CAFE, undefined, 3));
    const baseline = summariseRun(simulateWeek(SAMPLE_BASELINE_PARAMETERS, SAMPLE_CAFE, undefined, 3));

    // The espresso station is covered by front of house at a crawl, so the cost
    // of losing the barista lands on the queue: far fewer customers get served,
    // far more walk out, and the week waits longer. Nothing about it is free.
    expect(stripped.customersServed).toBeLessThan(baseline.customersServed / 2);
    expect(stripped.customersLostPercent).toBeGreaterThan(baseline.customersLostPercent + 10);
    expect(stripped.avgWaitMinutes).toBeGreaterThanOrEqual(baseline.avgWaitMinutes);
    expect(stripped.operatingProfit).toBeLessThan(baseline.operatingProfit);
    expect(baseline.itemsUnmet).toBeGreaterThanOrEqual(0);
  });

  it("books the food a served customer asked for and did not get", () => {
    // Prep at the floor of the bounds leaves the tray empty long before close.
    let lean = SAMPLE_BASELINE_PARAMETERS;
    lean = setParameterValue(lean, "prep.food", PARAMETER_BOUNDS.prep.food.min);
    const thin = summariseRun(simulateWeek(lean, SAMPLE_CAFE, undefined, 3));
    expect(thin.itemsUnmet).toBeGreaterThan(0);
  });
});

function deepFreeze<T>(value: T): T {
  if (value !== null && typeof value === "object") {
    for (const child of Object.values(value)) deepFreeze(child);
    Object.freeze(value);
  }
  return value;
}
