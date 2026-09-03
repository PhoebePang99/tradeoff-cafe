import { describe, expect, it } from "vitest";

import {
  EM_DASH,
  deltaDirection,
  deltaGlyph,
  formatAud,
  formatCount,
  formatDeduction,
  formatDelta,
  formatDeltaMagnitude,
  formatDeltaSpoken,
  formatDivisor,
  formatFractionAsPercent,
  formatMultiplier,
  formatMetricRange,
  formatHours,
  formatMinutes,
  formatPercent,
  formatMetric,
  formatTime,
  formatTimeRange,
  deltaUnitForMetric,
  displayedDelta,
  metricDisplayDecimals,
  metricDisplayScale,
  humanise,
  titleCase,
} from "./format";
import { METRIC_LABELS } from "./model/types";

const MINUS = "−";

describe("formatAud", () => {
  it("groups thousands and defaults to whole dollars", () => {
    expect(formatAud(1234)).toBe("$1,234");
    expect(formatAud(1234567.4)).toBe("$1,234,567");
    expect(formatAud(0)).toBe("$0");
  });

  it("puts a typographic minus outside the dollar sign", () => {
    expect(formatAud(-56.2, { decimals: 2 })).toBe(`${MINUS}$56.20`);
    expect(formatAud(-1234)).toBe(`${MINUS}$1,234`);
  });

  it("shows cents when asked", () => {
    expect(formatAud(5.2, { decimals: 2 })).toBe("$5.20");
    expect(formatAud(5, { decimals: 2 })).toBe("$5.00");
  });

  it("adds a plus only for positive signed values", () => {
    expect(formatAud(120, { signed: true })).toBe("+$120");
    expect(formatAud(0, { signed: true })).toBe("$0");
    expect(formatAud(-120, { signed: true })).toBe(`${MINUS}$120`);
  });

  it("rounds half away from zero, symmetrically", () => {
    expect(formatAud(0.5)).toBe("$1");
    expect(formatAud(-0.5)).toBe(`${MINUS}$1`);
  });

  it("never renders a broken number as digits", () => {
    expect(formatAud(Number.NaN)).toBe(EM_DASH);
    expect(formatAud(Number.POSITIVE_INFINITY)).toBe(EM_DASH);
  });
});

describe("formatPercent", () => {
  it("treats the input as percentage points", () => {
    expect(formatPercent(32.44)).toBe("32.4%");
    expect(formatPercent(32.44, 0)).toBe("32%");
    expect(formatPercent(100)).toBe("100.0%");
  });

  it("handles negatives and non-finite values", () => {
    expect(formatPercent(-2.25, 1)).toBe(`${MINUS}2.3%`);
    expect(formatPercent(Number.NaN)).toBe(EM_DASH);
  });
});

describe("formatFractionAsPercent", () => {
  it("converts a 0-1 ratio", () => {
    expect(formatFractionAsPercent(0.82)).toBe("82%");
    expect(formatFractionAsPercent(0.825, 1)).toBe("82.5%");
    expect(formatFractionAsPercent(1)).toBe("100%");
    expect(formatFractionAsPercent(0)).toBe("0%");
  });
});

describe("formatMinutes / formatHours / formatCount", () => {
  it("formats minutes to one decimal", () => {
    expect(formatMinutes(3.42)).toBe("3.4 min");
    expect(formatMinutes(0)).toBe("0.0 min");
    expect(formatMinutes(12)).toBe("12.0 min");
  });

  it("formats hours to one decimal", () => {
    expect(formatHours(38.52)).toBe("38.5 h");
    expect(formatHours(1234.5)).toBe("1,234.5 h");
  });

  it("formats counts as grouped integers", () => {
    expect(formatCount(1234.6)).toBe("1,235");
    expect(formatCount(0)).toBe("0");
    expect(formatCount(-8)).toBe(`${MINUS}8`);
    expect(formatCount(Number.NaN)).toBe(EM_DASH);
  });
});

describe("formatMultiplier / formatDivisor / formatDeduction", () => {
  it("writes a rate as the operation it performs", () => {
    expect(formatMultiplier(1.25)).toBe("×1.25");
    expect(formatMultiplier(1.5)).toBe("×1.50");
    expect(formatMultiplier(1)).toBe("×1.00");
    expect(formatMultiplier(1.755, 2)).toBe("×1.76");
    expect(formatMultiplier(Number.NaN)).toBe(EM_DASH);
  });

  it("writes the GST divisor the way the ledger reads it", () => {
    expect(formatDivisor(1.1)).toBe("÷1.10");
    expect(formatDivisor(1.1, 1)).toBe("÷1.1");
    expect(formatDivisor(Number.POSITIVE_INFINITY)).toBe(EM_DASH);
  });

  it("prints a deduction behind one minus, whichever sign it arrived with", () => {
    expect(formatDeduction(2314)).toBe(`${MINUS}$2,314`);
    expect(formatDeduction(-2314)).toBe(`${MINUS}$2,314`);
    expect(formatDeduction(0)).toBe(`${MINUS}$0`);
    expect(formatDeduction(1.45, { decimals: 2 })).toBe(`${MINUS}$1.45`);
    expect(formatDeduction(Number.NaN)).toBe(EM_DASH);
  });
});

