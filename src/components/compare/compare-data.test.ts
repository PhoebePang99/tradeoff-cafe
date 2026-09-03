/**
 * The comparison area's pure parts.
 *
 * Vitest runs in node with no DOM, so the charts and the table cannot be
 * rendered here. What can be tested is everything the interface would otherwise
 * be free to get wrong: the day divisor, the metric coverage of the table, and
 * the guard that stops a ratio with no denominator from printing as "0.0%".
 */

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { DAYPARTS, METRIC_KEYS, METRIC_LABELS } from "@/lib/model/types";
import type {
  CellMetrics,
  MetricKey,
  MetricsSummary,
  ProductGroup,
  StaffRole,
} from "@/lib/model/types";
import type { MetricDelta } from "@/lib/model/types";
import { createInitialState, runSimulation, setParameters } from "@/lib/operations";
import type { OperationContext } from "@/lib/operations";
import { deltaUnitFor, displayScale, isMeasured, metricDeltaValue, metricText } from "./metricCell";
import { comparisonResultsReady } from "./useComparison";
import type { ComparisonSeries } from "./useComparison";
import { customersPerDay, isDayClosed, waitCeiling, waitInCell, wastedItems } from "./seriesData";
import {
  CANDIDATE_STYLES,
  METRIC_GROUPS,
  PALETTE,
  PALETTE_TOKENS,
  PROFIT_AND_LOSS_METRICS,
  REFERENCE_STYLE,
} from "./theme";

function byGroup(value: number): Record<ProductGroup, number> {
  return { coffee: value, otherDrinks: value, food: value };
}

function byRole(value: number): Record<StaffRole, number> {
  return { barista: value, frontOfHouse: value, kitchen: value };
}

function cell(overrides: Partial<CellMetrics>): CellMetrics {
  return {
    dayType: "weekday",
    daypart: "morning",
    days: 5,
    hoursOpen: 5,
    arrivals: 0,
    served: 0,
    lost: 0,
    lostToWait: 0,
    lostToCapacity: 0,
    lostToUnavailable: 0,
    avgWaitMinutes: 0,
    maxWaitMinutes: 0,
    maxQueue: 0,
    queueSeries: [],
    itemsDemanded: byGroup(0),
    itemsSold: byGroup(0),
    itemsPrepared: byGroup(0),
    itemsWasted: byGroup(0),
    revenueIncGst: 0,
    staffHours: byRole(0),
    utilisation: byRole(0),
    staffing: byRole(0),
    ...overrides,
  };
}

function summary(overrides: Partial<MetricsSummary>): MetricsSummary {
  const base = Object.fromEntries(METRIC_KEYS.map((key) => [key, 0])) as MetricsSummary;
  return { ...base, ...overrides };
}

describe("customersPerDay", () => {
  it("divides a weekday cell's weekly totals by the five days it stands for", () => {
    const cells = [
      cell({ dayType: "weekday", daypart: "morning", days: 5, served: 500, lost: 50 }),
      cell({ dayType: "weekday", daypart: "lunch", days: 5, served: 250, lost: 25 }),
    ];
    expect(customersPerDay(cells, "weekday")).toEqual({ served: 150, lost: 15 });
  });

  it("leaves a Saturday cell alone, so one Saturday sits beside one weekday", () => {
    const cells = [cell({ dayType: "saturday", days: 1, served: 180, lost: 20 })];
    expect(customersPerDay(cells, "saturday")).toEqual({ served: 180, lost: 20 });
  });

  it("reports zero rather than dividing by nothing when a day type is absent", () => {
    expect(customersPerDay([], "sunday")).toEqual({ served: 0, lost: 0 });
  });
});

