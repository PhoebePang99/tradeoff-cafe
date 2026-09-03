import { describe, expect, it } from "vitest";

import { EM_DASH } from "../format";
import {
  METRIC_KEYS,
  METRIC_LABELS,
  SAMPLE_BASELINE_PARAMETERS,
  SAMPLE_CAFE,
  SAMPLE_OWNER_CONSTRAINTS,
  setParameterValue,
} from "../model";
import type { ConstraintViolation, MetricsSummary } from "../model";
import { runSimulation } from "./aggregate";
import {
  deltaDisplay,
  describeDeltas,
  describeSummary,
  describeWorstCell,
  formatMetricValue,
  tradeoffSentences,
} from "./explain";
import { simulateWeek } from "./simulate";

const cafe = SAMPLE_CAFE;
const baseline = SAMPLE_BASELINE_PARAMETERS;

const reference = runSimulation(baseline, cafe, { runs: 12, seed: 5 }).summary;

/** A scenario that trades wait time for wage: strip the weekend afternoons. */
const leaner = (() => {
  let params = setParameterValue(baseline, "roster.weekday.afternoon.frontOfHouse", 1);
  params = setParameterValue(params, "roster.weekday.afternoon.kitchen", 0);
  params = setParameterValue(params, "roster.saturday.lunch.barista", 2);
  return runSimulation(params, cafe, { runs: 12, seed: 5 }).summary;
})();

