/**
 * Does the engine behave like a café, and can it explain itself?
 *
 * `calibration.test.ts` checks that the sample café lands in a believable place.
 * This file is the independent lens: it re-derives the plausibility bands from
 * the brief, then pushes one lever at a time and checks not only the *direction*
 * of the answer but that its *magnitude* can be reconstructed from the model's
 * own inputs — hours × loaded rate, elasticity × price move, the day's own
 * contribution. A number nobody can rebuild is a number nobody should trust.
 *
 * Set `PRINT_REALISM=1` to dump every scenario's headline figures.
 */

import { describe, expect, it } from "vitest";

import { formatMetricValue } from "./explain";
import {
  DAYPARTS,
  DAY_TYPES,
  METRIC_LABELS,
  PRODUCT_GROUPS,
  SAMPLE_BASELINE_PARAMETERS,
  SAMPLE_CAFE,
  STAFF_ROLES,
  UTILISATION_METRIC_BY_ROLE,
} from "../model";
import type {
  CellMetrics,
  DayType,
  Daypart,
  MetricDelta,
  MetricsSummary,
  ScenarioParameters,
  SimulationResult,
} from "../model";
import { HEADLINE_METRIC_KEYS, cloneParameters, runSimulation } from "./aggregate";
import { defaultEngineAssumptions, labourForCell } from "./costs";
import { arrivalPriceEffect, effectiveOpenHours, priceIndex } from "./demand";
import { describeDeltas, describeSummary, tradeoffSentences } from "./explain";

const RUNS = 30;
const SEED = 42;
const FIXED_AT = "2026-09-02T00:00:00.000Z";
const RATES = defaultEngineAssumptions();

function scenario(
  label: string,
  mutate: (params: ScenarioParameters) => void,
): SimulationResult {
  const params = cloneParameters(SAMPLE_BASELINE_PARAMETERS);
  mutate(params);
  return runSimulation(params, SAMPLE_CAFE, {
    runs: RUNS,
    seed: SEED,
    scenarioId: label,
    computedAt: FIXED_AT,
  });
}

const baseline = scenario("baseline", () => {});

/** Coffee 10% dearer. */
const dearerCoffee = scenario("coffee+10%", (params) => {
  params.prices.coffee = SAMPLE_BASELINE_PARAMETERS.prices.coffee * 1.1;
});

/** A second barista on the Saturday lunch rush. */
const extraSaturdayBarista = scenario("saturday-lunch-barista", (params) => {
  params.roster.saturday.lunch.barista += 1;
});

/** Prepare only 60% of forecast food. */
const leanFoodPrep = scenario("food-prep-0.6", (params) => {
  params.prep.food = 0.6;
});

/** Sunday shut. */
const sundayClosed = scenario("sunday-closed", (params) => {
  params.hours.sunday.open = false;
});

/** Doors open an hour later, Monday to Friday. */
const laterWeekdayOpen = scenario("weekday-open-7:30", (params) => {
  params.hours.weekday.openAt = SAMPLE_BASELINE_PARAMETERS.hours.weekday.openAt + 1;
});

const ALL: readonly SimulationResult[] = [
  baseline,
  dearerCoffee,
  extraSaturdayBarista,
  leanFoodPrep,
  sundayClosed,
  laterWeekdayOpen,
];

/* ------------------------------------------------------------------ *
 * Small helpers
 * ------------------------------------------------------------------ */

function cellOf(result: SimulationResult, dayType: DayType, daypart: Daypart): CellMetrics {
  const found = result.meanCells.find(
    (cell) => cell.dayType === dayType && cell.daypart === daypart,
  );
  if (!found) throw new Error(`no ${dayType}/${daypart} cell in ${result.scenarioId}`);
  return found;
}

function cellsOfDay(result: SimulationResult, dayType: DayType): CellMetrics[] {
  return result.meanCells.filter((cell) => cell.dayType === dayType);
}

/** Weekly labour cost the model would charge for one cell, rebuilt from the award. */
function labourCostOfCell(cell: CellMetrics, dayType: DayType): number {
  return STAFF_ROLES.reduce(
    (total, role) =>
      total +
      labourForCell(
        cell.staffing[role],
        cell.hoursOpen,
        cell.days,
        SAMPLE_CAFE.staff[role],
        dayType,
        RATES,
      ).total,
    0,
  );
}

