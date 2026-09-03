/**
 * Is the simulated baseline a café an Australian owner would recognise?
 *
 * The other engine tests check that the arithmetic is internally consistent.
 * This one checks that it lands somewhere real: labour in the thirties, a thin
 * but positive margin, a queue you would actually stand in, and a Saturday lunch
 * that is visibly the worst hour of the week.
 *
 * Set `PRINT_BASELINE=1` to dump the whole profit and loss while tuning.
 */

import { describe, expect, it } from "vitest";

import {
  DAYPART_LABELS,
  DAY_TYPE_LABELS,
  SAMPLE_BASELINE_PARAMETERS,
  SAMPLE_CAFE,
  SAMPLE_OWNER_CONSTRAINTS,
  STAFF_ROLES,
} from "../model";
import { runSimulation } from "./aggregate";
import { describeSummary } from "./explain";

const RUNS = 60;
const result = runSimulation(SAMPLE_BASELINE_PARAMETERS, SAMPLE_CAFE, {
  runs: RUNS,
  seed: 1,
  scenarioId: "baseline",
  ownerConstraints: SAMPLE_OWNER_CONSTRAINTS,
});
const summary = result.summary;

if (process.env.PRINT_BASELINE) {
  const fix = (value: number, places = 1): string => value.toFixed(places);
  console.log(`\n--- Wicks Lane Coffee, baseline week (mean of ${RUNS} runs) ---`);
  for (const sentence of describeSummary(summary)) console.log(`  ${sentence}`);
  console.log(
    `  p10/p90 operating profit: ${fix(result.p10.operatingProfit ?? 0, 0)} / ${fix(result.p90.operatingProfit ?? 0, 0)}`,
  );
  for (const cell of result.meanCells) {
    console.log(
      `  ${DAY_TYPE_LABELS[cell.dayType].padEnd(9)} ${DAYPART_LABELS[cell.daypart].padEnd(10)}` +
        ` arrivals ${fix(cell.arrivals, 0).padStart(5)} served ${fix(cell.served, 0).padStart(5)}` +
        ` lost ${fix(cell.lost, 0).padStart(4)} wait ${fix(cell.avgWaitMinutes).padStart(5)}` +
        ` barista ${fix(cell.utilisation.barista * 100, 0).padStart(3)}%`,
    );
  }
}

describe("the sample café's baseline week is plausible", () => {
  it("turns a thin but real profit after the owner is paid", () => {
    expect(summary.operatingProfit).toBeGreaterThan(0);
    expect(summary.operatingMarginPercent).toBeGreaterThan(3);
    expect(summary.operatingMarginPercent).toBeLessThan(12);
  });

  it("keeps labour in the range an Australian café operator would recognise", () => {
    expect(summary.labourPercentOfRevenue).toBeGreaterThan(30);
    expect(summary.labourPercentOfRevenue).toBeLessThan(45);
    expect(summary.staffHours).toBeGreaterThan(150);
    expect(summary.staffHours).toBeLessThan(400);
  });

  it("buys its goods for roughly a third of what it sells them for", () => {
    const cosPercent = (summary.costOfSales / summary.revenueExGst) * 100;
    expect(cosPercent).toBeGreaterThan(25);
    expect(cosPercent).toBeLessThan(45);
  });

  it("throws out a visible but not ruinous amount of food", () => {
    expect(summary.wastePercentOfCostOfSales).toBeGreaterThan(2);
    expect(summary.wastePercentOfCostOfSales).toBeLessThan(10);
    expect(summary.wasteCost).toBeGreaterThan(0);
  });

  it("makes people wait a few minutes, not seconds and not a quarter of an hour", () => {
    expect(summary.avgWaitMinutes).toBeGreaterThan(2);
    expect(summary.avgWaitMinutes).toBeLessThan(6);
    expect(summary.p90WaitMinutes).toBeGreaterThan(summary.avgWaitMinutes);
    expect(summary.p90WaitMinutes).toBeLessThan(12);
  });

  it("loses some walk-ups but not a fifth of the street", () => {
    expect(summary.customersLostPercent).toBeGreaterThan(2);
    expect(summary.customersLostPercent).toBeLessThan(10);
    expect(summary.customersArrived).toBeGreaterThan(1800);
    expect(summary.customersArrived).toBeLessThan(3200);
  });

  it("works its staff hard without pretending they never stop", () => {
    for (const role of STAFF_ROLES) {
      const utilisation = result.summary[
        role === "barista"
          ? "utilisationBarista"
          : role === "frontOfHouse"
            ? "utilisationFrontOfHouse"
            : "utilisationKitchen"
      ];
      expect(utilisation, role).toBeGreaterThan(0.25);
      expect(utilisation, role).toBeLessThan(0.95);
    }
  });

  it("takes a believable amount per customer", () => {
    const perCustomer = summary.revenueIncGst / summary.customersServed;
    expect(perCustomer).toBeGreaterThan(9);
    expect(perCustomer).toBeLessThan(18);
  });
});

