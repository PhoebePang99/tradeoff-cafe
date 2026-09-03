import { describe, expect, it } from "vitest";

import {
  DAYPARTS,
  DAY_TYPES,
  METRIC_KEYS,
  PARAMETER_BOUNDS,
  PRODUCT_GROUPS,
  SAMPLE_BASELINE_PARAMETERS,
  SAMPLE_CAFE,
  SAMPLE_OWNER_CONSTRAINTS,
  STAFF_ROLES,
  setParameterValue,
} from "../model";
import { DEFAULT_RUNS, cloneParameters, runSimulation } from "./aggregate";

const cafe = SAMPLE_CAFE;
const baseline = SAMPLE_BASELINE_PARAMETERS;

describe("multi-run simulation", () => {
  it("is reproducible for a seed and different for another", () => {
    const options = { runs: 5, seed: 3, computedAt: "2026-09-02T00:00:00.000Z" };
    // Everything except `durationMs`, which times the machine rather than the
    // model and is the one field identical runs may differ on.
    const { durationMs: first, ...a } = runSimulation(baseline, cafe, options);
    const { durationMs: second, ...b } = runSimulation(baseline, cafe, options);
    expect(a).toEqual(b);
    expect(first).toBeGreaterThanOrEqual(0);
    expect(second).toBeGreaterThanOrEqual(0);
    expect(runSimulation(baseline, cafe, options).summary.operatingProfit).not.toBe(
      runSimulation(baseline, cafe, { ...options, seed: 99 }).summary.operatingProfit,
    );
  });

  it("runs consecutive seeds from the one it was given", () => {
    const result = runSimulation(baseline, cafe, { runs: 4, seed: 40 });
    expect(result.seed).toBe(40);
    expect(result.runs).toBe(4);
    expect(result.perRun).toHaveLength(4);
  });

  it("reports the mean of the individual runs", () => {
    const result = runSimulation(baseline, cafe, { runs: 8, seed: 11 });
    for (const key of METRIC_KEYS) {
      const mean = result.perRun.reduce((sum, run) => sum + run[key], 0) / result.perRun.length;
      expect(result.summary[key], key).toBeCloseTo(mean, 8);
    }
  });

  it("brackets the mean with p10 and p90", () => {
    const result = runSimulation(baseline, cafe, { runs: 40, seed: 2 });
    for (const key of METRIC_KEYS) {
      const p10 = result.p10[key];
      const p90 = result.p90[key];
      expect(p10, key).toBeDefined();
      expect(p90, key).toBeDefined();
      expect(p10 as number, key).toBeLessThanOrEqual((p90 as number) + 1e-9);
    }
    expect(result.p10.operatingProfit as number).toBeLessThan(result.summary.operatingProfit);
    expect(result.p90.operatingProfit as number).toBeGreaterThan(result.summary.operatingProfit);
  });

  it("averages the cells, queue series included", () => {
    const result = runSimulation(baseline, cafe, { runs: 6, seed: 7 });
    expect(result.meanCells).toHaveLength(DAY_TYPES.length * DAYPARTS.length);

    for (const cell of result.meanCells) {
      const expectedSamples = Math.ceil((cell.hoursOpen * 60) / 15);
      expect(cell.queueSeries).toHaveLength(expectedSamples);
      for (const length of cell.queueSeries) {
        expect(Number.isFinite(length)).toBe(true);
        expect(length).toBeGreaterThanOrEqual(0);
      }
      for (const role of STAFF_ROLES) {
        expect(cell.utilisation[role]).toBeGreaterThanOrEqual(0);
        expect(cell.utilisation[role]).toBeLessThanOrEqual(1);
      }
      for (const group of PRODUCT_GROUPS) {
        expect(cell.itemsSold[group]).toBeGreaterThanOrEqual(0);
        expect(cell.itemsWasted[group]).toBeGreaterThanOrEqual(0);
      }
    }

    const arrivals = result.meanCells.reduce((sum, cell) => sum + cell.arrivals, 0);
    expect(arrivals).toBeCloseTo(result.summary.customersArrived, 6);
  });

  it("clamps the run count and says so", () => {
    const tooMany = runSimulation(baseline, cafe, { runs: 5000, seed: 1 });
    expect(tooMany.runs).toBe(PARAMETER_BOUNDS.runs.max);
    expect(tooMany.warnings.some((w) => w.includes("5000"))).toBe(true);

    const tooFew = runSimulation(baseline, cafe, { runs: 0, seed: 1 });
    expect(tooFew.runs).toBe(PARAMETER_BOUNDS.runs.min);
    expect(tooFew.warnings.some((w) => w.includes("runs"))).toBe(true);
  });

  it("handles a single run and the maximum without complaint", () => {
    expect(runSimulation(baseline, cafe, { runs: 1, seed: 1 }).perRun).toHaveLength(1);
    const many = runSimulation(baseline, cafe, { runs: PARAMETER_BOUNDS.runs.max, seed: 1 });
    expect(many.perRun).toHaveLength(200);
    expect(Number.isFinite(many.summary.operatingProfit)).toBe(true);
    // p10 and p90 are meaningless with one sample but must still be defined.
    const single = runSimulation(baseline, cafe, { runs: 1, seed: 1 });
    expect(single.p10.operatingProfit).toBe(single.summary.operatingProfit);
  });

  it("runs two hundred weeks of the sample café in under two seconds", () => {
    const started = Date.now();
    runSimulation(baseline, cafe, { runs: 200, seed: 1 });
    expect(Date.now() - started).toBeLessThan(2000);
  });

  it("defaults to a sensible run count and seed", () => {
    const result = runSimulation(baseline, cafe);
    expect(result.runs).toBe(DEFAULT_RUNS);
    expect(result.scenarioId).toBe("draft");
    expect(Date.parse(result.computedAt)).not.toBeNaN();
  });

  it("snapshots the parameters it was given, detached from the caller's copy", () => {
    const mutable = cloneParameters(baseline);
    const result = runSimulation(mutable, cafe, { runs: 1, seed: 1 });
    mutable.prices.coffee = 9.99;
    expect(result.params.prices.coffee).toBe(baseline.prices.coffee);
  });
});

