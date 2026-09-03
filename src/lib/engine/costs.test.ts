import { describe, expect, it } from "vitest";

import {
  PRODUCT_GROUPS,
  SAMPLE_BASELINE_PARAMETERS,
  SAMPLE_CAFE,
  gstRate,
  labourOnCostRate,
  penaltyMultiplier,
  setParameterValue,
} from "../model";
import {
  addLabour,
  costOfSalesFor,
  defaultEngineAssumptions,
  emptyLabourComponents,
  labourForCell,
  minimumEngagementWarnings,
  overheadsFor,
  splitGst,
  wastedItems,
} from "./costs";

const cafe = SAMPLE_CAFE;
const rates = defaultEngineAssumptions();

describe("engine assumptions", () => {
  it("reads every dated rate from the registry", () => {
    expect(rates.gstRate).toBe(gstRate());
    expect(rates.penalty.saturday.casual).toBe(penaltyMultiplier("saturday", "casual"));
    expect(rates.penalty.sunday.partTime).toBe(penaltyMultiplier("sunday", "partTime"));
  });

  it("splits superannuation out of the bundled on-cost rate without losing any of it", () => {
    expect(rates.superannuationRate + rates.onCostRate).toBeCloseTo(labourOnCostRate(), 12);
    expect(rates.onCostRate).toBeGreaterThanOrEqual(0);
  });
});

describe("labour", () => {
  const barista = cafe.staff.barista;

  it("multiplies headcount, hours, days, penalty and on-costs", () => {
    const cost = labourForCell(2, 4, 5, barista, "weekday", rates);
    const expectedHours = 2 * 4 * 5;
    const penaltyInclusive =
      expectedHours * barista.baseHourlyRate * rates.penalty.weekday[barista.employmentType];

    expect(cost.hours).toBe(expectedHours);
    expect(cost.ordinaryWages).toBeCloseTo(expectedHours * barista.baseHourlyRate, 8);
    expect(cost.total).toBeCloseTo(
      penaltyInclusive * (1 + rates.superannuationRate + rates.onCostRate),
      8,
    );
  });

  it("adds up: ordinary wages plus loading plus super plus on-costs is the total", () => {
    const cost = labourForCell(1, 6, 1, cafe.staff.kitchen, "sunday", rates);
    expect(cost.ordinaryWages + cost.penaltyLoading + cost.superannuation + cost.onCosts).toBeCloseTo(
      cost.total,
      8,
    );
  });

  it("charges the weekend more than a weekday for the same shift", () => {
    const weekday = labourForCell(1, 5, 1, barista, "weekday", rates).total;
    const saturday = labourForCell(1, 5, 1, barista, "saturday", rates).total;
    const sunday = labourForCell(1, 5, 1, barista, "sunday", rates).total;
    expect(saturday).toBeGreaterThan(weekday);
    expect(sunday).toBeGreaterThan(saturday);
  });

  it("costs nothing when nobody is on or the doors are shut", () => {
    expect(labourForCell(0, 8, 5, barista, "weekday", rates)).toEqual(emptyLabourComponents());
    expect(labourForCell(3, 0, 5, barista, "weekday", rates)).toEqual(emptyLabourComponents());
    expect(labourForCell(3, 8, 0, barista, "weekday", rates)).toEqual(emptyLabourComponents());
  });

  it("refuses to invent cost from a broken headcount", () => {
    expect(labourForCell(-4, 8, 5, barista, "weekday", rates).total).toBe(0);
    expect(labourForCell(Number.NaN, 8, 5, barista, "weekday", rates).total).toBe(0);
  });

  it("accumulates without losing a component", () => {
    const into = emptyLabourComponents();
    const one = labourForCell(1, 3, 1, barista, "weekday", rates);
    addLabour(into, one);
    addLabour(into, one);
    expect(into.total).toBeCloseTo(one.total * 2, 8);
    expect(into.hours).toBeCloseTo(one.hours * 2, 8);
    expect(into.superannuation).toBeCloseTo(one.superannuation * 2, 8);
  });

  it("warns about a short shift instead of silently padding it", () => {
    const warnings = minimumEngagementWarnings(SAMPLE_BASELINE_PARAMETERS);
    expect(warnings.length).toBeGreaterThan(0);
    expect(warnings[0]).toMatch(/minimum engagement/i);

    // The engine still charges only the hour that was actually rostered.
    const hour = labourForCell(1, 1, 1, barista, "weekday", rates);
    expect(hour.hours).toBe(1);
  });
});