function costOfSalesOfCells(cells: readonly CellMetrics[]): number {
  return cells.reduce(
    (total, cell) =>
      total +
      PRODUCT_GROUPS.reduce(
        (sum, group) =>
          sum + (cell.itemsSold[group] + cell.itemsWasted[group]) * SAMPLE_CAFE.costs.unitCost[group],
        0,
      ),
    0,
  );
}

function sumCells(cells: readonly CellMetrics[], pick: (cell: CellMetrics) => number): number {
  return cells.reduce((total, cell) => total + pick(cell), 0);
}

if (process.env.PRINT_REALISM) {
  const fix = (value: number, places = 1): string => value.toFixed(places);
  console.log(`\n--- realism sweep (${RUNS} runs, seed ${SEED}) ---`);
  for (const result of ALL) {
    const s = result.summary;
    console.log(
      `  ${result.scenarioId.padEnd(22)} rev ${fix(s.revenueExGst, 0).padStart(6)}` +
        ` profit ${fix(s.operatingProfit, 0).padStart(6)} margin ${fix(s.operatingMarginPercent).padStart(5)}%` +
        ` labour ${fix(s.labourPercentOfRevenue).padStart(5)}% (${fix(s.staffHours, 0)}h)` +
        ` arrivals ${fix(s.customersArrived, 0).padStart(5)} lost ${fix(s.customersLostPercent).padStart(5)}%` +
        ` wait ${fix(s.avgWaitMinutes)} waste ${fix(s.wastePercentOfCostOfSales)}%`,
    );
  }
  console.log("\n  baseline, in words:");
  for (const sentence of describeSummary(baseline.summary)) console.log(`    ${sentence}`);
  console.log("\n  coffee +10%, in words:");
  const deltas = describeDeltas(baseline.summary, dearerCoffee.summary);
  // `tradeoffSentences` does not filter for itself, so feed it the headline set —
  // the whole delta list lets a trivially-derived metric win the "but" clause.
  const headline = deltas.filter((d) => HEADLINE_METRIC_KEYS.includes(d.metric));
  for (const delta of headline) console.log(`    ${delta.sentence}`);
  for (const sentence of tradeoffSentences(headline, dearerCoffee.violations)) {
    console.log(`    ${sentence}`);
  }
}

/* ------------------------------------------------------------------ *
 * 1. The baseline sits inside the bands a real café lives in
 * ------------------------------------------------------------------ */

describe("baseline plausibility bands", () => {
  const s = baseline.summary;

  it("produces only finite numbers, in every scenario", () => {
    for (const result of ALL) {
      for (const [key, value] of Object.entries(result.summary)) {
        expect(Number.isFinite(value), `${result.scenarioId}.${key}`).toBe(true);
      }
      expect(result.violations.filter((v) => v.severity === "hard"), result.scenarioId).toEqual([]);
    }
  });

  it("spends 30–45% of ex-GST revenue on labour", () => {
    expect(s.labourPercentOfRevenue).toBeGreaterThanOrEqual(30);
    expect(s.labourPercentOfRevenue).toBeLessThanOrEqual(45);
  });

  it("earns an operating margin between −5% and 15%", () => {
    expect(s.operatingMarginPercent).toBeGreaterThanOrEqual(-5);
    expect(s.operatingMarginPercent).toBeLessThanOrEqual(15);
  });

  it("makes the average customer wait 1–8 minutes", () => {
    expect(s.avgWaitMinutes).toBeGreaterThanOrEqual(1);
    expect(s.avgWaitMinutes).toBeLessThanOrEqual(8);
  });

  it("loses 1–15% of the people who walk up", () => {
    expect(s.customersLostPercent).toBeGreaterThanOrEqual(1);
    expect(s.customersLostPercent).toBeLessThanOrEqual(15);
  });

  it("wastes 1–12% of cost of sales", () => {
    expect(s.wastePercentOfCostOfSales).toBeGreaterThanOrEqual(1);
    expect(s.wastePercentOfCostOfSales).toBeLessThanOrEqual(12);
  });

  it("keeps every role between 30% and 98% busy", () => {
    for (const role of STAFF_ROLES) {
      const utilisation = s[UTILISATION_METRIC_BY_ROLE[role]];
      expect(utilisation, role).toBeGreaterThanOrEqual(0.3);
      expect(utilisation, role).toBeLessThanOrEqual(0.98);
    }
  });

  it("takes AUD 10,000–30,000 ex GST in a week", () => {
    expect(s.revenueExGst).toBeGreaterThanOrEqual(10_000);
    expect(s.revenueExGst).toBeLessThanOrEqual(30_000);
  });

  it("adds up: revenue − cost of sales − labour − overheads = operating profit", () => {
    const rebuilt = s.revenueExGst - s.costOfSales - s.labourCost - s.overheads;
    expect(rebuilt).toBeCloseTo(s.operatingProfit, 6);
  });
});