describe("violations and warnings", () => {
  it("reports the owner's own limits as soft violations against the mean week", () => {
    const impossible = { ...SAMPLE_OWNER_CONSTRAINTS, minWeeklyOperatingProfit: 999999 };
    const result = runSimulation(baseline, cafe, {
      runs: 4,
      seed: 1,
      ownerConstraints: impossible,
    });
    const breach = result.violations.find((v) => v.code === "OWNER_MIN_OPERATING_PROFIT");
    expect(breach?.severity).toBe("soft");
    expect(breach?.metric).toBe("operatingProfit");
    expect(breach?.limit).toBe(999999);
  });

  it("checks nothing the owner has not asked about", () => {
    const result = runSimulation(baseline, cafe, { runs: 2, seed: 1 });
    expect(result.violations.every((v) => !v.code.startsWith("OWNER_"))).toBe(true);
  });

  it("still runs an out-of-bounds scenario, but reports it and clamps what it simulates", () => {
    const broken = { ...baseline, prices: { ...baseline.prices, coffee: 999 } };
    const result = runSimulation(broken, cafe, { runs: 2, seed: 1 });

    expect(result.violations.some((v) => v.severity === "hard" && v.code === "PRICE_OUT_OF_BOUNDS")).toBe(
      true,
    );
    expect(result.warnings.some((w) => w.includes("clamped"))).toBe(true);
    expect(Number.isFinite(result.summary.operatingProfit)).toBe(true);
    // The result still remembers what was actually asked for.
    expect(result.params.prices.coffee).toBe(999);
  });

  it("survives a scenario with nobody rostered anywhere", () => {
    let empty = baseline;
    for (const day of DAY_TYPES) {
      for (const daypart of DAYPARTS) {
        for (const role of STAFF_ROLES) {
          empty = setParameterValue(empty, `roster.${day}.${daypart}.${role}`, 0);
        }
      }
    }
    const result = runSimulation(empty, cafe, { runs: 2, seed: 1 });
    expect(result.summary.customersServed).toBe(0);
    expect(result.summary.labourCost).toBe(0);
    expect(result.summary.customersLostPercent).toBeCloseTo(100, 6);
    expect(result.violations.some((v) => v.severity === "hard")).toBe(true);
    for (const key of METRIC_KEYS) expect(Number.isFinite(result.summary[key]), key).toBe(true);
  });

  it("survives a week with every day closed", () => {
    let shut = baseline;
    for (const day of DAY_TYPES) shut = setParameterValue(shut, `hours.${day}.open`, false);
    const result = runSimulation(shut, cafe, { runs: 2, seed: 1, ownerConstraints: SAMPLE_OWNER_CONSTRAINTS });

    expect(result.summary.customersArrived).toBe(0);
    expect(result.summary.revenueExGst).toBe(0);
    expect(result.summary.labourCost).toBe(0);
    expect(result.summary.customersLostPercent).toBe(0);
    expect(result.summary.operatingMarginPercent).toBe(0);
    // Overheads still land on the doormat, so a shut week loses money.
    expect(result.summary.operatingProfit).toBeLessThan(0);
    expect(result.violations.some((v) => v.code === "OWNER_MUST_OPEN")).toBe(true);
    for (const key of METRIC_KEYS) expect(Number.isFinite(result.summary[key]), key).toBe(true);
  });

  it("passes the award minimum-engagement warning through", () => {
    const result = runSimulation(baseline, cafe, { runs: 1, seed: 1 });
    expect(result.warnings.some((w) => /minimum engagement/i.test(w))).toBe(true);
  });
});

describe("parameter cloning", () => {
  it("copies every level of the tree", () => {
    const copy = cloneParameters(baseline);
    expect(copy).toEqual(baseline);
    copy.roster.weekday.morning.barista = 99;
    copy.hours.sunday.openAt = 12;
    copy.prep.food = 2;
    expect(baseline.roster.weekday.morning.barista).not.toBe(99);
    expect(baseline.hours.sunday.openAt).not.toBe(12);
    expect(baseline.prep.food).not.toBe(2);
  });
});
