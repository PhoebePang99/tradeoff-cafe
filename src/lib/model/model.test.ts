import { describe, expect, it } from "vitest";

import {
  ASSUMPTION_CATEGORY_ORDER,
  AU_ASSUMPTIONS,
  DAYPARTS,
  DAY_TYPES,
  METRIC_KEYS,
  METRIC_LABELS,
  OVERHEAD_KEYS,
  OVERHEAD_LABELS,
  PARAMETER_BOUNDS,
  PRODUCT_GROUPS,
  SAMPLE_BASELINE_PARAMETERS,
  SAMPLE_CAFE,
  SAMPLE_LOCKS,
  SAMPLE_OWNER_CONSTRAINTS,
  STAFF_HOURS_METRIC_BY_ROLE,
  STAFF_ROLES,
  UTILISATION_METRIC_BY_ROLE,
  clampToBounds,
  describeParameterPath,
  evaluateOwnerConstraints,
  getParameterValue,
  isPathLocked,
  labourOnCostRate,
  listAssumptions,
  listParameterPathInfos,
  listParameterPaths,
  openHoursInDaypart,
  penaltyMultiplier,
  setParameterValue,
  validateParameters,
  weeklyOpenHours,
} from "./index";
import type { MetricsSummary, ParameterBounds, ScenarioParameters } from "./index";

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

/** A summary with every metric at zero, so tests only state what they care about. */
function summaryWith(overrides: Partial<MetricsSummary>): MetricsSummary {
  const base = {} as MetricsSummary;
  for (const key of METRIC_KEYS) base[key] = 0;
  return { ...base, ...overrides };
}

/** Every dot path in the parameter tree, split by leaf type. */
function walkLeaves(params: ScenarioParameters): { numeric: string[]; boolean: string[] } {
  const numeric: string[] = [];
  const booleans: string[] = [];

  const visit = (value: unknown, prefix: string): void => {
    if (typeof value === "number") {
      numeric.push(prefix);
      return;
    }
    if (typeof value === "boolean") {
      booleans.push(prefix);
      return;
    }
    if (value && typeof value === "object") {
      for (const [key, child] of Object.entries(value)) {
        visit(child, prefix ? `${prefix}.${key}` : key);
      }
    }
  };

  visit(params, "");
  return { numeric, boolean: booleans };
}

describe("sample café", () => {
  it("validates with no hard violations", () => {
    const { valid, violations } = validateParameters(SAMPLE_BASELINE_PARAMETERS);
    expect(valid).toBe(true);
    expect(violations.filter((v) => v.severity === "hard")).toEqual([]);
  });

  it("is already clamped — the baseline is on bounds and on step", () => {
    expect(clampToBounds(SAMPLE_BASELINE_PARAMETERS)).toEqual(SAMPLE_BASELINE_PARAMETERS);
  });

  it("sits inside the price and volume envelope the brief describes", () => {
    const { prices } = SAMPLE_BASELINE_PARAMETERS;
    expect(prices.coffee).toBeGreaterThanOrEqual(5.2);
    expect(prices.coffee).toBeLessThanOrEqual(5.6);
    expect(prices.food).toBeGreaterThanOrEqual(12);
    expect(prices.food).toBeLessThanOrEqual(14);
    expect(prices.otherDrinks).toBeGreaterThanOrEqual(6.5);
    expect(prices.otherDrinks).toBeLessThanOrEqual(7.5);
    expect(SAMPLE_CAFE.overheads.rent).toBeGreaterThanOrEqual(1400);
    expect(SAMPLE_CAFE.overheads.rent).toBeLessThanOrEqual(2000);

    // Expected arrivals across the representative week, ignoring noise and balking.
    let arrivals = 0;
    for (const day of DAY_TYPES) {
      for (const daypart of DAYPARTS) {
        const hours = openHoursInDaypart(SAMPLE_BASELINE_PARAMETERS.hours[day], daypart);
        arrivals += hours * SAMPLE_CAFE.demand.baseCustomersPerHour[day][daypart] * (day === "weekday" ? 5 : 1);
      }
    }
    expect(arrivals).toBeGreaterThanOrEqual(1800);
    expect(arrivals).toBeLessThanOrEqual(2600);
  });

  it("prices every product group above its unit cost", () => {
    for (const group of PRODUCT_GROUPS) {
      const exGst = SAMPLE_BASELINE_PARAMETERS.prices[group] / 1.1;
      expect(exGst).toBeGreaterThan(SAMPLE_CAFE.costs.unitCost[group]);
    }
  });

  it("keeps the doors open for a plausible week", () => {
    expect(weeklyOpenHours(SAMPLE_BASELINE_PARAMETERS)).toBeCloseTo(8.5 * 5 + 8 + 7, 6);
  });

  it("warns that the second weekday-afternoon front of house is a one-hour shift", () => {
    const { violations } = validateParameters(SAMPLE_BASELINE_PARAMETERS);
    const engagement = violations.filter((v) => v.code === "BELOW_MINIMUM_ENGAGEMENT");
    expect(engagement).toHaveLength(1);
    expect(engagement[0].severity).toBe("soft");
    expect(engagement[0].path).toBe("roster.weekday.afternoon.frontOfHouse");
  });

  it("uses award rates and casual employment for every role", () => {
    for (const role of STAFF_ROLES) {
      expect(SAMPLE_CAFE.staff[role].employmentType).toBe("casual");
      expect(SAMPLE_CAFE.staff[role].baseHourlyRate).toBeGreaterThan(20);
      expect(SAMPLE_CAFE.staff[role].classificationLabel.length).toBeGreaterThan(0);
    }
  });

  it("names every overhead line it charges", () => {
    for (const key of OVERHEAD_KEYS) {
      expect(SAMPLE_CAFE.overheads[key]).toBeGreaterThanOrEqual(0);
      expect(OVERHEAD_LABELS[key].length).toBeGreaterThan(0);
    }
  });
});

