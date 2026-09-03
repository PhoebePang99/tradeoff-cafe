import { describe, expect, it } from "vitest";

import {
  createRng,
  createSubRng,
  deriveSeed,
  unitLognormal,
  unitLognormalParameters,
} from "./random";

function draw(seed: number, count: number): number[] {
  const rng = createRng(seed);
  return Array.from({ length: count }, () => rng.next());
}

function mean(values: readonly number[]): number {
  return values.reduce((a, b) => a + b, 0) / values.length;
}

function sd(values: readonly number[]): number {
  const average = mean(values);
  return Math.sqrt(mean(values.map((v) => (v - average) ** 2)));
}

describe("seeded generator", () => {
  it("is deterministic for a seed and different across seeds", () => {
    expect(draw(7, 50)).toEqual(draw(7, 50));
    expect(draw(7, 50)).not.toEqual(draw(8, 50));
  });

  it("stays inside the unit interval", () => {
    for (const value of draw(11, 5000)) {
      expect(value).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThan(1);
    }
  });

  it("is roughly uniform", () => {
    const values = draw(3, 20000);
    expect(mean(values)).toBeGreaterThan(0.48);
    expect(mean(values)).toBeLessThan(0.52);
    const buckets = new Array<number>(10).fill(0);
    for (const value of values) buckets[Math.floor(value * 10)] += 1;
    for (const count of buckets) expect(count).toBeGreaterThan(1500);
  });

  it("draws uniforms inside the requested range", () => {
    const rng = createRng(5);
    for (let i = 0; i < 1000; i += 1) {
      const value = rng.uniform(-3, 9);
      expect(value).toBeGreaterThanOrEqual(-3);
      expect(value).toBeLessThan(9);
    }
  });

  it("draws normals with the requested mean and spread", () => {
    const rng = createRng(21);
    const values = Array.from({ length: 20000 }, () => rng.normal(4, 2));
    expect(mean(values)).toBeGreaterThan(3.9);
    expect(mean(values)).toBeLessThan(4.1);
    expect(sd(values)).toBeGreaterThan(1.9);
    expect(sd(values)).toBeLessThan(2.1);
    for (const value of values) expect(Number.isFinite(value)).toBe(true);
  });

  it("draws lognormals that are strictly positive", () => {
    const rng = createRng(33);
    for (let i = 0; i < 2000; i += 1) {
      const value = rng.lognormal(0, 0.5);
      expect(value).toBeGreaterThan(0);
      expect(Number.isFinite(value)).toBe(true);
    }
  });

  it("draws non-negative integer Poisson counts on both sides of the threshold", () => {
    const rng = createRng(17);
    for (const lambda of [0, 0.2, 3, 20, 49, 50, 120]) {
      const values = Array.from({ length: 4000 }, () => rng.poisson(lambda));
      for (const value of values) {
        expect(Number.isInteger(value)).toBe(true);
        expect(value).toBeGreaterThanOrEqual(0);
      }
      expect(mean(values)).toBeGreaterThan(lambda - 1 - lambda * 0.06);
      expect(mean(values)).toBeLessThan(lambda + 1 + lambda * 0.06);
    }
  });

  it("returns zero for a non-positive or broken rate", () => {
    const rng = createRng(1);
    expect(rng.poisson(-4)).toBe(0);
    expect(rng.poisson(Number.NaN)).toBe(0);
  });

  it("survives a broken seed rather than producing NaN", () => {
    const rng = createRng(Number.NaN);
    expect(Number.isFinite(rng.next())).toBe(true);
  });
});

describe("derived streams", () => {
  it("gives a stable, distinct seed per label", () => {
    expect(deriveSeed(1, "cell", "weekday", 0)).toBe(deriveSeed(1, "cell", "weekday", 0));
    expect(deriveSeed(1, "cell", "weekday", 0)).not.toBe(deriveSeed(1, "cell", "weekday", 1));
    expect(deriveSeed(1, "cell", "weekday", 0)).not.toBe(deriveSeed(2, "cell", "weekday", 0));
  });

  it("keeps sibling streams independent of how much a sibling consumed", () => {
    const first = createSubRng(9, "a");
    for (let i = 0; i < 137; i += 1) first.next();
    const second = createSubRng(9, "b");
    const fresh = createSubRng(9, "b");
    expect(second.next()).toBe(fresh.next());
  });
});

describe("unit lognormal multiplier", () => {
  it("has mean one for any coefficient of variation", () => {
    for (const cv of [0.05, 0.18, 0.4]) {
      const rng = createRng(99);
      const values = Array.from({ length: 40000 }, () => unitLognormal(rng, cv));
      expect(mean(values)).toBeGreaterThan(0.97);
      expect(mean(values)).toBeLessThan(1.03);
      // Coefficient of variation is the spread divided by the mean.
      expect(sd(values) / mean(values)).toBeGreaterThan(cv * 0.9);
      expect(sd(values) / mean(values)).toBeLessThan(cv * 1.1);
    }
  });

  it("collapses to exactly one when there is no variability", () => {
    expect(unitLognormalParameters(0).sigma).toBe(0);
    expect(unitLognormal(createRng(1), 0)).toBe(1);
  });
});