/* ------------------------------------------------------------------ *
 * 2a. Coffee price +10%
 * ------------------------------------------------------------------ */

describe("(a) coffee price +10%", () => {
  const before = baseline.summary;
  const after = dearerCoffee.summary;

  it("moves the price index only by coffee's share of the basket", () => {
    const index = priceIndex(dearerCoffee.params.prices, SAMPLE_CAFE.demand);
    // Coffee is 43% of the reference basket's spend, so a 10% coffee rise is a
    // ~4.3% rise in the menu the footfall model actually sees.
    const coffeeShareOfSpend =
      (SAMPLE_CAFE.demand.attachRates.coffee * SAMPLE_CAFE.demand.referencePrices.coffee) /
      PRODUCT_GROUPS.reduce(
        (total, group) =>
          total + SAMPLE_CAFE.demand.attachRates[group] * SAMPLE_CAFE.demand.referencePrices[group],
        0,
      );
    expect(index - 1).toBeCloseTo(0.1 * coffeeShareOfSpend, 6);
  });

  it("loses arrivals at roughly the blended elasticity, not the headline 10%", () => {
    const predicted =
      arrivalPriceEffect(dearerCoffee.params.prices, SAMPLE_CAFE.demand) /
      arrivalPriceEffect(SAMPLE_BASELINE_PARAMETERS.prices, SAMPLE_CAFE.demand);
    const observed = after.customersArrived / before.customersArrived;

    // The hand calculation an owner would do: elasticity × price-index move.
    const blended = SAMPLE_CAFE.demand.arrivalPriceElasticity * (priceIndex(
      dearerCoffee.params.prices,
      SAMPLE_CAFE.demand,
    ) - 1);
    expect(predicted - 1).toBeGreaterThan(blended * 1.2);
    expect(predicted - 1).toBeLessThan(blended * 0.8);

    expect(observed).toBeLessThan(1);
    // Loose band: Poisson noise over 30 seeded weeks is a few tenths of a percent.
    expect(Math.abs(observed - predicted), `observed ${observed} vs predicted ${predicted}`)
      .toBeLessThan(0.01);
    // And nothing like the full 10% — that would mean footfall elasticity was
    // being applied to the coffee price rather than to the menu.
    expect(observed).toBeGreaterThan(0.95);
  });

  it("takes more per customer even though fewer coffees are sold", () => {
    const perCustomerBefore = before.revenueIncGst / before.customersServed;
    const perCustomerAfter = after.revenueIncGst / after.customersServed;
    expect(perCustomerAfter).toBeGreaterThan(perCustomerBefore);

    const lift = perCustomerAfter / perCustomerBefore - 1;
    // Coffee attach falls by 1.1^−0.35 ≈ 3.4%, so the net spend lift is a few
    // percent, never the full 10%.
    expect(lift).toBeGreaterThan(0.005);
    expect(lift).toBeLessThan(0.06);

    const coffeeSoldBefore = sumCells(baseline.meanCells, (c) => c.itemsSold.coffee);
    const coffeeSoldAfter = sumCells(dearerCoffee.meanCells, (c) => c.itemsSold.coffee);
    expect(coffeeSoldAfter).toBeLessThan(coffeeSoldBefore);
  });
});

/* ------------------------------------------------------------------ *
 * 2b. One more barista at Saturday lunch
 * ------------------------------------------------------------------ */

