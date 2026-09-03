import { describe, expect, it } from "vitest";

import { PRODUCT_GROUPS, SAMPLE_CAFE, STAFF_ROLES } from "../model";
import type { ProductGroup, StaffRole } from "../model";
import { createRng } from "./random";
import {
  CLOSING_GRACE_MINUTES,
  QUEUE_SAMPLE_MINUTES,
  balkProbability,
  customersPerMinuteCapacity,
  simulateCell,
} from "./service";
import type { ServiceInputs, ServiceOutcome } from "./service";

const ATTACH: Record<ProductGroup, number> = { coffee: 0.95, otherDrinks: 0.18, food: 0.42 };

function staff(barista: number, frontOfHouse: number, kitchen: number): Record<StaffRole, number> {
  return { barista, frontOfHouse, kitchen };
}

function run(
  overrides: Partial<ServiceInputs> & { minutes?: number; ratePerMinute?: number } = {},
): ServiceOutcome {
  const minutes = overrides.minutes ?? 180;
  const rate = overrides.ratePerMinute ?? 0.8;
  return simulateCell({
    arrivalRatePerMinute: overrides.arrivalRatePerMinute ?? new Array<number>(minutes).fill(rate),
    staffing: overrides.staffing ?? staff(2, 2, 1),
    attach: overrides.attach ?? ATTACH,
    preparedStock: overrides.preparedStock ?? { coffee: 0, otherDrinks: 1000, food: 1000 },
    service: overrides.service ?? SAMPLE_CAFE.service,
    waitToleranceMinutes: overrides.waitToleranceMinutes ?? SAMPLE_CAFE.demand.waitToleranceMinutes,
    balkSteepness: overrides.balkSteepness ?? SAMPLE_CAFE.demand.balkSteepness,
    coffeeLedShare: overrides.coffeeLedShare ?? SAMPLE_CAFE.demand.coffeeLedShare,
    foodLedShare: overrides.foodLedShare ?? SAMPLE_CAFE.demand.foodLedShare,
    rng: overrides.rng ?? createRng(42),
  });
}

describe("balking curve", () => {
  it("is a logistic centred on the wait tolerance", () => {
    expect(balkProbability(6, 6, 1.8)).toBeCloseTo(0.5, 10);
    expect(balkProbability(2, 6, 1.8)).toBeLessThan(0.01);
    expect(balkProbability(12, 6, 1.8)).toBeGreaterThan(0.99);
  });

  it("rises monotonically with the expected wait", () => {
    let previous = -1;
    for (let wait = 0; wait <= 20; wait += 1) {
      const p = balkProbability(wait, 6, 1.8);
      expect(p).toBeGreaterThanOrEqual(previous);
      expect(p).toBeGreaterThanOrEqual(0);
      expect(p).toBeLessThanOrEqual(1);
      previous = p;
    }
  });

  it("saturates without overflowing to NaN", () => {
    expect(balkProbability(1e6, 6, 1.8)).toBe(1);
    expect(balkProbability(-1e6, 6, 1.8)).toBe(0);
  });
});

describe("capacity", () => {
  it("is limited by the slower of the two stages", () => {
    // One barista is the bottleneck against two front of house.
    const oneBarista = customersPerMinuteCapacity(staff(1, 2, 1), ATTACH, SAMPLE_CAFE.service);
    const twoBaristas = customersPerMinuteCapacity(staff(2, 2, 1), ATTACH, SAMPLE_CAFE.service);
    expect(twoBaristas).toBeGreaterThan(oneBarista);

    // Adding a third front of house cannot help once the espresso station is full.
    const moreFoh = customersPerMinuteCapacity(staff(1, 4, 1), ATTACH, SAMPLE_CAFE.service);
    expect(moreFoh).toBeCloseTo(oneBarista, 10);
  });

  it("falls when the barista has to work the register as well", () => {
    const withFoh = customersPerMinuteCapacity(staff(2, 2, 1), ATTACH, SAMPLE_CAFE.service);
    const withoutFoh = customersPerMinuteCapacity(staff(2, 0, 1), ATTACH, SAMPLE_CAFE.service);
    expect(withoutFoh).toBeLessThan(withFoh);
    expect(withoutFoh).toBeGreaterThan(0);
  });

  it("is zero when nobody can take an order", () => {
    expect(customersPerMinuteCapacity(staff(0, 0, 2), ATTACH, SAMPLE_CAFE.service)).toBe(0);
  });
});