describe("formatTime", () => {
  it("renders decimal trading hours as a wall clock", () => {
    expect(formatTime(6.5)).toBe("6:30 am");
    expect(formatTime(6)).toBe("6:00 am");
    expect(formatTime(11.25)).toBe("11:15 am");
    expect(formatTime(12)).toBe("12:00 pm");
    expect(formatTime(12.5)).toBe("12:30 pm");
    expect(formatTime(15)).toBe("3:00 pm");
    expect(formatTime(17.75)).toBe("5:45 pm");
  });

  it("treats both ends of the day as midnight", () => {
    expect(formatTime(0)).toBe("12:00 am");
    expect(formatTime(24)).toBe("12:00 am");
  });

  it("renders a range", () => {
    expect(formatTimeRange(6.5, 15)).toBe("6:30 am – 3:00 pm");
  });

  it("guards non-finite input", () => {
    expect(formatTime(Number.NaN)).toBe(EM_DASH);
  });
});

describe("delta direction and glyphs", () => {
  it("reads direction after rounding to the displayed precision", () => {
    expect(deltaDirection(1240, "aud")).toBe("up");
    expect(deltaDirection(-0.4, "aud")).toBe("flat");
    expect(deltaDirection(-0.6, "aud")).toBe("down");
    expect(deltaDirection(0.004, "price")).toBe("flat");
    expect(deltaDirection(0.006, "price")).toBe("up");
    expect(deltaDirection(Number.NaN, "aud")).toBe("flat");
  });

  it("maps direction to a form glyph, never a colour", () => {
    expect(deltaGlyph("up")).toBe("▲");
    expect(deltaGlyph("down")).toBe("▼");
    expect(deltaGlyph("flat")).toBe(EM_DASH);
  });
});

describe("formatDeltaMagnitude", () => {
  it("signs every unit consistently", () => {
    expect(formatDeltaMagnitude(1240, "aud")).toBe("+$1,240");
    expect(formatDeltaMagnitude(-56.2, "price")).toBe(`${MINUS}$56.20`);
    expect(formatDeltaMagnitude(-3.42, "minutes")).toBe(`${MINUS}3.4 min`);
    expect(formatDeltaMagnitude(2.5, "points")).toBe("+2.5 pts");
    expect(formatDeltaMagnitude(1.25, "percent")).toBe("+1.3%");
    expect(formatDeltaMagnitude(-12, "count")).toBe(`${MINUS}12`);
    expect(formatDeltaMagnitude(4.5, "hours")).toBe("+4.5 h");
    expect(formatDeltaMagnitude(7, "none")).toBe("+7");
  });

  it("drops the sign when the change rounds to zero", () => {
    expect(formatDeltaMagnitude(0, "aud")).toBe("$0");
    expect(formatDeltaMagnitude(0.2, "aud")).toBe("$0");
  });
});

describe("formatDelta", () => {
  it("prefixes a direction glyph", () => {
    expect(formatDelta(1240, "aud")).toBe("▲ +$1,240");
    expect(formatDelta(-3.4, "minutes")).toBe(`▼ ${MINUS}3.4 min`);
  });

  it("collapses an invisible change to a single em dash", () => {
    expect(formatDelta(0, "aud")).toBe(EM_DASH);
    expect(formatDelta(0.001, "price")).toBe(EM_DASH);
    expect(formatDelta(Number.NaN, "aud")).toBe(EM_DASH);
  });

  it("speaks deltas without glyphs", () => {
    expect(formatDeltaSpoken(1240, "aud")).toBe("up $1,240");
    expect(formatDeltaSpoken(-3.4, "minutes")).toBe("down 3.4 min");
    expect(formatDeltaSpoken(0, "aud")).toBe("no change");
  });
});

describe("label helpers", () => {
  it("humanises camelCase domain keys", () => {
    expect(humanise("otherDrinks")).toBe("Other drinks");
    expect(humanise("frontOfHouse")).toBe("Front of house");
    expect(humanise("coffee")).toBe("Coffee");
  });

  it("title cases plain words", () => {
    expect(titleCase("front of house")).toBe("Front Of House");
  });
});