describe("(b) an extra barista at Saturday lunch", () => {
  const before = cellOf(baseline, "saturday", "lunch");
  const after = cellOf(extraSaturdayBarista, "saturday", "lunch");

  it("shortens the Saturday lunch queue", () => {
    expect(after.avgWaitMinutes).toBeLessThan(before.avgWaitMinutes);
    expect(after.served).toBeGreaterThan(before.served);
    expect(after.lost).toBeLessThan(before.lost);
  });

  it("charges exactly the extra hours at the Saturday casual loaded rate", () => {
    const expected = labourForCell(
      1,
      before.hoursOpen,
      before.days,
      SAMPLE_CAFE.staff.barista,
      "saturday",
      RATES,
    );
    const hoursDelta = extraSaturdayBarista.summary.staffHours - baseline.summary.staffHours;
    const costDelta = extraSaturdayBarista.summary.labourCost - baseline.summary.labourCost;

    expect(hoursDelta).toBeCloseTo(expected.hours, 6);
    expect(costDelta).toBeCloseTo(expected.total, 6);

    // Sanity on the loaded rate itself: base award plus Saturday casual penalty
    // plus super and on-costs lands well above the base rate but under double it.
    const loadedRate = expected.total / expected.hours;
    expect(loadedRate).toBeGreaterThan(SAMPLE_CAFE.staff.barista.baseHourlyRate * 1.3);
    expect(loadedRate).toBeLessThan(SAMPLE_CAFE.staff.barista.baseHourlyRate * 2.2);
  });

  it("only touches Saturday lunch — every other cell's roster is unchanged", () => {
    for (const dayType of DAY_TYPES) {
      for (const daypart of DAYPARTS) {
        if (dayType === "saturday" && daypart === "lunch") continue;
        const a = cellOf(baseline, dayType, daypart);
        const b = cellOf(extraSaturdayBarista, dayType, daypart);
        for (const role of STAFF_ROLES) {
          expect(b.staffing[role], `${dayType}/${daypart}/${role}`).toBe(a.staffing[role]);
          expect(b.staffHours[role], `${dayType}/${daypart}/${role}`).toBeCloseTo(
            a.staffHours[role],
            6,
          );
        }
      }
    }
  });
});

/* ------------------------------------------------------------------ *
 * 2c. Lean food prep
 * ------------------------------------------------------------------ */

describe("(c) food prep dropped to 0.6 of forecast", () => {
  const wasteBefore = sumCells(baseline.meanCells, (c) => c.itemsWasted.food);
  const wasteAfter = sumCells(leanFoodPrep.meanCells, (c) => c.itemsWasted.food);
  const soldBefore = sumCells(baseline.meanCells, (c) => c.itemsSold.food);
  const soldAfter = sumCells(leanFoodPrep.meanCells, (c) => c.itemsSold.food);
  const unmetBefore = sumCells(baseline.meanCells, (c) => c.itemsDemanded.food - c.itemsSold.food);
  const unmetAfter = sumCells(leanFoodPrep.meanCells, (c) => c.itemsDemanded.food - c.itemsSold.food);

  it("throws out far less food", () => {
    expect(wasteAfter).toBeLessThan(wasteBefore);
    expect(leanFoodPrep.summary.wasteCost).toBeLessThan(baseline.summary.wasteCost);
    expect(leanFoodPrep.summary.wastePercentOfCostOfSales).toBeLessThan(
      baseline.summary.wastePercentOfCostOfSales,
    );
  });

  it("sells less food, and the shortfall shows up as unmet demand", () => {
    expect(soldAfter).toBeLessThan(soldBefore);
    expect(unmetAfter).toBeGreaterThan(unmetBefore);
    // Every food item no longer sold is an item the customer asked for and did
    // not get: the two sides must move together.
    expect(unmetAfter - unmetBefore).toBeGreaterThan((soldBefore - soldAfter) * 0.7);
  });

  it("prepares roughly 0.6/1.05 of what it prepared before", () => {
    const preparedBefore = sumCells(baseline.meanCells, (c) => c.itemsPrepared.food);
    const preparedAfter = sumCells(leanFoodPrep.meanCells, (c) => c.itemsPrepared.food);
    const ratio = preparedAfter / preparedBefore;
    const expected = 0.6 / SAMPLE_BASELINE_PARAMETERS.prep.food;
    // Prep is capped by roster throughput in some cells, so the ratio can only
    // be at or above the naive one — never below it.
    expect(ratio).toBeGreaterThan(expected - 0.02);
    expect(ratio).toBeLessThan(expected + 0.2);
  });
});

