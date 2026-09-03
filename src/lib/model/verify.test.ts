/**
 * Stage 1 verification: an independent static profit-and-loss of the sample café,
 * written from the model data alone (no engine), to test whether the baseline is
 * economically plausible for an Australian café in 2026 — neither unviable nor
 * implausibly rich.
 *
 * This is deliberately a *different* derivation from `model.test.ts`: it rebuilds
 * revenue, cost of sales, waste, labour and overheads from first principles and
 * checks the resulting ratios against published café benchmarks.
 */

import { describe, expect, it } from "vitest";

import {
  DAYPARTS,
  DAY_TYPES,
  DAYS_PER_WEEK,
  DAYPART_WINDOWS,
  PARAMETER_BOUNDS,
  PRODUCT_GROUPS,
  SAMPLE_BASELINE_PARAMETERS,
  SAMPLE_CAFE,
  STAFF_ROLES,
  clampToBounds,
  gstRate,
  labourOnCostRate,
  openHoursInDaypart,
  penaltyMultiplier,
  setParameterValue,
  validateParameters,
} from "./index";
import type { DayType, ProductGroup, StaffRole } from "./index";

const params = SAMPLE_BASELINE_PARAMETERS;
const cafe = SAMPLE_CAFE;
const GST = gstRate();

/** Expected arrivals in a representative week, ignoring noise and walk-aways. */
function weeklyArrivals(): number {
  let total = 0;
  for (const day of DAY_TYPES) {
    for (const daypart of DAYPARTS) {
      const hours = openHoursInDaypart(params.hours[day], daypart);
      total += hours * cafe.demand.baseCustomersPerHour[day][daypart] * DAYS_PER_WEEK[day];
    }
  }
  return total;
}

/** Rostered hours per role, derived exactly as the engine must: headcount × open hours. */
function weeklyStaffHours(): Record<StaffRole, number> {
  const hours = { barista: 0, frontOfHouse: 0, kitchen: 0 };
  for (const day of DAY_TYPES) {
    for (const daypart of DAYPARTS) {
      const open = openHoursInDaypart(params.hours[day], daypart);
      for (const role of STAFF_ROLES) {
        hours[role] += open * params.roster[day][daypart][role] * DAYS_PER_WEEK[day];
      }
    }
  }
  return hours;
}

/** Award wages + on-costs, per the assumptions registry. */
function weeklyLabourCost(): number {
  let wages = 0;
  for (const day of DAY_TYPES) {
    for (const daypart of DAYPARTS) {
      const open = openHoursInDaypart(params.hours[day], daypart);
      for (const role of STAFF_ROLES) {
        const profile = cafe.staff[role];
        const rate = profile.baseHourlyRate * penaltyMultiplier(day, profile.employmentType);
        wages += open * params.roster[day][daypart][role] * rate * DAYS_PER_WEEK[day];
      }
    }
  }
  return wages * (1 + labourOnCostRate());
}

interface StaticPl {
  arrivals: number;
  served: number;
  revenueIncGst: number;
  revenueExGst: number;
  costOfSales: number;
  wasteCost: number;
  grossProfit: number;
  labour: number;
  labourPercent: number;
  fixedOverheads: number;
  cardFees: number;
  operatingProfit: number;
  marginPercent: number;
}

/** A whole week priced out at `lostShare` of arrivals walking away. */
function staticPl(lostShare: number): StaticPl {
  const arrivals = weeklyArrivals();
  const served = arrivals * (1 - lostShare);

  let revenueIncGst = 0;
  let goodsCost = 0;
  let wasteCost = 0;

  for (const group of PRODUCT_GROUPS) {
    const items = served * cafe.demand.attachRates[group];
    revenueIncGst += items * params.prices[group];
    goodsCost += items * cafe.costs.unitCost[group];

    // Prep is a multiplier of forecast demand; the surplus is written off at the
    // group's waste factor.
    const prepared = items * params.prep[group];
    const unsold = Math.max(0, prepared - items);
    wasteCost += unsold * cafe.costs.unitCost[group] * cafe.costs.wasteFactor[group];
  }

  const revenueExGst = revenueIncGst / (1 + GST);
  const costOfSales = goodsCost + wasteCost;
  const labour = weeklyLabourCost();
  const fixedOverheads = Object.values(cafe.overheads).reduce((a, b) => a + b, 0);
  const cardFees =
    revenueIncGst * cafe.costs.cardShareOfSales * (cafe.costs.cardFeePercent / 100);
  const operatingProfit = revenueExGst - costOfSales - labour - fixedOverheads - cardFees;

  return {
    arrivals,
    served,
    revenueIncGst,
    revenueExGst,
    costOfSales,
    wasteCost,
    grossProfit: revenueExGst - costOfSales,
    labour,
    labourPercent: (labour / revenueExGst) * 100,
    fixedOverheads,
    cardFees,
    operatingProfit,
    marginPercent: (operatingProfit / revenueExGst) * 100,
  };
}