describe("formatMetric", () => {
  it("renders a metric in the unit its label declares", () => {
    expect(formatMetric(1354, METRIC_LABELS.operatingProfit)).toBe("$1,354");
    expect(formatMetric(5.1, METRIC_LABELS.operatingMarginPercent)).toBe("5.1%");
    expect(formatMetric(3.42, METRIC_LABELS.avgWaitMinutes)).toBe("3.4 min");
    expect(formatMetric(236.4, METRIC_LABELS.staffHours)).toBe("236.4 h");
    expect(formatMetric(2285, METRIC_LABELS.customersServed)).toBe("2,285");
    // Utilisation is stored 0-1 and spoken as a percentage.
    expect(formatMetric(0.6, METRIC_LABELS.utilisationBarista)).toBe("60%");
  });

  it("never renders a broken number as a real one", () => {
    expect(formatMetric(Number.NaN, METRIC_LABELS.operatingProfit)).toBe(EM_DASH);
  });

  it("gives each metric the delta unit its format implies", () => {
    expect(deltaUnitForMetric(METRIC_LABELS.operatingProfit)).toBe("aud");
    expect(deltaUnitForMetric(METRIC_LABELS.operatingMarginPercent)).toBe("points");
    expect(deltaUnitForMetric(METRIC_LABELS.utilisationBarista)).toBe("points");
    expect(deltaUnitForMetric(METRIC_LABELS.avgWaitMinutes)).toBe("minutes");
    expect(deltaUnitForMetric(METRIC_LABELS.staffHours)).toBe("hours");
    expect(deltaUnitForMetric(METRIC_LABELS.customersServed)).toBe("count");
  });
});

describe("formatMetricRange", () => {
  it("joins an all-positive range with an en dash", () => {
    expect(formatMetricRange(24128, 26834, METRIC_LABELS.operatingProfit)).toBe(
      "$24,128–$26,834",
    );
    expect(formatMetricRange(3.4, 5.1, METRIC_LABELS.avgWaitMinutes)).toBe("3.4 min–5.1 min");
  });

  it("says \"to\" when either end is negative, so two dashes never collide", () => {
    expect(formatMetricRange(-5098, -4066, METRIC_LABELS.operatingProfit)).toBe(
      `${MINUS}$5,098 to ${MINUS}$4,066`,
    );
    expect(formatMetricRange(-1200, 900, METRIC_LABELS.operatingProfit)).toBe(
      `${MINUS}$1,200 to $900`,
    );
  });

  it("decides on what is printed, not on the raw sign", () => {
    // −$0.2 prints as "$0", so the range stays an en dash range.
    expect(formatMetricRange(-0.2, 900, METRIC_LABELS.operatingProfit)).toBe("$0–$900");
  });

  it("carries an unavailable end through as an em dash", () => {
    expect(formatMetricRange(Number.NaN, 900, METRIC_LABELS.operatingProfit)).toBe(
      `${EM_DASH}–$900`,
    );
  });
});

describe("displayedDelta", () => {
  it("is the difference between the two figures as they are printed", () => {
    // The tiles round independently: 2,251 and 2,254 differ by 3 on screen even
    // though the means behind them differ by 3.5.
    expect(displayedDelta(2254.4, 2250.9, METRIC_LABELS.customersServed)).toBe(-3);
    expect(formatMetric(2254.4, METRIC_LABELS.customersServed)).toBe("2,254");
    expect(formatMetric(2250.9, METRIC_LABELS.customersServed)).toBe("2,251");
  });

  it("rounds each end at the tile's own precision", () => {
    expect(displayedDelta(1000.4, 1200.6, METRIC_LABELS.operatingProfit)).toBe(201);
    expect(displayedDelta(3.44, 4.16, METRIC_LABELS.avgWaitMinutes)).toBeCloseTo(0.8, 10);
    // 31.44 prints as 31.4% and 32.36 as 32.4%, so the chip must say 1.0 points.
    expect(displayedDelta(31.44, 32.36, METRIC_LABELS.labourPercentOfRevenue)).toBeCloseTo(1, 10);
  });

  it("works in the unit the metric is shown in, not the one it is stored in", () => {
    // Utilisation is stored 0–1 and shown as a whole percentage.
    expect(metricDisplayScale(METRIC_LABELS.utilisationBarista)).toBe(100);
    expect(metricDisplayDecimals(METRIC_LABELS.utilisationBarista)).toBe(0);
    expect(displayedDelta(0.604, 0.638, METRIC_LABELS.utilisationBarista)).toBe(4);
  });

  it("is not a number when either end is not a measurement", () => {
    expect(Number.isNaN(displayedDelta(Number.NaN, 12, METRIC_LABELS.operatingProfit))).toBe(true);
    expect(formatDelta(displayedDelta(Number.NaN, 12, METRIC_LABELS.operatingProfit), "aud")).toBe(
      EM_DASH,
    );
  });
});