describe("the baseline has the tensions it was built to have", () => {
  function cell(dayType: string, daypart: string) {
    const found = result.meanCells.find((c) => c.dayType === dayType && c.daypart === daypart);
    if (!found) throw new Error(`no cell for ${dayType}/${daypart}`);
    return found;
  }

  it("runs Saturday lunch far harder than the weekday afternoon", () => {
    const saturdayLunch = cell("saturday", "lunch");
    const weekdayAfternoon = cell("weekday", "afternoon");
    expect(saturdayLunch.utilisation.barista).toBeGreaterThan(0.7);
    expect(weekdayAfternoon.utilisation.barista).toBeLessThan(0.45);
    expect(weekdayAfternoon.utilisation.frontOfHouse).toBeLessThan(0.3);
  });

  it("turns customers away where the queue is worst", () => {
    const saturdayLunch = cell("saturday", "lunch");
    expect(saturdayLunch.lost / saturdayLunch.arrivals).toBeGreaterThan(0.08);
    expect(saturdayLunch.avgWaitMinutes).toBeGreaterThan(cell("weekday", "afternoon").avgWaitMinutes);
  });

  it("clears the owner's profit floor without clearing every limit she set", () => {
    expect(summary.operatingProfit).toBeGreaterThan(
      SAMPLE_OWNER_CONSTRAINTS.minWeeklyOperatingProfit ?? 0,
    );
    // One award warning stands: the one-hour weekday-afternoon front of house.
    expect(result.warnings.some((w) => /minimum engagement/i.test(w))).toBe(true);
  });

  it("has a bad week that is bad but survivable, and a good week worth chasing", () => {
    expect(result.p10.operatingProfit as number).toBeGreaterThan(-1500);
    expect(result.p90.operatingProfit as number).toBeGreaterThan(
      (result.p10.operatingProfit as number) + 500,
    );
  });
});

/**
 * Pricing has to bite somewhere. With only inelastic constant-elasticity terms
 * the profit-maximising menu is always the highest one the bounds allow, which
 * would let an agent "win" the whole simulator with `charge double` — so the
 * competitor-substitution shoulder in the demand model is checked here, at the
 * level an owner would actually feel it.
 */
describe("the price lever trades off", () => {
  function profitAtMultiplier(multiplier: number): number {
    const prices = {
      coffee: SAMPLE_BASELINE_PARAMETERS.prices.coffee * multiplier,
      otherDrinks: SAMPLE_BASELINE_PARAMETERS.prices.otherDrinks * multiplier,
      food: SAMPLE_BASELINE_PARAMETERS.prices.food * multiplier,
    };
    return runSimulation({ ...SAMPLE_BASELINE_PARAMETERS, prices }, SAMPLE_CAFE, {
      runs: 20,
      seed: 42,
    }).summary.operatingProfit;
  }

  it("peaks inside the allowed price range instead of at the ceiling", () => {
    const multipliers = [1, 1.1, 1.2, 1.3, 1.5, 1.7, 2];
    const profits = multipliers.map(profitAtMultiplier);
    const best = profits.indexOf(Math.max(...profits));

    // An interior optimum: a modest rise is worth having, doubling is not.
    expect(multipliers[best]).toBeGreaterThan(1);
    expect(multipliers[best]).toBeLessThanOrEqual(1.3);
    expect(profits[profits.length - 1]).toBeLessThan(profits[0]);
  });

  it("makes doubling the menu cost the café most of its customers", () => {
    const doubled = {
      coffee: SAMPLE_BASELINE_PARAMETERS.prices.coffee * 2,
      otherDrinks: SAMPLE_BASELINE_PARAMETERS.prices.otherDrinks * 2,
      food: SAMPLE_BASELINE_PARAMETERS.prices.food * 2,
    };
    const arrivals = runSimulation({ ...SAMPLE_BASELINE_PARAMETERS, prices: doubled }, SAMPLE_CAFE, {
      runs: 20,
      seed: 42,
    }).summary.customersArrived;
    expect(arrivals).toBeLessThan(summary.customersArrived * 0.4);
  });

  it("leaves the baseline itself untouched by the substitution term", () => {
    // The baseline sits at a price index of 1, inside the tolerated band, so the
    // shoulder must not quietly re-calibrate the café the owner described.
    expect(profitAtMultiplier(1)).toBeCloseTo(
      runSimulation(SAMPLE_BASELINE_PARAMETERS, SAMPLE_CAFE, { runs: 20, seed: 42 }).summary
        .operatingProfit,
      6,
    );
  });
});