describe("assumptions registry", () => {
  it("dates and sources every entry", () => {
    const entries = listAssumptions();
    expect(entries.length).toBe(Object.keys(AU_ASSUMPTIONS).length);
    for (const entry of entries) {
      expect(entry.key.length).toBeGreaterThan(0);
      expect(entry.label.length).toBeGreaterThan(0);
      expect(entry.unit.length).toBeGreaterThan(0);
      expect(entry.source.trim().length).toBeGreaterThan(0);
      expect(entry.effectiveDate).toMatch(ISO_DATE);
      expect(Number.isNaN(Date.parse(entry.effectiveDate))).toBe(false);
      expect(ASSUMPTION_CATEGORY_ORDER).toContain(entry.category);
    }
  });

  it("keys each entry by its own registry key", () => {
    for (const [key, entry] of Object.entries(AU_ASSUMPTIONS)) {
      expect(entry.key).toBe(key);
    }
  });

  it("explains every value that is only a modelling choice", () => {
    for (const entry of listAssumptions()) {
      if (entry.source.startsWith("Modelling assumption")) {
        expect(entry.note ?? "").not.toBe("");
      }
    }
  });

  it("prices weekend work above weekday work for both employment types", () => {
    for (const employment of ["casual", "partTime"] as const) {
      expect(penaltyMultiplier("saturday", employment)).toBeGreaterThan(
        penaltyMultiplier("weekday", employment),
      );
      expect(penaltyMultiplier("sunday", employment)).toBeGreaterThan(
        penaltyMultiplier("saturday", employment),
      );
      expect(penaltyMultiplier("weekday", employment)).toBeGreaterThanOrEqual(1);
    }
    // The casual loading has to show up as a real gap on an ordinary weekday.
    expect(penaltyMultiplier("weekday", "casual")).toBeCloseTo(
      penaltyMultiplier("weekday", "partTime") * 1.25,
      6,
    );
  });

  it("adds superannuation, workers compensation and payroll tax as on-costs", () => {
    expect(labourOnCostRate()).toBeCloseTo(0.12 + 0.02 + 0, 6);
  });

  it("makes coffee the least price-sensitive group", () => {
    const { priceElasticity } = SAMPLE_CAFE.demand;
    for (const group of PRODUCT_GROUPS) {
      expect(priceElasticity[group]).toBeLessThan(0);
    }
    expect(Math.abs(priceElasticity.coffee)).toBeLessThan(Math.abs(priceElasticity.otherDrinks));
    expect(Math.abs(priceElasticity.otherDrinks)).toBeLessThan(Math.abs(priceElasticity.food));
  });
});