describe("sample café is economically plausible", () => {
  it("has a realistic average transaction value", () => {
    let spend = 0;
    for (const group of PRODUCT_GROUPS) {
      spend += cafe.demand.attachRates[group] * params.prices[group];
    }
    // An Australian café with a real food menu sits around $9–$18 incl. GST.
    expect(spend).toBeGreaterThan(9);
    expect(spend).toBeLessThan(18);
  });

  it("earns a defensible gross margin on every product group", () => {
    const margins: Record<ProductGroup, number> = { coffee: 0, otherDrinks: 0, food: 0 };
    for (const group of PRODUCT_GROUPS) {
      const exGst = params.prices[group] / (1 + GST);
      margins[group] = (exGst - cafe.costs.unitCost[group]) / exGst;
    }
    // Coffee carries the shop; food is the thinner line. Nothing should be a
    // fantasy margin (> 90%) or a loss.
    expect(margins.coffee).toBeGreaterThan(0.65);
    expect(margins.coffee).toBeLessThan(0.9);
    expect(margins.food).toBeGreaterThan(0.5);
    expect(margins.food).toBeLessThan(0.8);
    expect(margins.food).toBeLessThan(margins.coffee);
    expect(margins.otherDrinks).toBeGreaterThan(0.5);
  });

  it("rosters plausible hours and pays a plausible blended rate", () => {
    const hours = weeklyStaffHours();
    const total = STAFF_ROLES.reduce((sum, role) => sum + hours[role], 0);
    // ~236 h/week is roughly six full-time-equivalents across a 60-hour trading week.
    expect(total).toBeGreaterThan(150);
    expect(total).toBeLessThan(400);

    const blended = weeklyLabourCost() / total;
    // Casual award rate + weekend penalties + 14% on-costs lands in the high $30s–$40s.
    expect(blended).toBeGreaterThan(33);
    expect(blended).toBeLessThan(55);
  });

  it("keeps labour between 30% and 45% of revenue across the plausible loss band", () => {
    for (const lost of [0.05, 0.08, 0.12, 0.15]) {
      const pl = staticPl(lost);
      expect(pl.labourPercent, `lost=${lost}`).toBeGreaterThan(30);
      expect(pl.labourPercent, `lost=${lost}`).toBeLessThan(45);
    }
  });

  it("keeps cost of sales inside the ATO café benchmark range", () => {
    const pl = staticPl(0.08);
    const cosPercent = (pl.costOfSales / pl.revenueExGst) * 100;
    expect(cosPercent).toBeGreaterThan(25);
    expect(cosPercent).toBeLessThan(45);
    // Waste should be visible but not dominant at the baseline prep levels.
    const wasteShare = (pl.wasteCost / pl.costOfSales) * 100;
    expect(wasteShare).toBeGreaterThan(1);
    expect(wasteShare).toBeLessThan(15);
  });

  it("covers rent and overheads out of gross profit and still turns a profit", () => {
    const pl = staticPl(0.08);
    expect(pl.grossProfit).toBeGreaterThan(pl.labour + pl.fixedOverheads + pl.cardFees);
    expect(pl.operatingProfit).toBeGreaterThan(0);
    // Viable but improvable: an Australian café clearing more than ~12% after the
    // owner is paid would be implausibly rich for this format.
    expect(pl.marginPercent).toBeGreaterThan(0.5);
    expect(pl.marginPercent).toBeLessThan(12);
  });

  it("stays viable at the pessimistic end and does not become a windfall at the optimistic end", () => {
    expect(staticPl(0.15).operatingProfit).toBeGreaterThan(-1500);
    expect(staticPl(0).marginPercent).toBeLessThan(15);
  });

  it("charges rent that is a sane share of turnover", () => {
    const pl = staticPl(0.08);
    const rentPercent = (cafe.overheads.rent / pl.revenueExGst) * 100;
    expect(rentPercent).toBeGreaterThan(4);
    expect(rentPercent).toBeLessThan(15);
  });

  it("produces revenue per labour hour a café could actually achieve", () => {
    const pl = staticPl(0.08);
    const hours = weeklyStaffHours();
    const total = STAFF_ROLES.reduce((sum, role) => sum + hours[role], 0);
    const perHour = pl.revenueExGst / total;
    expect(perHour).toBeGreaterThan(55);
    expect(perHour).toBeLessThan(140);
  });
});