describe("cost of sales and waste", () => {
  it("charges only the recoverable share of what was thrown out", () => {
    const prepared = { coffee: 100, otherDrinks: 100, food: 100 };
    const sold = { coffee: 60, otherDrinks: 60, food: 60 };
    const wasted = wastedItems(prepared, sold, cafe);
    for (const group of PRODUCT_GROUPS) {
      expect(wasted[group]).toBeCloseTo(40 * cafe.costs.wasteFactor[group], 8);
      expect(wasted[group]).toBeGreaterThanOrEqual(0);
    }
    // Food is a total loss; coffee inputs mostly survive.
    expect(wasted.food).toBeGreaterThan(wasted.otherDrinks);
    expect(wasted.otherDrinks).toBeGreaterThan(wasted.coffee);
  });

  it("never reports negative waste when more was sold than prepared", () => {
    const wasted = wastedItems({ coffee: 10, otherDrinks: 0, food: 0 }, { coffee: 40, otherDrinks: 5, food: 5 }, cafe);
    for (const group of PRODUCT_GROUPS) expect(wasted[group]).toBe(0);
  });

  it("counts sold goods and written-off goods in the same cost of sales", () => {
    const sold = { coffee: 100, otherDrinks: 20, food: 40 };
    const wasted = { coffee: 5, otherDrinks: 2, food: 8 };
    const cos = costOfSalesFor(sold, wasted, cafe);
    let expected = 0;
    for (const group of PRODUCT_GROUPS) {
      expected += (sold[group] + wasted[group]) * cafe.costs.unitCost[group];
    }
    expect(cos.total).toBeCloseTo(expected, 8);
    expect(cos.wasteCost).toBeCloseTo(
      PRODUCT_GROUPS.reduce((sum, g) => sum + wasted[g] * cafe.costs.unitCost[g], 0),
      8,
    );
    expect(cos.total).toBeGreaterThan(cos.wasteCost);
  });
});

describe("overheads and GST", () => {
  it("sums every registered overhead key and charges card fees on turnover", () => {
    const zero = overheadsFor(cafe, 0);
    const busy = overheadsFor(cafe, 30000);
    expect(zero.variable).toBe(0);
    expect(zero.fixed).toBeGreaterThan(0);
    expect(busy.fixed).toBe(zero.fixed);
    expect(busy.variable).toBeCloseTo(
      30000 * cafe.costs.cardShareOfSales * (cafe.costs.cardFeePercent / 100),
      8,
    );
    expect(busy.total).toBeCloseTo(busy.fixed + busy.variable, 8);
  });

  it("includes the owner's drawing in fixed overheads", () => {
    // Regression guard: the sum must be generic over OVERHEAD_KEYS, not a
    // hardcoded list that would silently drop a newly added line.
    const fixed = overheadsFor(cafe, 0).fixed;
    const manual = Object.values(cafe.overheads).reduce((a, b) => a + b, 0);
    expect(fixed).toBeCloseTo(manual, 8);
    expect(fixed).toBeGreaterThan(cafe.overheads.ownerDrawings);
  });

  it("splits a GST-inclusive amount back out", () => {
    const split = splitGst(1100, 0.1);
    expect(split.exGst).toBeCloseTo(1000, 8);
    expect(split.gst).toBeCloseTo(100, 8);
    expect(split.exGst + split.gst).toBeCloseTo(split.incGst, 8);
  });

  it("returns zeroes rather than NaN for a broken amount", () => {
    expect(splitGst(Number.NaN, 0.1)).toEqual({ incGst: 0, exGst: 0, gst: 0 });
  });
});

describe("minimum engagement", () => {
  it("stays quiet for a roster with no short shift", () => {
    // Drop the second weekday-afternoon front of house that causes the warning.
    const fixed = setParameterValue(SAMPLE_BASELINE_PARAMETERS, "roster.weekday.afternoon.frontOfHouse", 1);
    expect(minimumEngagementWarnings(fixed)).toEqual([]);
  });
});