describe("bounds", () => {
  const allBounds: [string, ParameterBounds][] = [
    ...PRODUCT_GROUPS.map((g) => [`prices.${g}`, PARAMETER_BOUNDS.prices[g]] as [string, ParameterBounds]),
    ...PRODUCT_GROUPS.map((g) => [`prep.${g}`, PARAMETER_BOUNDS.prep[g]] as [string, ParameterBounds]),
    ...STAFF_ROLES.map((r) => [`headcount.${r}`, PARAMETER_BOUNDS.headcount[r]] as [string, ParameterBounds]),
    ["openAt", PARAMETER_BOUNDS.openAt],
    ["closeAt", PARAMETER_BOUNDS.closeAt],
    ["tradingHours", PARAMETER_BOUNDS.tradingHours],
    ["runs", PARAMETER_BOUNDS.runs],
  ];

  it("is internally consistent", () => {
    for (const [name, bounds] of allBounds) {
      expect(bounds.min, name).toBeLessThan(bounds.max);
      expect(bounds.step, name).toBeGreaterThan(0);
      expect(bounds.step, name).toBeLessThanOrEqual(bounds.max - bounds.min);
      const steps = (bounds.max - bounds.min) / bounds.step;
      expect(Math.abs(steps - Math.round(steps)), name).toBeLessThan(1e-6);
    }
  });

  it("lets a day open before it must close, and caps runs at 1–200", () => {
    expect(PARAMETER_BOUNDS.closeAt.max).toBeGreaterThan(PARAMETER_BOUNDS.openAt.min);
    expect(PARAMETER_BOUNDS.runs.min).toBe(1);
    expect(PARAMETER_BOUNDS.runs.max).toBe(200);
  });

  it("contains every baseline value", () => {
    for (const info of listParameterPathInfos()) {
      if (!info.bounds) continue;
      const value = getParameterValue(SAMPLE_BASELINE_PARAMETERS, info.path);
      expect(typeof value, info.path).toBe("number");
      expect(value as number, info.path).toBeGreaterThanOrEqual(info.bounds.min);
      expect(value as number, info.path).toBeLessThanOrEqual(info.bounds.max);
    }
  });

  it("clamps out-of-range input back into range and repairs inverted hours", () => {
    const broken = setParameterValue(
      setParameterValue(
        setParameterValue(SAMPLE_BASELINE_PARAMETERS, "prices.coffee", 999),
        "roster.weekday.morning.barista",
        2.7,
      ),
      "hours.sunday.closeAt",
      5,
    );
    const fixed = clampToBounds(broken);

    expect(fixed.prices.coffee).toBe(PARAMETER_BOUNDS.prices.coffee.max);
    expect(fixed.roster.weekday.morning.barista).toBe(3);
    expect(fixed.hours.sunday.closeAt).toBeGreaterThanOrEqual(
      fixed.hours.sunday.openAt + PARAMETER_BOUNDS.tradingHours.min,
    );
    expect(validateParameters(fixed).valid).toBe(true);
  });
});

describe("parameter paths", () => {
  it("covers every numeric leaf of the parameter tree exactly once", () => {
    const leaves = walkLeaves(SAMPLE_BASELINE_PARAMETERS);
    const paths = listParameterPaths();

    expect(new Set(paths).size).toBe(paths.length);
    expect([...leaves.numeric].sort()).toEqual(
      paths.filter((p) => describeParameterPath(p)?.bounds !== undefined).sort(),
    );
    expect([...leaves.boolean].sort()).toEqual(
      paths.filter((p) => describeParameterPath(p)?.kind === "tradingOpen").sort(),
    );
    // 3 prices + 3 days × 3 hour fields + 27 roster cells + 3 prep levels.
    expect(paths).toHaveLength(3 + 9 + 27 + 3);
  });

  it("describes every path with a label and reads its value back", () => {
    for (const info of listParameterPathInfos()) {
      expect(info.label.length).toBeGreaterThan(0);
      expect(getParameterValue(SAMPLE_BASELINE_PARAMETERS, info.path)).toBeDefined();
    }
    expect(describeParameterPath("prices.espresso")).toBeUndefined();
    expect(getParameterValue(SAMPLE_BASELINE_PARAMETERS, "prices.espresso")).toBeUndefined();
  });

  it("writes a leaf without mutating the original", () => {
    const next = setParameterValue(SAMPLE_BASELINE_PARAMETERS, "roster.sunday.lunch.kitchen", 3);
    expect(next.roster.sunday.lunch.kitchen).toBe(3);
    expect(SAMPLE_BASELINE_PARAMETERS.roster.sunday.lunch.kitchen).toBe(1);
    expect(next.roster.weekday).not.toBe(SAMPLE_BASELINE_PARAMETERS.roster.weekday);
  });
});