describe("describing one week", () => {
  it("writes a sentence for every part of the profit and loss", () => {
    const sentences = describeSummary(reference);
    expect(sentences.length).toBeGreaterThanOrEqual(5);
    for (const sentence of sentences) {
      expect(sentence.endsWith(".")).toBe(true);
      expect(sentence).not.toMatch(/NaN|Infinity|undefined|\[object/);
    }
    expect(sentences.join(" ")).toMatch(/operating margin/i);
    expect(sentences.join(" ")).toMatch(/waits/i);
  });

  it("survives a week in which nothing happened", () => {
    const empty = Object.fromEntries(METRIC_KEYS.map((key) => [key, 0])) as MetricsSummary;
    for (const sentence of describeSummary(empty)) {
      expect(sentence).not.toMatch(/NaN|Infinity|undefined/);
    }
  });

  it("never quotes a ratio it does not have", () => {
    // Three toggles in the UI close every day: overheads still run, revenue is
    // nil, and `operatingMarginPercent` is 0 as a placeholder. Printing "an
    // operating margin of 0.0%" over a $5,240 loss is the one sentence the
    // interface cannot defend.
    const closed = setParameterValue(
      setParameterValue(
        setParameterValue(baseline, "hours.weekday.open", false),
        "hours.saturday.open",
        false,
      ),
      "hours.sunday.open",
      false,
    );
    const summary = runSimulation(closed, cafe, { runs: 2, seed: 3 }).summary;
    expect(summary.revenueExGst).toBe(0);
    expect(summary.operatingProfit).toBeLessThan(0);

    const prose = describeSummary(summary).join(" ");
    expect(prose).not.toMatch(/margin of/i);
    expect(prose).not.toMatch(/of revenue/i);
    expect(prose).toMatch(/no operating margin/i);
    expect(prose).toMatch(/loses/);
  });

  it("names the cell with the longest wait", () => {
    const run = simulateWeek(baseline, cafe, undefined, 1);
    const sentence = describeWorstCell(run);
    expect(sentence).toMatch(/longest average wait/i);
    expect(sentence).toMatch(/min/);
  });
});

describe("deltas", () => {
  it("covers every metric with a label, a unit and a direction", () => {
    const deltas = describeDeltas(reference, leaner);
    expect(deltas).toHaveLength(METRIC_KEYS.length);
    for (const delta of deltas) {
      expect(delta.label).toBe(METRIC_LABELS[delta.metric].label);
      expect(delta.unit).toBe(METRIC_LABELS[delta.metric].unit);
      expect(delta.delta).toBeCloseTo(delta.candidate - delta.reference, 10);
      expect(["better", "worse", "same"]).toContain(delta.direction);
      expect(delta.sentence).not.toMatch(/NaN|Infinity|undefined/);
      expect(delta.sentence.endsWith(".")).toBe(true);
    }
  });

  it("reads direction through betterWhen, not through the sign", () => {
    const deltas = describeDeltas(reference, leaner);
    const byMetric = new Map(deltas.map((d) => [d.metric, d]));

    const profit = byMetric.get("operatingProfit");
    expect(profit).toBeDefined();
    if (profit && profit.delta > 0) expect(profit.direction).toBe("better");

    // Labour share is better when it falls, so a fall must not read as "worse".
    const labour = byMetric.get("labourPercentOfRevenue");
    if (labour && labour.delta < -0.05) expect(labour.direction).toBe("better");
  });

  it("calls an unchanged metric the same, and gives no percentage against zero", () => {
    const deltas = describeDeltas(reference, reference);
    for (const delta of deltas) {
      expect(delta.direction).toBe("same");
      expect(delta.sentence).toMatch(/unchanged/);
      expect(deltaDisplay(delta)).toBe(EM_DASH);
    }

    const zeroed = Object.fromEntries(METRIC_KEYS.map((key) => [key, 0])) as MetricsSummary;
    for (const delta of describeDeltas(zeroed, reference)) {
      expect(delta.deltaPercent).toBeNull();
      expect(delta.sentence).not.toMatch(/Infinity/);
    }
  });

  it("reports a 0–1 ratio in percentage points", () => {
    const higher: MetricsSummary = { ...reference, utilisationBarista: reference.utilisationBarista + 0.1 };
    const delta = describeDeltas(reference, higher).find((d) => d.metric === "utilisationBarista");
    expect(delta?.delta).toBeCloseTo(0.1, 10);
    expect(delta?.sentence).toMatch(/10\.0 pts/);
    expect(formatMetricValue(0.62, "ratio")).toBe("62%");
  });
});

describe("trade-off sentences", () => {
  it("says what you gain and what it costs, in one sentence", () => {
    const sentences = tradeoffSentences(describeDeltas(reference, leaner));
    expect(sentences.length).toBeGreaterThan(0);
    expect(sentences[0]).toMatch(/ but | with nothing measurably /);
    for (const sentence of sentences) expect(sentence).not.toMatch(/NaN|Infinity|undefined/);
  });

  it("says so plainly when nothing moved", () => {
    expect(tradeoffSentences(describeDeltas(reference, reference))).toEqual([
      "Nothing measurable changes between these two scenarios.",
    ]);
  });

  it("never lets a scenario look like a clean win while it breaks a rule", () => {
    const hard: ConstraintViolation = {
      code: "NO_STAFF_WHILE_OPEN",
      severity: "hard",
      message: "Saturday lunch is open with nobody rostered.",
    };
    const soft: ConstraintViolation = {
      code: "OWNER_MAX_AVERAGE_WAIT",
      severity: "soft",
      message: "Average wait is 9.1 min against a limit of 6 min.",
      metric: "avgWaitMinutes",
    };
    const sentences = tradeoffSentences(describeDeltas(reference, leaner), [hard, soft]);
    expect(sentences.join(" ")).toMatch(/cannot run as written/);
    expect(sentences.join(" ")).toMatch(/limit the owner set/);
  });

  it("counts the owner's real constraints on a real scenario", () => {
    const result = runSimulation(baseline, cafe, {
      runs: 6,
      seed: 5,
      ownerConstraints: { ...SAMPLE_OWNER_CONSTRAINTS, maxAverageWaitMinutes: 0.5 },
    });
    const sentences = tradeoffSentences(describeDeltas(reference, result.summary), result.violations);
    expect(sentences.some((s) => /limit/.test(s))).toBe(true);
  });
});

describe("metric formatting", () => {
  it("renders each format in its own units", () => {
    expect(formatMetricValue(1234.4, "aud")).toBe("$1,234");
    expect(formatMetricValue(37.45, "percent")).toBe("37.5%");
    expect(formatMetricValue(3.44, "minutes")).toBe("3.4 min");
    expect(formatMetricValue(236, "hours")).toBe("236.0 h");
    expect(formatMetricValue(2464.6, "count")).toBe("2,465");
    expect(formatMetricValue(0.603, "ratio")).toBe("60%");
  });
});

describe("sentence signs", () => {
  it("never prints a plus sign in a sentence whose verb says the metric fell", () => {
    const deltas = describeDeltas(reference, leaner);
    const falling = deltas.filter((delta) => delta.sentence.includes(" falls "));
    expect(falling.length).toBeGreaterThan(0);
    for (const delta of falling) {
      expect(delta.sentence, delta.metric).not.toContain("+");
      expect(delta.sentence, delta.metric).not.toContain("−");
    }

    for (const sentence of tradeoffSentences(deltas)) {
      expect(sentence).not.toMatch(/falls [^,.]*[+−]/);
      expect(sentence).not.toMatch(/rises [^,.]*[+−]/);
    }
  });

  it("keeps the sign on a table cell, where there is no verb to carry it", () => {
    const deltas = describeDeltas(reference, leaner);
    const moved = deltas.filter((delta) => deltaDisplay(delta) !== EM_DASH);
    expect(moved.length).toBeGreaterThan(0);
    for (const delta of moved) expect(deltaDisplay(delta)).toMatch(/^[+−]/);
  });
});
