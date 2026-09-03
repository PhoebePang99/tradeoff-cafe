import { describe, expect, it } from "vitest";

import { runSimulation } from "@/lib/engine";
import { SAMPLE_BASELINE_PARAMETERS, SAMPLE_CAFE } from "@/lib/model/sampleCafe";
import { DAYPARTS, DAY_TYPES } from "@/lib/model/types";
import type { CellMetrics } from "@/lib/model/types";

import { activeGroups, cellKey, computeScales, indexCells, rosteredRoles, share } from "./board-data";

function cell(overrides: Partial<CellMetrics> = {}): CellMetrics {
  return {
    dayType: "weekday",
    daypart: "morning",
    days: 5,
    hoursOpen: 5,
    arrivals: 500,
    served: 450,
    lost: 50,
    lostToWait: 30,
    lostToCapacity: 15,
    lostToUnavailable: 5,
    avgWaitMinutes: 3.2,
    maxWaitMinutes: 7.4,
    maxQueue: 4,
    queueSeries: [0, 2, 4, 3, 1],
    itemsDemanded: { coffee: 500, otherDrinks: 100, food: 200 },
    itemsSold: { coffee: 450, otherDrinks: 90, food: 180 },
    itemsPrepared: { coffee: 460, otherDrinks: 100, food: 200 },
    itemsWasted: { coffee: 10, otherDrinks: 10, food: 20 },
    revenueIncGst: 5000,
    staffHours: { barista: 25, frontOfHouse: 25, kitchen: 10 },
    utilisation: { barista: 0.82, frontOfHouse: 0.44, kitchen: 0.6 },
    staffing: { barista: 2, frontOfHouse: 1, kitchen: 1 },
    ...overrides,
  };
}

describe("indexCells", () => {
  it("divides the weekly counting fields by cell.days and leaves the rate fields alone", () => {
    const view = indexCells([cell()]).get(cellKey("weekday", "morning"));
    expect(view).toBeDefined();
    if (!view) return;

    // Counting fields are weekly totals in CellMetrics; a square shows one day.
    expect(view.arrivals).toBe(100);
    expect(view.served).toBe(90);
    expect(view.lost).toBe(10);
    expect(view.lostToWait).toBe(6);
    expect(view.revenueIncGst).toBe(1000);
    expect(view.itemsPerDay.coffee.sold).toBe(90);
    expect(view.itemsWastedTotal).toBeCloseTo(8, 10);

    // Rate-like fields already describe one representative day.
    expect(view.avgWaitMinutes).toBe(3.2);
    expect(view.maxQueue).toBe(4);
    expect(view.staffing.barista).toBe(2);
    expect(view.utilisation.barista).toBe(0.82);

    // Weekly totals stay available for the popover.
    expect(view.weekArrivals).toBe(500);
    expect(view.weekRevenueIncGst).toBe(5000);
  });

  it("treats a cell with no open hours as closed, and a quiet open cell as open", () => {
    const cells = indexCells([
      cell({ hoursOpen: 0, arrivals: 0, served: 0, lost: 0 }),
      cell({ daypart: "afternoon", arrivals: 0, served: 0, lost: 0 }),
    ]);
    expect(cells.get(cellKey("weekday", "morning"))?.open).toBe(false);
    expect(cells.get(cellKey("weekday", "afternoon"))?.open).toBe(true);
    expect(cells.get(cellKey("weekday", "afternoon"))?.arrivals).toBe(0);
  });

  it("never propagates a broken figure into a coordinate", () => {
    const broken = indexCells([
      cell({ days: 0, arrivals: Number.NaN, avgWaitMinutes: Number.POSITIVE_INFINITY }),
    ]).get(cellKey("weekday", "morning"));
    expect(broken?.arrivals).toBe(0);
    expect(broken?.avgWaitMinutes).toBe(0);
  });
});