describe("locks", () => {
  it("locks everything under a prefix", () => {
    const locks = ["hours.saturday"];
    expect(isPathLocked("hours.saturday", locks)).toBe(true);
    expect(isPathLocked("hours.saturday.openAt", locks)).toBe(true);
    expect(isPathLocked("hours.saturday.closeAt", locks)).toBe(true);
    expect(isPathLocked("hours.sunday.openAt", locks)).toBe(false);
  });

  it("respects segment boundaries", () => {
    expect(isPathLocked("prices.coffee", ["prices.cof"])).toBe(false);
    expect(isPathLocked("prices.coffee", ["prices"])).toBe(true);
  });

  it("refuses an ancestor write that would clobber a locked leaf", () => {
    const locks = ["roster.sunday.morning.barista"];
    expect(isPathLocked("roster.sunday.morning.barista", locks)).toBe(true);
    expect(isPathLocked("roster.sunday", locks)).toBe(true);
    expect(isPathLocked("roster", locks)).toBe(true);
    expect(isPathLocked("roster.sunday.morning.kitchen", locks)).toBe(false);
    expect(isPathLocked("roster.saturday.morning.barista", locks)).toBe(false);
  });

  it("locks nothing when the owner has locked nothing", () => {
    for (const path of listParameterPaths()) {
      expect(isPathLocked(path, [])).toBe(false);
    }
  });

  it("ships an illustrative lock that names a real path prefix", () => {
    for (const lock of SAMPLE_LOCKS) {
      expect(listParameterPaths().some((p) => p === lock || p.startsWith(`${lock}.`))).toBe(true);
    }
  });
});

describe("structural rules", () => {
  it("rejects a day that closes before it opens", () => {
    const params = setParameterValue(SAMPLE_BASELINE_PARAMETERS, "hours.weekday.closeAt", 6);
    const { valid, violations } = validateParameters(params);
    expect(valid).toBe(false);
    expect(violations.map((v) => v.code)).toContain("HOURS_CLOSE_BEFORE_OPEN");
  });

  it("rejects opening times off the 15-minute grid", () => {
    const params = setParameterValue(SAMPLE_BASELINE_PARAMETERS, "hours.weekday.openAt", 6.6);
    const codes = validateParameters(params).violations.map((v) => v.code);
    expect(codes).toContain("HOURS_NOT_ON_STEP");
  });

  it("rejects fractional and out-of-range headcount", () => {
    const fractional = setParameterValue(SAMPLE_BASELINE_PARAMETERS, "roster.weekday.lunch.barista", 1.5);
    expect(validateParameters(fractional).violations.map((v) => v.code)).toContain("HEADCOUNT_NOT_INTEGER");

    const tooMany = setParameterValue(SAMPLE_BASELINE_PARAMETERS, "roster.weekday.lunch.barista", 99);
    expect(validateParameters(tooMany).violations.map((v) => v.code)).toContain("HEADCOUNT_OUT_OF_BOUNDS");
  });

  it("rejects prices and prep levels outside their bounds", () => {
    const cheap = setParameterValue(SAMPLE_BASELINE_PARAMETERS, "prices.coffee", 0);
    expect(validateParameters(cheap).violations.map((v) => v.code)).toContain("PRICE_OUT_OF_BOUNDS");

    const overPrepped = setParameterValue(SAMPLE_BASELINE_PARAMETERS, "prep.food", 5);
    expect(validateParameters(overPrepped).violations.map((v) => v.code)).toContain("PREP_OUT_OF_BOUNDS");
  });

  it("rejects an open daypart with nobody rostered", () => {
    let params = SAMPLE_BASELINE_PARAMETERS;
    for (const role of STAFF_ROLES) {
      params = setParameterValue(params, `roster.saturday.lunch.${role}`, 0);
    }
    const { valid, violations } = validateParameters(params);
    expect(valid).toBe(false);
    const noStaff = violations.find((v) => v.code === "NO_STAFF_WHILE_OPEN");
    expect(noStaff?.path).toBe("roster.saturday.lunch.barista");
  });

  it("ignores staffing rules for a daypart the café is not open in", () => {
    // Sunday still trades until 14:30, so an empty afternoon is a hard failure…
    let params = SAMPLE_BASELINE_PARAMETERS;
    for (const role of STAFF_ROLES) {
      params = setParameterValue(params, `roster.sunday.afternoon.${role}`, 0);
    }
    expect(validateParameters(params).valid).toBe(false);

    // …but once it closes at 14:00 the afternoon window has no open hours at all.
    const earlyClose = setParameterValue(params, "hours.sunday.closeAt", 14);
    expect(validateParameters(earlyClose).valid).toBe(true);
    expect(weeklyOpenHours(earlyClose)).toBeCloseTo(8.5 * 5 + 8 + 6.5, 6);

    const closed = setParameterValue(params, "hours.sunday.open", false);
    expect(validateParameters(closed).valid).toBe(true);
    expect(weeklyOpenHours(closed)).toBeCloseTo(8.5 * 5 + 8, 6);
  });

  it("rejects a trading day shorter than the minimum span", () => {
    const params = setParameterValue(
      setParameterValue(SAMPLE_BASELINE_PARAMETERS, "hours.sunday.openAt", 7.5),
      "hours.sunday.closeAt",
      8,
    );
    expect(validateParameters(params).violations.map((v) => v.code)).toContain("TRADING_SPAN_TOO_SHORT");
  });
});

