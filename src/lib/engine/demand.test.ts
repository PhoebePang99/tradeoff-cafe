import { describe, expect, it } from "vitest";

import { PRODUCT_GROUPS, SAMPLE_BASELINE_PARAMETERS, SAMPLE_CAFE } from "../model";
import type { Prices, TradingHours } from "../model";
import {
  ARRIVAL_RAMP_FLOOR,
  arrivalIntensity,
  arrivalPriceEffect,
  attachRatesAtPrices,
  buildCellDemand,
  cellWindow,
  competitorSubstitutionByGroup,
  competitorSubstitutionEffect,
  effectiveOpenHours,
  preparedItems,
  priceIndex,
} from "./demand";

const cafe = SAMPLE_CAFE;
const params = SAMPLE_BASELINE_PARAMETERS;
const OPEN: TradingHours = { open: true, openAt: 6.5, closeAt: 15 };
const SHUT: TradingHours = { open: false, openAt: 6.5, closeAt: 15 };

function scalePrices(factor: number): Prices {
  return {
    coffee: params.prices.coffee * factor,
    otherDrinks: params.prices.otherDrinks * factor,
    food: params.prices.food * factor,
  };
}

describe("trading window", () => {
  it("intersects the daypart window with the day's hours", () => {
    expect(cellWindow(OPEN, "morning")).toMatchObject({ startHour: 6.5, endHour: 11, hoursOpen: 4.5 });
    expect(cellWindow(OPEN, "lunch")).toMatchObject({ startHour: 11, endHour: 14, hoursOpen: 3 });
    // The café shuts at 15:00, so it gets one hour of a three-hour afternoon.
    expect(cellWindow(OPEN, "afternoon")).toMatchObject({ hoursOpen: 1 });
  });

  it("gives a closed day no minutes at all", () => {
    for (const daypart of ["morning", "lunch", "afternoon"] as const) {
      expect(cellWindow(SHUT, daypart)).toMatchObject({ hoursOpen: 0, minutes: 0 });
    }
  });

  it("counts minutes on the 15-minute grid without rounding drift", () => {
    const window = cellWindow({ open: true, openAt: 6.25, closeAt: 10.75 }, "morning");
    expect(window.minutes).toBe(270);
  });
});

describe("opening and closing ramp", () => {
  it("is closed outside trading hours and full in the middle of the day", () => {
    expect(arrivalIntensity(6, OPEN, 45)).toBe(0);
    expect(arrivalIntensity(15, OPEN, 45)).toBe(0);
    expect(arrivalIntensity(9, OPEN, 45)).toBe(1);
  });

  it("starts at the floor and climbs to the full rate over the ramp", () => {
    expect(arrivalIntensity(6.5, OPEN, 45)).toBeCloseTo(ARRIVAL_RAMP_FLOOR, 6);
    expect(arrivalIntensity(6.5 + 0.375, OPEN, 45)).toBeGreaterThan(ARRIVAL_RAMP_FLOOR);
    expect(arrivalIntensity(6.5 + 0.75, OPEN, 45)).toBeCloseTo(1, 6);
    expect(arrivalIntensity(14.75, OPEN, 45)).toBeLessThan(1);
  });

  it("charges every trading day a fixed ramp cost, so a short day is hit hardest", () => {
    const effectiveDay = (hours: TradingHours): number =>
      (["morning", "lunch", "afternoon"] as const).reduce(
        (total, daypart) => total + effectiveOpenHours(hours, daypart, 45),
        0,
      );
    const clockDay = (hours: TradingHours): number =>
      (["morning", "lunch", "afternoon"] as const).reduce(
        (total, daypart) => total + cellWindow(hours, daypart).hoursOpen,
        0,
      );

    const full: TradingHours = { open: true, openAt: 6.5, closeAt: 15 };
    const brief: TradingHours = { open: true, openAt: 7, closeAt: 9 };

    expect(effectiveDay(full)).toBeLessThan(clockDay(full));
    expect(effectiveDay(brief)).toBeLessThan(clockDay(brief));
    // Two ramps are a far bigger share of a two-hour day than of an eight-hour one.
    expect(effectiveDay(brief) / clockDay(brief)).toBeLessThan(
      effectiveDay(full) / clockDay(full),
    );
  });

  it("gives a longer day more trade than a shorter one", () => {
    const short = effectiveOpenHours({ open: true, openAt: 6.5, closeAt: 14.75 }, "afternoon", 45);
    const long = effectiveOpenHours({ open: true, openAt: 6.5, closeAt: 15 }, "afternoon", 45);
    expect(long).toBeGreaterThan(short);
  });

  it("never exceeds the clock hours it is derived from", () => {
    for (const daypart of ["morning", "lunch", "afternoon"] as const) {
      const window = cellWindow(OPEN, daypart);
      expect(effectiveOpenHours(OPEN, daypart, 45)).toBeLessThanOrEqual(window.hoursOpen + 1e-9);
    }
  });

  it("becomes the raw clock hours when there is no ramp", () => {
    expect(effectiveOpenHours(OPEN, "lunch", 0)).toBeCloseTo(3, 6);
  });
});