describe("waitInCell and wastedItems", () => {
  const cells = [
    cell({ dayType: "saturday", daypart: "lunch", days: 1, avgWaitMinutes: 8.1 }),
    cell({ dayType: "weekday", daypart: "lunch", days: 5, itemsWasted: byGroup(12) }),
  ];

  it("reads the wait of one cell without averaging anything", () => {
    expect(waitInCell(cells, "saturday", "lunch")).toBe(8.1);
  });

  it("has no answer for a cell the run did not produce", () => {
    expect(waitInCell(cells, "sunday", "morning")).toBeNull();
  });

  // The engine writes avgWaitMinutes: 0 for any cell nobody was served in, so a
  // shut day would otherwise draw three perfect zero-minute bars and closing a
  // day would read as the biggest service win on the chart.
  it("refuses to read a closed cell as a zero-minute wait", () => {
    const closed = [
      cell({ dayType: "sunday", daypart: "lunch", days: 1, hoursOpen: 0, avgWaitMinutes: 0 }),
    ];
    expect(waitInCell(closed, "sunday", "lunch")).toBeNull();
  });

  it("still reports a genuine zero from a cell that traded", () => {
    const quiet = [
      cell({ dayType: "sunday", daypart: "lunch", days: 1, hoursOpen: 3, avgWaitMinutes: 0 }),
    ];
    expect(waitInCell(quiet, "sunday", "lunch")).toBe(0);
  });

  it("calls a day closed only when all three dayparts are shut", () => {
    const shut = DAYPARTS.map((daypart) =>
      cell({ dayType: "sunday", daypart, days: 1, hoursOpen: 0 }),
    );
    expect(isDayClosed(shut, "sunday")).toBe(true);
    expect(isDayClosed(shut, "saturday")).toBe(false); // absent, not closed
    expect(
      isDayClosed(
        [...shut.slice(1), cell({ dayType: "sunday", daypart: "morning", days: 1, hoursOpen: 2 })],
        "sunday",
      ),
    ).toBe(false);
  });

  it("sums waste across the week's cells", () => {
    expect(wastedItems(cells, "food")).toBe(12);
  });
});

describe("waitCeiling", () => {
  it("clears the tallest bar and the owner's limit, whichever is higher", () => {
    const cells = [[cell({ avgWaitMinutes: 3.2 })], [cell({ avgWaitMinutes: 6.4 })]];
    expect(waitCeiling(cells, 5)).toBe(7);
    expect(waitCeiling(cells, 12)).toBe(12.5);
  });

  it("never collapses to zero when every wait is zero", () => {
    expect(waitCeiling([[cell({})]], undefined)).toBe(1);
  });
});

describe("the table's metric groups", () => {
  it("covers every MetricsSummary key exactly once", () => {
    const listed = METRIC_GROUPS.flatMap((group) => group.metrics);
    expect([...listed].sort()).toEqual([...METRIC_KEYS].sort());
    expect(new Set(listed).size).toBe(listed.length);
  });

  it("draws only money lines in the profit and loss chart", () => {
    for (const metric of PROFIT_AND_LOSS_METRICS) {
      expect(METRIC_LABELS[metric].format).toBe("aud");
    }
  });
});

describe("ratio metrics with no denominator", () => {
  const emptyWeek = summary({ revenueExGst: 0, operatingMarginPercent: 0, staffHours: 0 });

  it("is not treated as a measurement", () => {
    expect(isMeasured(emptyWeek, "operatingMarginPercent")).toBe(false);
    expect(isMeasured(emptyWeek, "utilisationBarista")).toBe(false);
  });

  it("renders an em dash rather than a confident zero", () => {
    expect(metricText(emptyWeek, "operatingMarginPercent")).toBe("—");
  });

  it("still reports a real ratio once the denominator exists", () => {
    const trading = summary({ revenueExGst: 25730, operatingMarginPercent: 5.1 });
    expect(isMeasured(trading, "operatingMarginPercent")).toBe(true);
    expect(metricText(trading, "operatingMarginPercent")).toBe("5.1%");
  });
});

describe("delta units", () => {
  it("speaks a 0-1 utilisation in percentage points", () => {
    expect(displayScale("utilisationBarista")).toBe(100);
    expect(deltaUnitFor("utilisationBarista")).toBe("points");
  });

  it("leaves a metric already expressed 0-100 alone", () => {
    expect(displayScale("operatingMarginPercent")).toBe(1);
    expect(deltaUnitFor("operatingMarginPercent")).toBe("points");
  });

  it("keeps money in dollars and waits in minutes", () => {
    expect(deltaUnitFor("operatingProfit")).toBe("aud");
    expect(deltaUnitFor("avgWaitMinutes")).toBe("minutes");
    expect(displayScale("operatingProfit")).toBe(1);
  });
});