/* ------------------------------------------------------------------ *
 * 2d. Sunday closed
 * ------------------------------------------------------------------ */

describe("(d) closing on Sunday", () => {
  it("zeroes Sunday's arrivals, revenue and labour, and nothing else's", () => {
    for (const cell of cellsOfDay(sundayClosed, "sunday")) {
      expect(cell.arrivals).toBe(0);
      expect(cell.served).toBe(0);
      expect(cell.lost).toBe(0);
      expect(cell.revenueIncGst).toBe(0);
      expect(cell.hoursOpen).toBe(0);
      for (const role of STAFF_ROLES) {
        expect(cell.staffHours[role], role).toBe(0);
        expect(cell.utilisation[role], role).toBe(0);
      }
    }
    for (const dayType of ["weekday", "saturday"] as const) {
      expect(sumCells(cellsOfDay(sundayClosed, dayType), (c) => c.arrivals)).toBeCloseTo(
        sumCells(cellsOfDay(baseline, dayType), (c) => c.arrivals),
        6,
      );
    }
  });

  it("changes profit by exactly the Sunday contribution it gave up", () => {
    const sunday = cellsOfDay(baseline, "sunday");
    const revenueIncGst = sumCells(sunday, (c) => c.revenueIncGst);
    const revenueExGst = revenueIncGst / (1 + RATES.gstRate);
    const costOfSales = costOfSalesOfCells(sunday);
    const labour = sunday.reduce((total, cell) => total + labourCostOfCell(cell, "sunday"), 0);
    const cardFees =
      (revenueIncGst * SAMPLE_CAFE.costs.cardShareOfSales * SAMPLE_CAFE.costs.cardFeePercent) / 100;
    const contribution = revenueExGst - costOfSales - labour - cardFees;

    const profitDelta = sundayClosed.summary.operatingProfit - baseline.summary.operatingProfit;
    expect(profitDelta, `expected −${contribution.toFixed(2)}`).toBeCloseTo(-contribution, 2);

    // The rebuilt Sunday must itself be a believable day, or the check above is
    // only proving the engine is self-consistent about a nonsense number.
    expect(revenueIncGst).toBeGreaterThan(1_000);
    expect(labour / revenueExGst).toBeGreaterThan(0.3);
    expect(labour / revenueExGst).toBeLessThan(0.8);
  });

  it("keeps the fixed overheads — closing does not save the rent", () => {
    const fixedBefore = baseline.summary.overheads;
    const fixedAfter = sundayClosed.summary.overheads;
    const cardSaved =
      ((baseline.summary.revenueIncGst - sundayClosed.summary.revenueIncGst) *
        SAMPLE_CAFE.costs.cardShareOfSales *
        SAMPLE_CAFE.costs.cardFeePercent) /
      100;
    expect(fixedBefore - fixedAfter).toBeCloseTo(cardSaved, 6);
  });
});

/* ------------------------------------------------------------------ *
 * 2e. Opening an hour later on weekdays
 * ------------------------------------------------------------------ */