describe("price response", () => {
  it("is exactly one at the reference prices", () => {
    expect(priceIndex(cafe.demand.referencePrices, cafe.demand)).toBeCloseTo(1, 10);
    expect(arrivalPriceEffect(cafe.demand.referencePrices, cafe.demand)).toBeCloseTo(1, 10);
  });

  it("moves footfall the opposite way to the menu, and monotonically", () => {
    let previous = Number.POSITIVE_INFINITY;
    for (const factor of [0.8, 0.9, 1, 1.1, 1.2, 1.5]) {
      const effect = arrivalPriceEffect(scalePrices(factor), cafe.demand);
      expect(effect).toBeLessThan(previous);
      previous = effect;
    }
  });

  it("barely notices a rise in a group nobody buys much of", () => {
    const foodOnly = { ...params.prices, food: params.prices.food * 1.3 };
    const everything = scalePrices(1.3);
    const foodDrop = 1 - arrivalPriceEffect(foodOnly, cafe.demand);
    const wholeDrop = 1 - arrivalPriceEffect(everything, cafe.demand);
    expect(foodDrop).toBeGreaterThan(0);
    expect(foodDrop).toBeLessThan(wholeDrop);
  });

  it("shrinks each basket by its own elasticity, not the blended one", () => {
    const dearer = scalePrices(1.2);
    const attach = attachRatesAtPrices(dearer, cafe.demand);
    for (const group of PRODUCT_GROUPS) {
      expect(attach[group]).toBeLessThan(cafe.demand.attachRates[group]);
      expect(attach[group]).toBeGreaterThan(0);
    }
    // Food is the most elastic group, so it gives way furthest.
    const drop = (group: (typeof PRODUCT_GROUPS)[number]): number =>
      1 - attach[group] / cafe.demand.attachRates[group];
    expect(drop("food")).toBeGreaterThan(drop("otherDrinks"));
    expect(drop("otherDrinks")).toBeGreaterThan(drop("coffee"));
  });

  it("reproduces the reference attach rates at the reference prices", () => {
    const attach = attachRatesAtPrices(cafe.demand.referencePrices, cafe.demand);
    for (const group of PRODUCT_GROUPS) {
      expect(attach[group]).toBeCloseTo(cafe.demand.attachRates[group], 10);
    }
  });
});

describe("cell demand", () => {
  it("produces nothing at all on a closed day", () => {
    const closed = { ...params, hours: { ...params.hours, sunday: SHUT } };
    const cell = buildCellDemand(cafe, closed, "sunday", "morning", 1.4);
    expect(cell.expectedArrivals).toBe(0);
    expect(cell.forecastArrivals).toBe(0);
    expect(cell.arrivalRatePerMinute).toHaveLength(0);
    for (const group of PRODUCT_GROUPS) expect(cell.forecastItems[group]).toBe(0);
  });

  it("scales expected arrivals by the day multiplier but leaves the forecast alone", () => {
    const plain = buildCellDemand(cafe, params, "weekday", "morning", 1);
    const busy = buildCellDemand(cafe, params, "weekday", "morning", 1.5);
    expect(busy.expectedArrivals).toBeCloseTo(plain.expectedArrivals * 1.5, 6);
    expect(busy.forecastArrivals).toBeCloseTo(plain.forecastArrivals, 6);
  });

  it("keeps the per-minute rates consistent with the cell total", () => {
    const cell = buildCellDemand(cafe, params, "saturday", "morning", 1.2);
    const summed = cell.arrivalRatePerMinute.reduce((a, b) => a + b, 0);
    expect(summed).toBeCloseTo(cell.expectedArrivals, 6);
    for (const rate of cell.arrivalRatePerMinute) expect(rate).toBeGreaterThanOrEqual(0);
  });

  it("prepares the prep multiple of what it expects to sell, capped by throughput", () => {
    const cell = buildCellDemand(cafe, params, "weekday", "morning", 1);
    const atForecast = preparedItems(cell, params.prep, cell.forecastArrivals);
    const double = preparedItems(cell, { coffee: 2, otherDrinks: 2, food: 2 }, cell.forecastArrivals);
    for (const group of PRODUCT_GROUPS) {
      expect(atForecast[group]).toBeCloseTo(params.prep[group] * cell.forecastItems[group], 6);
      expect(double[group]).toBeGreaterThan(atForecast[group]);
    }

    // A roster that could only ever serve ten people preps for ten people.
    const throttled = preparedItems(cell, params.prep, 10);
    expect(throttled.food).toBeLessThan(atForecast.food);
  });

  it("never prepares a negative quantity", () => {
    const cell = buildCellDemand(cafe, params, "weekday", "lunch", 1);
    const prepared = preparedItems(cell, { coffee: -1, otherDrinks: 0, food: Number.NaN }, -50);
    for (const group of PRODUCT_GROUPS) expect(prepared[group]).toBe(0);
  });
});