describe("the chart palette", () => {
  // Charts paint through SVG presentation attributes, where `var(--marigold)`
  // does not resolve, so the hex is duplicated here. This is the guard that the
  // duplicate never drifts from the tokens it copies.
  const css = readFileSync(join(process.cwd(), "src/app/globals.css"), "utf8");

  function declaredValue(token: string): string | undefined {
    const match = new RegExp(`${token}\\s*:\\s*(#[0-9a-fA-F]{3,8})\\s*;`).exec(css);
    return match?.[1].toLowerCase();
  }

  it("matches every token declared in globals.css", () => {
    for (const [name, token] of Object.entries(PALETTE_TOKENS)) {
      expect(declaredValue(token), `${token} in globals.css`).toBe(
        PALETTE[name as keyof typeof PALETTE],
      );
    }
  });

  it("gives the reference char and the proposed scenario marigold", () => {
    expect(REFERENCE_STYLE.fill).toBe(PALETTE.char);
    expect(CANDIDATE_STYLES[0].fill).toBe(PALETTE.marigold);
  });

  it("uses marigold exactly once, and no blue, green or red anywhere", () => {
    const fills = [REFERENCE_STYLE, ...CANDIDATE_STYLES].map((style) => style.fill);
    expect(fills.filter((fill) => fill === PALETTE.marigold)).toHaveLength(1);
    const allowed = new Set<string>(Object.values(PALETTE));
    for (const style of [REFERENCE_STYLE, ...CANDIDATE_STYLES]) {
      expect(allowed.has(style.fill)).toBe(true);
      expect(style.stroke).toBe(PALETTE.ink);
    }
  });

  it("has a distinct style for every candidate the operation allows", () => {
    const signatures = CANDIDATE_STYLES.map((style) => `${style.fill}|${style.dash ?? ""}`);
    expect(new Set(signatures).size).toBe(CANDIDATE_STYLES.length);
    expect(CANDIDATE_STYLES.length).toBeGreaterThanOrEqual(6);
  });
});

describe("delta chips beside rounded figures", () => {
  function seriesWith(metric: MetricKey, reference: number, candidate: number): ComparisonSeries {
    const delta: MetricDelta = {
      metric,
      label: METRIC_LABELS[metric].label,
      unit: METRIC_LABELS[metric].unit,
      reference,
      candidate,
      delta: candidate - reference,
      deltaPercent: null,
      direction: "better",
      sentence: "",
    };
    // Only `deltas` is read; the rest of the series is another surface's business.
    return { deltas: new Map([[metric, delta]]) } as unknown as ComparisonSeries;
  }

  it("is the difference between the two numbers the table prints", () => {
    const series = seriesWith("customersServed", 2254.4, 2250.9);
    expect(metricText(summary({ customersServed: 2254.4 }), "customersServed")).toBe("2,254");
    expect(metricText(summary({ customersServed: 2250.9 }), "customersServed")).toBe("2,251");
    expect(metricDeltaValue(series, "customersServed")).toBe(-3);
  });

  it("keeps a 0-1 utilisation in whole percentage points", () => {
    expect(metricDeltaValue(seriesWith("utilisationBarista", 0.604, 0.638), "utilisationBarista"))
      .toBe(4);
  });

  it("is zero for a metric the comparison did not measure", () => {
    expect(metricDeltaValue(seriesWith("customersServed", 1, 2), "operatingProfit")).toBe(0);
  });
});

describe("comparisonResultsReady", () => {
  const NOW = "2026-09-02T09:00:00.000Z";
  const ctx: OperationContext = { now: NOW, idGen: () => "id-1", source: "ui" };

  it("waits for a scenario whose week has not been simulated yet", () => {
    const state = createInitialState(NOW);
    expect(comparisonResultsReady(state, ["draft", "baseline"])).toBe(false);

    const run = runSimulation(state, { scenarioId: "draft", runs: 1 }, ctx).state;
    expect(comparisonResultsReady(run, ["draft"])).toBe(true);
    expect(comparisonResultsReady(run, ["draft", "baseline"])).toBe(false);

    // A moved lever makes the cached result stale, so the panel waits again
    // rather than letting the comparison run the engine mid-render.
    const moved = setParameters(run, { patch: { prices: { coffee: 6 } } }, ctx).state;
    expect(comparisonResultsReady(moved, ["draft"])).toBe(false);
  });

  it("does not wait for an id nothing resolves to", () => {
    // There is no week coming for a deleted scenario; the operation reports it.
    expect(comparisonResultsReady(createInitialState(NOW), ["ghost"])).toBe(true);
  });
});