describe("owner constraints", () => {
  it("passes a healthy week", () => {
    const healthy = summaryWith({
      avgWaitMinutes: 3.1,
      operatingProfit: 1250,
      labourPercentOfRevenue: 38.4,
      wastePercentOfCostOfSales: 6.2,
      customersLostPercent: 4.4,
      utilisationBarista: 0.78,
      utilisationFrontOfHouse: 0.61,
      utilisationKitchen: 0.55,
    });
    expect(
      evaluateOwnerConstraints(healthy, SAMPLE_BASELINE_PARAMETERS, SAMPLE_OWNER_CONSTRAINTS),
    ).toEqual([]);
  });

  it("flags every breach on a synthetic bad week", () => {
    const bad = summaryWith({
      avgWaitMinutes: 11.4,
      operatingProfit: -320,
      labourPercentOfRevenue: 51.2,
      wastePercentOfCostOfSales: 19,
      customersLostPercent: 17.5,
      utilisationBarista: 0.99,
      utilisationFrontOfHouse: 0.42,
      utilisationKitchen: 0.95,
    });
    const closedSaturday = setParameterValue(SAMPLE_BASELINE_PARAMETERS, "hours.saturday.open", false);
    const violations = evaluateOwnerConstraints(bad, closedSaturday, SAMPLE_OWNER_CONSTRAINTS);
    const codes = violations.map((v) => v.code);

    expect(codes).toContain("OWNER_MAX_AVERAGE_WAIT");
    expect(codes).toContain("OWNER_MIN_OPERATING_PROFIT");
    expect(codes).toContain("OWNER_MAX_LABOUR_PERCENT");
    expect(codes).toContain("OWNER_MAX_WASTE_PERCENT");
    expect(codes).toContain("OWNER_MAX_CUSTOMERS_LOST");
    expect(codes).toContain("OWNER_MUST_OPEN");

    // Utilisation is reported per breaching role, not averaged away.
    const utilisation = violations.filter((v) => v.code === "OWNER_MAX_UTILISATION");
    expect(utilisation.map((v) => v.metric).sort()).toEqual(["utilisationBarista", "utilisationKitchen"]);

    for (const v of violations) {
      expect(v.severity).toBe("soft");
      expect(v.message.length).toBeGreaterThan(0);
    }
  });

  it("checks nothing the owner has not asked for", () => {
    const bad = summaryWith({ avgWaitMinutes: 40, operatingProfit: -5000 });
    expect(evaluateOwnerConstraints(bad, SAMPLE_BASELINE_PARAMETERS, {})).toEqual([]);
  });
});

describe("metric registry", () => {
  it("labels every metric with a unit, direction and format", () => {
    expect(new Set(METRIC_KEYS).size).toBe(METRIC_KEYS.length);
    for (const key of METRIC_KEYS) {
      const label = METRIC_LABELS[key];
      expect(label, key).toBeDefined();
      expect(label.label.length, key).toBeGreaterThan(0);
      expect(label.unit.length, key).toBeGreaterThan(0);
      expect(["higher", "lower", "neutral"]).toContain(label.betterWhen);
      expect(["aud", "percent", "minutes", "count", "ratio", "hours"]).toContain(label.format);
    }
    expect(Object.keys(METRIC_LABELS).sort()).toEqual([...METRIC_KEYS].sort());
  });

  it("maps every staff role onto a utilisation and hours metric", () => {
    for (const role of STAFF_ROLES) {
      expect(METRIC_KEYS).toContain(UTILISATION_METRIC_BY_ROLE[role]);
      expect(METRIC_KEYS).toContain(STAFF_HOURS_METRIC_BY_ROLE[role]);
      expect(METRIC_LABELS[UTILISATION_METRIC_BY_ROLE[role]].format).toBe("ratio");
      expect(METRIC_LABELS[STAFF_HOURS_METRIC_BY_ROLE[role]].format).toBe("hours");
    }
  });

  it("knows that more profit is better and more waste is worse", () => {
    expect(METRIC_LABELS.operatingProfit.betterWhen).toBe("higher");
    expect(METRIC_LABELS.wasteCost.betterWhen).toBe("lower");
    expect(METRIC_LABELS.avgWaitMinutes.betterWhen).toBe("lower");
    expect(METRIC_LABELS.customersServed.betterWhen).toBe("higher");
  });
});