describe("competitor substitution", () => {
  const demand = cafe.demand;

  it("does nothing inside the tolerated band", () => {
    expect(competitorSubstitutionEffect(0.8, demand)).toBe(1);
    expect(competitorSubstitutionEffect(1, demand)).toBe(1);
    expect(competitorSubstitutionEffect(demand.competitorPriceTolerance, demand)).toBe(1);
  });

  it("bites harder the further prices drift above it", () => {
    const tolerance = demand.competitorPriceTolerance;
    const small = competitorSubstitutionEffect(tolerance + 0.1, demand);
    const large = competitorSubstitutionEffect(tolerance + 0.2, demand);
    expect(small).toBeLessThan(1);
    expect(large).toBeLessThan(small);
    // Convex: the second ten points of premium cost more than the first.
    expect(1 - large).toBeGreaterThan(2 * (1 - small));
  });

  it("keeps footfall falling monotonically all the way to the price ceiling", () => {
    let previous = Number.POSITIVE_INFINITY;
    for (let factor = 0.8; factor <= 2.2; factor += 0.05) {
      const effect = arrivalPriceEffect(scalePrices(factor), demand);
      expect(effect).toBeGreaterThan(0);
      expect(effect).toBeLessThan(previous);
      previous = effect;
    }
  });

  it("is switched off by a zero steepness, leaving pure constant elasticity", () => {
    const flat = { ...demand, competitorSubstitutionSteepness: 0 };
    const prices = scalePrices(1.8);
    expect(arrivalPriceEffect(prices, flat)).toBeCloseTo(
      priceIndex(prices, flat) ** flat.arrivalPriceElasticity,
      12,
    );
  });
});

describe("competitor substitution, group by group", () => {
  const demand = cafe.demand;

  it("is identical to the basket shoulder when the whole menu moves together", () => {
    // The per-group weights are spend shares and sum to 1, so a uniform move
    // must reproduce the calibrated whole-menu response exactly — otherwise the
    // café the owner described would have been quietly re-tuned.
    for (const factor of [1, 1.1, 1.25, 1.5, 2]) {
      const prices = scalePrices(factor);
      expect(competitorSubstitutionByGroup(prices, demand)).toBeCloseTo(
        competitorSubstitutionEffect(priceIndex(prices, demand), demand),
        12,
      );
    }
  });

  it("leaves the baseline untouched", () => {
    expect(competitorSubstitutionByGroup(params.prices, demand)).toBe(1);
  });

  it("punishes one item priced out of the market far harder than the basket did", () => {
    const dearCoffee = { ...params.prices, coffee: params.prices.coffee * 1.5 };
    const basketOnly = competitorSubstitutionEffect(priceIndex(dearCoffee, demand), demand);
    const perGroup = competitorSubstitutionByGroup(dearCoffee, demand);

    // A $8.40 flat white is a coffee bought somewhere else, not a 21% menu rise
    // a regular shrugs at.
    expect(perGroup).toBeLessThan(basketOnly);
    expect(1 - perGroup).toBeGreaterThan(3 * (1 - basketOnly));
    expect(arrivalPriceEffect(dearCoffee, demand)).toBeLessThan(0.85);
  });

  it("still leaves a 10% rise on one group inside the tolerated band", () => {
    const dearerCoffee = { ...params.prices, coffee: params.prices.coffee * 1.1 };
    expect(competitorSubstitutionByGroup(dearerCoffee, demand)).toBe(1);
  });
});