describe("(e) weekdays open an hour later", () => {
  it("loses weekday morning arrivals in proportion to the trade actually forgone", () => {
    const before = cellOf(baseline, "weekday", "morning");
    const after = cellOf(laterWeekdayOpen, "weekday", "morning");
    expect(after.arrivals).toBeLessThan(before.arrivals);
    expect(after.hoursOpen).toBeCloseTo(before.hoursOpen - 1, 6);

    // The hour lost is a ramped opening hour, so it is worth less than an
    // average hour — `effectiveOpenHours` is what the demand model actually
    // integrates, and arrivals should track it.
    const predicted =
      effectiveOpenHours(
        laterWeekdayOpen.params.hours.weekday,
        "morning",
        SAMPLE_CAFE.demand.hoursRampMinutes,
      ) /
      effectiveOpenHours(
        SAMPLE_BASELINE_PARAMETERS.hours.weekday,
        "morning",
        SAMPLE_CAFE.demand.hoursRampMinutes,
      );
    const observed = after.arrivals / before.arrivals;
    expect(Math.abs(observed - predicted), `observed ${observed} vs predicted ${predicted}`)
      .toBeLessThan(0.03);
  });

  it("cuts exactly one rostered hour per weekday for everyone on the morning shift", () => {
    const morning = cellOf(baseline, "weekday", "morning");
    const headcount = STAFF_ROLES.reduce((total, role) => total + morning.staffing[role], 0);
    const expectedHours = headcount * 1 * morning.days;
    const expectedCost = STAFF_ROLES.reduce(
      (total, role) =>
        total +
        labourForCell(morning.staffing[role], 1, morning.days, SAMPLE_CAFE.staff[role], "weekday", RATES)
          .total,
      0,
    );

    expect(baseline.summary.staffHours - laterWeekdayOpen.summary.staffHours).toBeCloseTo(
      expectedHours,
      6,
    );
    expect(baseline.summary.labourCost - laterWeekdayOpen.summary.labourCost).toBeCloseTo(
      expectedCost,
      6,
    );
    expect(laterWeekdayOpen.summary.labourCost).toBeLessThan(baseline.summary.labourCost);
  });
});

/* ------------------------------------------------------------------ *
 * 3. The words must match the numbers
 * ------------------------------------------------------------------ */