describe("computeScales", () => {
  it("floors every scale at 1 so an empty week draws empty tracks", () => {
    const scales = computeScales([indexCells([])], 0);
    expect(scales.arrivalsPerDay).toBe(1);
    expect(scales.queue).toBe(1);
    expect(scales.waitMinutes).toBe(1);
    expect(scales.itemsPerDay).toBe(1);
  });

  it("keeps the wait-tolerance mark inside the track on a calm week", () => {
    const scales = computeScales([indexCells([cell({ avgWaitMinutes: 0.4, maxWaitMinutes: 0.8 })])], 6);
    expect(share(6, scales.waitMinutes)).toBeLessThan(100);
    expect(share(6, scales.waitMinutes)).toBeGreaterThan(50);
  });

  it("spans both the proposed and the baseline cells so ghost marks share the ruler", () => {
    const proposed = indexCells([cell({ arrivals: 200 })]);
    const baseline = indexCells([cell({ arrivals: 900 })]);
    expect(computeScales([proposed, baseline], 6).arrivalsPerDay).toBe(180);
  });
});

describe("share", () => {
  it("clamps to 0–100 and refuses non-finite input", () => {
    expect(share(50, 100)).toBe(50);
    expect(share(200, 100)).toBe(100);
    expect(share(-5, 100)).toBe(0);
    expect(share(1, 0)).toBe(0);
    expect(share(Number.NaN, 100)).toBe(0);
  });
});

describe("against a real simulated week", () => {
  const result = runSimulation(SAMPLE_BASELINE_PARAMETERS, SAMPLE_CAFE, { runs: 5, seed: 42 });
  const cells = indexCells(result.meanCells);

  it("produces a drawable view for every open square of the sample café", () => {
    for (const dayType of DAY_TYPES) {
      for (const daypart of DAYPARTS) {
        const view = cells.get(cellKey(dayType, daypart));
        expect(view, `${dayType}/${daypart}`).toBeDefined();
        if (!view) continue;
        for (const value of [
          view.arrivals,
          view.served,
          view.lost,
          view.avgWaitMinutes,
          view.maxWaitMinutes,
          view.maxQueue,
          view.revenueIncGst,
          view.itemsSoldTotal,
          view.itemsWastedTotal,
        ]) {
          expect(Number.isFinite(value)).toBe(true);
          expect(value).toBeGreaterThanOrEqual(0);
        }
        expect(view.served).toBeLessThanOrEqual(view.arrivals + 1e-9);
        expect(view.queueSeries.every(Number.isFinite)).toBe(true);
        for (const role of rosteredRoles(view)) {
          expect(view.utilisation[role]).toBeGreaterThanOrEqual(0);
          expect(view.utilisation[role]).toBeLessThanOrEqual(1);
        }
      }
    }
  });

  it("makes a weekday square comparable with a Saturday square rather than five times bigger", () => {
    const weekday = cells.get(cellKey("weekday", "morning"));
    const saturday = cells.get(cellKey("saturday", "morning"));
    expect(weekday && saturday).toBeTruthy();
    if (!weekday || !saturday) return;
    expect(weekday.arrivals).toBeCloseTo(weekday.weekArrivals / 5, 6);
    expect(saturday.arrivals).toBeCloseTo(saturday.weekArrivals, 6);
    // Same order of magnitude: the whole reason the board divides by `days`.
    expect(weekday.arrivals).toBeGreaterThan(saturday.arrivals / 4);
    expect(weekday.arrivals).toBeLessThan(saturday.arrivals * 4);
  });

  it("finds something prepared in every trading session of the sample café", () => {
    for (const dayType of DAY_TYPES) {
      for (const daypart of DAYPARTS) {
        const view = cells.get(cellKey(dayType, daypart));
        if (!view?.open) continue;
        expect(activeGroups(view).length, `${dayType}/${daypart}`).toBeGreaterThan(0);
      }
    }
  });
});