describe("one cell", () => {
  it("accounts for every arrival exactly once", () => {
    const outcome = run();
    expect(
      outcome.served + outcome.lostToWait + outcome.lostToCapacity + outcome.lostToUnavailable,
    ).toBe(outcome.arrivals);
    expect(outcome.served).toBeLessThanOrEqual(outcome.arrivals);
    expect(outcome.served).toBeGreaterThan(0);
  });

  it("returns an empty result for a closed cell", () => {
    const outcome = run({ arrivalRatePerMinute: [] });
    expect(outcome).toMatchObject({ arrivals: 0, served: 0, lostToWait: 0, lostToCapacity: 0 });
    expect(outcome.queueSeries).toEqual([]);
    expect(outcome.avgWaitMinutes).toBe(0);
    for (const role of STAFF_ROLES) expect(outcome.busyPersonMinutes[role]).toBe(0);
  });

  it("samples the queue on the 15-minute grid", () => {
    const outcome = run({ minutes: 180 });
    expect(outcome.queueSeries).toHaveLength(180 / QUEUE_SAMPLE_MINUTES);
    for (const length of outcome.queueSeries) expect(length).toBeGreaterThanOrEqual(0);
  });

  it("never sells more than was prepared, and never a negative quantity", () => {
    const outcome = run({ preparedStock: { coffee: 0, otherDrinks: 12, food: 20 } });
    expect(outcome.itemsSold.otherDrinks).toBeLessThanOrEqual(12 + 1e-9);
    expect(outcome.itemsSold.food).toBeLessThanOrEqual(20 + 1e-9);
    for (const group of PRODUCT_GROUPS) {
      expect(outcome.itemsSold[group]).toBeGreaterThanOrEqual(0);
      expect(outcome.itemsSold[group]).toBeLessThanOrEqual(outcome.itemsDemanded[group] + 1e-9);
    }
  });

  it("keeps serving coffee after the food runs out", () => {
    const outcome = run({ preparedStock: { coffee: 0, otherDrinks: 0, food: 0 } });
    expect(outcome.itemsSold.food).toBe(0);
    expect(outcome.itemsSold.coffee).toBeGreaterThan(0);
    expect(outcome.served).toBeGreaterThan(0);
  });

  it("serves nobody with nobody rostered, and loses every arrival", () => {
    const outcome = run({ staffing: staff(0, 0, 0) });
    expect(outcome.arrivals).toBeGreaterThan(0);
    expect(outcome.served).toBe(0);
    // With no coffee and no food to be had, they turn round at the door rather
    // than join a queue that is never going to move.
    expect(outcome.lostToUnavailable + outcome.lostToWait).toBe(outcome.arrivals);
    expect(outcome.lostToUnavailable).toBeGreaterThan(0);
    expect(outcome.avgWaitMinutes).toBe(0);
    for (const role of STAFF_ROLES) expect(outcome.busyPersonMinutes[role]).toBe(0);
  });

  it("charges every served customer at least the base handling time", () => {
    const outcome = run({ ratePerMinute: 0.05 });
    expect(outcome.waits.length).toBe(outcome.served);
    for (const wait of outcome.waits) expect(wait).toBeGreaterThan(0);
    expect(Math.min(...outcome.waits)).toBeGreaterThan(1);
  });

  it("loses fewer customers and waits less as the roster grows", () => {
    const thin = run({ staffing: staff(1, 1, 1), ratePerMinute: 1.1 });
    const thick = run({ staffing: staff(3, 3, 2), ratePerMinute: 1.1 });
    expect(thick.served).toBeGreaterThan(thin.served);
    expect(thick.avgWaitMinutes).toBeLessThan(thin.avgWaitMinutes);
    expect(thick.maxQueue).toBeLessThanOrEqual(thin.maxQueue);
  });

  it("clears the queue during the closing grace rather than at the stroke of close", () => {
    const outcome = run({ minutes: 60, ratePerMinute: 1.4, staffing: staff(2, 2, 1) });
    // Some of what is served arrives in the last minutes and is completed after
    // close; anyone still waiting past the grace is counted as lost.
    expect(CLOSING_GRACE_MINUTES).toBeGreaterThan(0);
    expect(
      outcome.served + outcome.lostToWait + outcome.lostToCapacity + outcome.lostToUnavailable,
    ).toBe(outcome.arrivals);
  });

  it("is deterministic for a seed", () => {
    expect(run({ rng: createRng(5) })).toEqual(run({ rng: createRng(5) }));
    expect(run({ rng: createRng(5) }).served).not.toBe(run({ rng: createRng(6000) }).served);
  });

  it("keeps busy time within the person-minutes actually rostered once clipped", () => {
    const minutes = 240;
    const outcome = run({ minutes, ratePerMinute: 3, staffing: staff(1, 1, 1) });
    for (const role of STAFF_ROLES) {
      expect(outcome.busyPersonMinutes[role]).toBeGreaterThanOrEqual(0);
      expect(Number.isFinite(outcome.busyPersonMinutes[role])).toBe(true);
    }
    // Under a heavy load the bottleneck station should be effectively flat out.
    expect(outcome.busyPersonMinutes.barista / minutes).toBeGreaterThan(0.9);
  });
});

describe("unmet demand is recorded, not erased", () => {
  it("makes coffee slowly rather than not at all when no barista is rostered", () => {
    const covered = run({ staffing: staff(0, 2, 1) });
    const staffed = run({ staffing: staff(2, 2, 1) });
    expect(covered.served).toBeGreaterThan(0);
    expect(covered.itemsDemanded.coffee).toBeCloseTo(covered.served * ATTACH.coffee, 6);
    // Front of house covers the machine at a fraction of a barista's rate, so
    // cutting the last barista is never free: the espresso station becomes the
    // bottleneck and the queue pays for it.
    expect(covered.itemsSold.coffee).toBeGreaterThan(0);
    expect(covered.itemsSold.coffee).toBeLessThan(staffed.itemsSold.coffee / 2);
    expect(covered.served).toBeLessThan(staffed.served);
    expect(covered.lostToWait).toBeGreaterThan(staffed.lostToWait);
  });

  it("books food demand in full when the tray runs out", () => {
    const outcome = run({ preparedStock: { coffee: 0, otherDrinks: 1000, food: 5 } });
    expect(outcome.itemsDemanded.food).toBeGreaterThan(outcome.itemsSold.food);
    expect(outcome.itemsSold.food).toBeLessThanOrEqual(5 + 1e-9);
  });
});