const FORBIDDEN = /(NaN|Infinity|undefined|null|\[object)/;

function checkProse(sentence: string, context: string): void {
  expect(sentence.length, context).toBeGreaterThan(10);
  // A sentence may legitimately open on a numeral ("90th percentile wait ...").
  expect(sentence, context).toMatch(/^[A-Z0-9“"]/);
  expect(sentence.trimEnd(), context).toMatch(/[.!]$/);
  expect(sentence, context).not.toMatch(FORBIDDEN);
  expect(sentence, context).not.toMatch(/ {2}/);
  expect(sentence, context).not.toMatch(/\s+[.,]/);
  expect(sentence, context).toMatch(/\d/);
}

describe("explain.ts — baseline prose", () => {
  const sentences = describeSummary(baseline.summary);

  it("is grammatical and free of placeholder values", () => {
    expect(sentences.length).toBeGreaterThan(3);
    for (const [index, sentence] of sentences.entries()) checkProse(sentence, `sentence ${index}`);
  });

  it("carries units on every figure it quotes", () => {
    const joined = sentences.join(" ");
    expect(joined).toContain("$");
    expect(joined).toContain("%");
    expect(joined).toContain("min");
  });

  it("does not contradict the metrics it describes", () => {
    const joined = sentences.join(" ");
    const s = baseline.summary;
    expect(joined).toContain(formatMetricValue(s.revenueExGst, "aud"));
    expect(joined).toContain(formatMetricValue(s.labourCost, "aud"));
    expect(joined).toContain(formatMetricValue(s.customersLostPercent, "percent"));
    expect(joined).toContain(formatMetricValue(s.avgWaitMinutes, "minutes"));
    expect(joined).toContain(formatMetricValue(s.wasteCost, "aud"));
    // The profit sentence must pick the verb that matches the sign.
    expect(joined).toContain(s.operatingProfit >= 0 ? "keeps" : "loses");
    expect(joined).not.toContain(s.operatingProfit >= 0 ? "café loses" : "café keeps");
  });
});

describe("explain.ts — coffee +10% deltas", () => {
  const deltas = describeDeltas(baseline.summary, dearerCoffee.summary);
  const headline = deltas.filter((delta) => HEADLINE_METRIC_KEYS.includes(delta.metric));

  function scaleOf(delta: MetricDelta): number {
    return METRIC_LABELS[delta.metric].format === "ratio" ? 100 : 1;
  }

  it("describes every metric, grammatically", () => {
    expect(deltas.length).toBeGreaterThan(20);
    for (const delta of deltas) checkProse(delta.sentence, delta.metric);
  });

  it("never says a number rose when it fell", () => {
    for (const delta of deltas) {
      const displayed = delta.delta * scaleOf(delta);
      if (delta.sentence.includes(" rises by ")) {
        expect(displayed, delta.metric).toBeGreaterThan(0);
      } else if (delta.sentence.includes(" falls by ")) {
        expect(displayed, delta.metric).toBeLessThan(0);
      } else {
        expect(delta.sentence, delta.metric).toContain("is unchanged at");
        expect(delta.direction, delta.metric).toBe("same");
      }
    }
  });

  it("quotes the candidate value it is describing, with the right unit", () => {
    for (const delta of deltas) {
      const format = METRIC_LABELS[delta.metric].format;
      expect(delta.sentence, delta.metric).toContain(formatMetricValue(delta.candidate, format));
      expect(delta.unit, delta.metric).toBe(METRIC_LABELS[delta.metric].unit);
    }
  });

  it("labels better and worse the way the owner would", () => {
    const profit = deltas.find((d) => d.metric === "operatingProfit");
    const lost = deltas.find((d) => d.metric === "customersLostPercent");
    if (!profit || !lost) throw new Error("missing headline deltas");
    expect(profit.direction).toBe(profit.delta > 0 ? "better" : profit.delta < 0 ? "worse" : "same");
    // Fewer arrivals at a higher price: revenue per head is up, footfall is down.
    expect(dearerCoffee.summary.customersArrived).toBeLessThan(baseline.summary.customersArrived);
    const arrivals = deltas.find((d) => d.metric === "customersArrived");
    expect(arrivals?.direction).toBe("worse");
  });

  it("writes a trade-off sentence that names a gain and a cost", () => {
    const sentences = tradeoffSentences(headline, dearerCoffee.violations);
    expect(sentences.length).toBeGreaterThan(0);
    for (const [index, sentence] of sentences.entries()) checkProse(sentence, `tradeoff ${index}`);
    const moved = headline.filter((delta) => delta.direction !== "same");
    const hasBetter = moved.some((delta) => delta.direction === "better");
    const hasWorse = moved.some((delta) => delta.direction === "worse");
    if (hasBetter && hasWorse) expect(sentences[0]).toContain(" but ");
  });
});

/* ------------------------------------------------------------------ *
 * 4. Reproducibility — the whole point of seeding
 * ------------------------------------------------------------------ */

describe("seeded reproducibility", () => {
  it("gives byte-identical summaries for the same seed and runs", () => {
    const repeat = runSimulation(SAMPLE_BASELINE_PARAMETERS, SAMPLE_CAFE, {
      runs: RUNS,
      seed: SEED,
      scenarioId: "baseline",
      computedAt: FIXED_AT,
    });
    expect(repeat.summary as MetricsSummary).toEqual(baseline.summary);
    expect(repeat.meanCells).toEqual(baseline.meanCells);
  });
});

/* ------------------------------------------------------------------ *
 * 5. The headline and the café view must be the same café
 *
 * Stage 3 draws the WeekBoard from `meanCells` and the tiles from `summary`.
 * If those two disagree the owner sees a café whose days do not add up to its
 * week, so the reconciliation is checked here rather than left to the eye.
 * ------------------------------------------------------------------ */

describe("cells reconcile to the summary", () => {
  const s = baseline.summary;

  it("adds the same customers, dollars and hours as the headline", () => {
    expect(sumCells(baseline.meanCells, (c) => c.arrivals)).toBeCloseTo(s.customersArrived, 6);
    expect(sumCells(baseline.meanCells, (c) => c.served)).toBeCloseTo(s.customersServed, 6);
    expect(sumCells(baseline.meanCells, (c) => c.revenueIncGst)).toBeCloseTo(s.revenueIncGst, 6);
    expect(
      sumCells(baseline.meanCells, (c) =>
        STAFF_ROLES.reduce((total, role) => total + c.staffHours[role], 0),
      ),
    ).toBeCloseTo(s.staffHours, 6);
  });

  it("reports a lost share that a reader can rebuild from arrivals and served", () => {
    // `customersLostPercent` is the mean of each run's own share, which is not
    // the same number as (mean arrivals − mean served) / mean arrivals. The gap
    // is Jensen's, not a bug, but it has to stay small enough that a tile
    // reading "2,446 in, 2,266 served, 7.2% lost" is not visibly wrong.
    const rebuilt = ((s.customersArrived - s.customersServed) / s.customersArrived) * 100;
    expect(Math.abs(rebuilt - s.customersLostPercent), `${rebuilt} vs ${s.customersLostPercent}`)
      .toBeLessThan(0.5);
  });
});

/* ------------------------------------------------------------------ *
 * 6. A week is noisy; a *comparison* must not be
 *
 * Weekly profit swings enormously run to run — a thin margin sitting on top of
 * fixed overheads amplifies a 4% swing in revenue into an 80% swing in profit.
 * The engine survives that only because both scenarios are run on the same seed
 * sequence, so the noise cancels in the delta. These tests pin that down: if a
 * future change breaks the common random numbers, the direction of every
 * comparison in the UI becomes a coin toss and this file says so.
 * ------------------------------------------------------------------ */

describe("run-to-run spread", () => {
  it("is small in revenue and large in profit, as operating leverage implies", () => {
    const revenues = baseline.perRun.map((run) => run.revenueExGst);
    const profits = baseline.perRun.map((run) => run.operatingProfit);
    const mean = (xs: readonly number[]): number => xs.reduce((a, b) => a + b, 0) / xs.length;
    const sd = (xs: readonly number[]): number => {
      const m = mean(xs);
      return Math.sqrt(mean(xs.map((x) => (x - m) ** 2)));
    };

    const revenueCv = sd(revenues) / mean(revenues);
    expect(revenueCv).toBeGreaterThan(0.01);
    expect(revenueCv).toBeLessThan(0.1);

    // Profit noise is revenue noise times the contribution margin, so the two
    // are tied together — a profit spread that did not track revenue would mean
    // something other than demand was moving between runs.
    const contributionMargin =
      1 - (baseline.summary.costOfSales + baseline.summary.overheads * 0.05) /
        baseline.summary.revenueExGst;
    expect(sd(profits)).toBeGreaterThan(sd(revenues) * contributionMargin * 0.7);
    expect(sd(profits)).toBeLessThan(sd(revenues) * contributionMargin * 1.4);

    expect(baseline.p10.operatingProfit ?? NaN).toBeLessThan(baseline.summary.operatingProfit);
    expect(baseline.p90.operatingProfit ?? NaN).toBeGreaterThan(baseline.summary.operatingProfit);
  });
});

describe("comparisons survive a different base seed", () => {
  const CASES: readonly {
    label: string;
    mutate: (params: ScenarioParameters) => void;
    profitSign: -1 | 1;
  }[] = [
    {
      label: "coffee +10%",
      mutate: (p) => {
        p.prices.coffee = SAMPLE_BASELINE_PARAMETERS.prices.coffee * 1.1;
      },
      profitSign: 1,
    },
    {
      label: "extra Saturday lunch barista",
      mutate: (p) => {
        p.roster.saturday.lunch.barista += 1;
      },
      profitSign: -1,
    },
    {
      label: "food prep 0.6",
      mutate: (p) => {
        p.prep.food = 0.6;
      },
      profitSign: -1,
    },
    {
      label: "Sunday closed",
      mutate: (p) => {
        p.hours.sunday.open = false;
      },
      profitSign: -1,
    },
    {
      label: "weekdays open an hour later",
      mutate: (p) => {
        p.hours.weekday.openAt = SAMPLE_BASELINE_PARAMETERS.hours.weekday.openAt + 1;
      },
      profitSign: -1,
    },
  ];

  // A second, unrelated base seed. Every delta above must keep its sign.
  const OTHER_SEED = 907;

  it.each(CASES)("$label keeps its sign on another seed", ({ mutate, profitSign }) => {
    const other = (id: string, change: (p: ScenarioParameters) => void): SimulationResult => {
      const params = cloneParameters(SAMPLE_BASELINE_PARAMETERS);
      change(params);
      return runSimulation(params, SAMPLE_CAFE, {
        runs: RUNS,
        seed: OTHER_SEED,
        scenarioId: id,
        computedAt: FIXED_AT,
      });
    };
    const before = other("base", () => {});
    const after = other("candidate", mutate);
    const delta = after.summary.operatingProfit - before.summary.operatingProfit;
    expect(Math.sign(delta)).toBe(profitSign);
    // And the move must be worth more than the noise it is measured against:
    // a delta smaller than a few dollars is not a finding, it is a rounding.
    expect(Math.abs(delta)).toBeGreaterThan(5);
  });
});