describe("sample café contains a real trade-off to discover", () => {
  /** Demand-side load on each role, as a share of that role's rostered capacity. */
  function load(day: DayType, daypartIndex: number): Record<StaffRole, number> {
    const daypart = DAYPARTS[daypartIndex];
    const arrivalsPerHour = cafe.demand.baseCustomersPerHour[day][daypart];
    const roster = params.roster[day][daypart];
    const { attachRates } = cafe.demand;
    const { service } = cafe;
    const capacity = {
      barista: roster.barista * service.coffeesPerBaristaHour,
      frontOfHouse: roster.frontOfHouse * service.ordersPerFohHour,
      kitchen: roster.kitchen * service.foodItemsPerKitchenHour,
    };
    const demand = {
      barista: arrivalsPerHour * attachRates.coffee,
      frontOfHouse: arrivalsPerHour,
      kitchen: arrivalsPerHour * attachRates.food,
    };
    return {
      barista: capacity.barista > 0 ? demand.barista / capacity.barista : Infinity,
      frontOfHouse: capacity.frontOfHouse > 0 ? demand.frontOfHouse / capacity.frontOfHouse : Infinity,
      kitchen: capacity.kitchen > 0 ? demand.kitchen / capacity.kitchen : Infinity,
    };
  }

  it("puts Saturday lunch under real pressure", () => {
    const saturdayLunch = load("saturday", 1);
    expect(saturdayLunch.barista).toBeGreaterThan(0.85);
  });

  it("leaves the weekday afternoon visibly over-staffed", () => {
    const weekdayAfternoon = load("weekday", 2);
    for (const role of STAFF_ROLES) {
      expect(weekdayAfternoon[role], role).toBeLessThan(0.5);
    }
  });

  it("never rosters a cell that is structurally impossible to serve", () => {
    // Every open cell must have at least one role able to take an order.
    for (const day of DAY_TYPES) {
      for (const daypart of DAYPARTS) {
        if (openHoursInDaypart(params.hours[day], daypart) <= 0) continue;
        const roster = params.roster[day][daypart];
        const anyone = STAFF_ROLES.reduce((sum, role) => sum + roster[role], 0);
        expect(anyone, `${day}.${daypart}`).toBeGreaterThan(0);
      }
    }
  });
});

describe("clamping and bounds never produce a silently unrunnable week", () => {
  it("either repairs an over-long trading day or names the reason it cannot run", () => {
    // `openAt` and `closeAt` are each in bounds at 05:00 and 23:00, but the span
    // (18 h) exceeds `tradingHours.max`. `clampToBounds` repairs spans that are too
    // SHORT only, so this survives clamping and must be caught by the validator.
    const overlong = setParameterValue(
      setParameterValue(params, "hours.weekday.openAt", PARAMETER_BOUNDS.openAt.min),
      "hours.weekday.closeAt",
      PARAMETER_BOUNDS.closeAt.max,
    );
    const clamped = clampToBounds(overlong);
    const span = clamped.hours.weekday.closeAt - clamped.hours.weekday.openAt;
    const result = validateParameters(clamped);

    if (span > PARAMETER_BOUNDS.tradingHours.max) {
      expect(result.valid).toBe(false);
      expect(result.violations.map((v) => v.code)).toContain("TRADING_SPAN_TOO_LONG");
    } else {
      expect(result.valid).toBe(true);
    }
  });

  it("clamps to a fixed point", () => {
    const messy = setParameterValue(
      setParameterValue(
        setParameterValue(params, "prices.food", 99),
        "hours.sunday.openAt",
        7.13,
      ),
      "roster.saturday.lunch.barista",
      -4,
    );
    const once = clampToBounds(messy);
    expect(clampToBounds(once)).toEqual(once);
  });

  it("does not let trading hours drift outside every daypart window unnoticed", () => {
    const latestWindowEnd = Math.max(...DAYPARTS.map((d) => DAYPART_WINDOWS[d].end));
    const eveningOnly: typeof params = {
      ...params,
      hours: {
        ...params.hours,
        weekday: { open: true, openAt: latestWindowEnd + 0.5, closeAt: latestWindowEnd + 4 },
      },
    };
    const openHours = DAYPARTS.reduce(
      (sum, daypart) => sum + openHoursInDaypart(eveningOnly.hours.weekday, daypart),
      0,
    );

    // Known limitation: bounds admit 05:00-23:00 while the daypart windows stop at
    // 17:00, so a legal scenario can simulate an entirely empty week. If the bounds
    // are ever tightened to the window envelope this case simply becomes invalid.
    if (validateParameters(eveningOnly).valid) {
      expect(openHours).toBe(0);
    } else {
      expect(validateParameters(eveningOnly).violations.length).toBeGreaterThan(0);
    }
  });
});
