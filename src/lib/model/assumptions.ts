/**
 * Dated Australian assumptions.
 *
 * Every financial, employment and tax number the simulation uses is registered
 * here with a value, a unit, the date it applies from and where it came from, so
 * the interface can show the owner exactly what the model believes and when it
 * needs updating. Entries whose source begins "Modelling assumption" are *not*
 * supported directly by café data.
 *
 * Tradeoff Café is decision support for exploring trade-offs. It is not payroll,
 * tax, legal or financial advice.
 */

import type { Assumption, AssumptionCategory, DayType, EmploymentType } from "./types";

export type AssumptionValue = number | string;

const FAIR_WORK_AWARD =
  "Fair Work Commission — Restaurant Industry Award 2020 (MA000119); rates per the Annual Wage Review 2026 decision";

const MODELLING = "Modelling assumption (not directly supported by café data)";

const VERIFY_BEFORE_PAYROLL =
  "Cross-checked against published 2026–27 award rate summaries, not against the Fair Work Ombudsman pay guide PDF. Confirm the current figure before using it for payroll.";

/**
 * Keyed so the engine can ask for exactly one number and the UI can list them
 * all. Declared `as const` so keys and value literals are statically known.
 */
export const AU_ASSUMPTIONS = {
  /* ---------------- tax ---------------- */
  gstRate: {
    key: "gstRate",
    label: "GST rate",
    value: 0.1,
    unit: "ratio",
    effectiveDate: "2000-07-01",
    source: "A New Tax System (Goods and Services Tax) Act 1999 (Cth)",
    category: "tax",
    note: "Menu prices are entered including GST; the profit and loss uses ex-GST revenue.",
  },
  payrollTaxRate: {
    key: "payrollTaxRate",
    label: "Payroll tax rate applied",
    value: 0,
    unit: "% of wages",
    effectiveDate: "2026-07-01",
    source: "Revenue NSW — payroll tax rates and thresholds",
    category: "tax",
    note: "NSW charges 5.45% only on wages above the $1.2m annual threshold. A single small café is well below it, so this model applies 0%.",
  },
  payrollTaxThresholdNsw: {
    key: "payrollTaxThresholdNsw",
    label: "NSW payroll tax threshold",
    value: 1200000,
    unit: "AUD/year of wages",
    effectiveDate: "2026-07-01",
    source: "Revenue NSW — payroll tax rates and thresholds",
    category: "tax",
    note: "Shown for context; the café's wages bill is compared against it, not taxed by it.",
  },

  /* ---------------- employment ---------------- */
  modernAward: {
    key: "modernAward",
    label: "Modern award applied",
    value: "Restaurant Industry Award 2020 (MA000119)",
    unit: "award",
    effectiveDate: "2020-02-04",
    source: "Fair Work Commission — modern award MA000119",
    category: "employment",
    note: "A café whose principal purpose is serving food and beverages is usually covered by MA000119. Some cafés attached to a hotel or accommodation business fall under the Hospitality Industry (General) Award 2020 (MA000009) instead.",
  },
  annualWageReviewIncrease: {
    key: "annualWageReviewIncrease",
    label: "Annual Wage Review increase applied to award rates",
    value: 4.75,
    unit: "%",
    effectiveDate: "2026-07-01",
    source: "Fair Work Commission — Annual Wage Review 2026 decision",
    category: "employment",
    note: "Applies from the first full pay period on or after 1 July 2026.",
  },
  awardLevel2HourlyRate: {
    key: "awardLevel2HourlyRate",
    label: "Award Level 2 base hourly rate (adult, permanent ordinary hours)",
    value: 27.08,
    unit: "AUD/hour",
    effectiveDate: "2026-07-01",
    source: FAIR_WORK_AWARD,
    category: "employment",
    note: VERIFY_BEFORE_PAYROLL,
  },
  awardLevel3HourlyRate: {
    key: "awardLevel3HourlyRate",
    label: "Award Level 3 base hourly rate (adult, permanent ordinary hours)",
    value: 27.97,
    unit: "AUD/hour",
    effectiveDate: "2026-07-01",
    source: FAIR_WORK_AWARD,
    category: "employment",
    note: VERIFY_BEFORE_PAYROLL,
  },
  awardLevel4HourlyRate: {
    key: "awardLevel4HourlyRate",
    label: "Award Level 4 base hourly rate (adult, permanent ordinary hours)",
    value: 29.45,
    unit: "AUD/hour",
    effectiveDate: "2026-07-01",
    source: FAIR_WORK_AWARD,
    category: "employment",
    note: VERIFY_BEFORE_PAYROLL,
  },
  casualLoading: {
    key: "casualLoading",
    label: "Casual loading",
    value: 0.25,
    unit: "ratio of base rate",
    effectiveDate: "2020-02-04",
    source: "Restaurant Industry Award 2020 (MA000119) cl. 11 — Casual employees",
    category: "employment",
    note: "Already built into the casual penalty multipliers below; it is registered separately so the interface can show it.",
  },
  penaltyWeekdayPermanent: {
    key: "penaltyWeekdayPermanent",
    label: "Monday–Friday multiplier — permanent",
    value: 1,
    unit: "× base rate",
    effectiveDate: "2020-02-04",
    source: "Restaurant Industry Award 2020 (MA000119) cl. 24 — Penalty rates",
    category: "employment",
  },
  penaltyWeekdayCasual: {
    key: "penaltyWeekdayCasual",
    label: "Monday–Friday multiplier — casual",
    value: 1.25,
    unit: "× base rate",
    effectiveDate: "2020-02-04",
    source: "Restaurant Industry Award 2020 (MA000119) cl. 24 — Penalty rates",
    category: "employment",
    note: "Inclusive of the 25% casual loading.",
  },
  penaltySaturdayPermanent: {
    key: "penaltySaturdayPermanent",
    label: "Saturday multiplier — permanent",
    value: 1.25,
    unit: "× base rate",
    effectiveDate: "2020-02-04",
    source: "Restaurant Industry Award 2020 (MA000119) cl. 24 — Penalty rates",
    category: "employment",
  },
  penaltySaturdayCasual: {
    key: "penaltySaturdayCasual",
    label: "Saturday multiplier — casual",
    value: 1.5,
    unit: "× base rate",
    effectiveDate: "2020-02-04",
    source: "Restaurant Industry Award 2020 (MA000119) cl. 24 — Penalty rates",
    category: "employment",
    note: "Inclusive of the casual loading.",
  },
  penaltySundayPermanent: {
    key: "penaltySundayPermanent",
    label: "Sunday multiplier — permanent",
    value: 1.5,
    unit: "× base rate",
    effectiveDate: "2020-02-04",
    source: "Restaurant Industry Award 2020 (MA000119) cl. 24 — Penalty rates",
    category: "employment",
  },
  penaltySundayCasual: {
    key: "penaltySundayCasual",
    label: "Sunday multiplier — casual",
    value: 1.75,
    unit: "× base rate",
    effectiveDate: "2020-02-04",
    source: "Restaurant Industry Award 2020 (MA000119) cl. 24 — Penalty rates",
    category: "employment",
    note: "Secondary summaries disagree: some report 150% for Introductory–Level 2 casuals and 175% for Levels 3–6. This model applies 175% to every role, which is the conservative (higher-cost) reading. Verify against the Fair Work Ombudsman pay guide before payroll.",
  },
  penaltyPublicHolidayPermanent: {
    key: "penaltyPublicHolidayPermanent",
    label: "Public holiday multiplier — permanent",
    value: 2.25,
    unit: "× base rate",
    effectiveDate: "2020-02-04",
    source: "Restaurant Industry Award 2020 (MA000119) cl. 24 — Penalty rates",
    category: "employment",
    note: "Registered for transparency only. One representative trading week contains no public holiday, so this multiplier is never applied.",
  },
  penaltyPublicHolidayCasual: {
    key: "penaltyPublicHolidayCasual",
    label: "Public holiday multiplier — casual",
    value: 2.5,
    unit: "× base rate",
    effectiveDate: "2020-02-04",
    source: "Restaurant Industry Award 2020 (MA000119) cl. 24 — Penalty rates",
    category: "employment",
    note: "Registered for transparency only; not applied in a representative week.",
  },
  casualMinimumEngagementHours: {
    key: "casualMinimumEngagementHours",
    label: "Casual minimum engagement per shift",
    value: 2,
    unit: "hours",
    effectiveDate: "2020-02-04",
    source: "Restaurant Industry Award 2020 (MA000119) cl. 11 — Casual employees",
    category: "employment",
    note: "A roster that puts someone on for less than this raises a warning; the model never silently pads the shift.",
  },
  superannuationGuaranteeRate: {
    key: "superannuationGuaranteeRate",
    label: "Superannuation guarantee",
    value: 0.12,
    unit: "ratio of ordinary time earnings",
    effectiveDate: "2025-07-01",
    source: "Australian Taxation Office — super guarantee percentage",
    category: "employment",
    note: "12% is the final legislated rate and still applies in 2026–27.",
  },
  workersCompensationRate: {
    key: "workersCompensationRate",
    label: "Workers compensation premium",
    value: 0.02,
    unit: "ratio of wages",
    effectiveDate: "2026-07-01",
    source: MODELLING,
    category: "employment",
    note: "Indicative rate for a NSW café or restaurant. Real premiums depend on the insurer's classification, claims history and wages declared.",
  },

  /* ---------------- costs ---------------- */
  cardShareOfSales: {
    key: "cardShareOfSales",
    label: "Share of sales taken by card",
    value: 0.9,
    unit: "ratio of revenue",
    effectiveDate: "2026-07-01",
    source: MODELLING,
    category: "costs",
    note: "Cash is now a small minority of café payments; the exact split is café-specific.",
  },
  cardFeePercent: {
    key: "cardFeePercent",
    label: "Blended merchant service fee",
    value: 1.1,
    unit: "% of card revenue",
    effectiveDate: "2026-07-01",
    source: MODELLING,
    category: "costs",
    note: "A blend of debit and credit acceptance costs on a small-business plan. Charged on revenue including GST, because that is what the customer taps.",
  },
  wasteFactorCoffee: {
    key: "wasteFactorCoffee",
    label: "Waste factor — coffee",
    value: 0.15,
    unit: "ratio of unsold prepared cost",
    effectiveDate: "2026-07-01",
    source: MODELLING,
    category: "costs",
    note: "Coffee is made to order, so only milk left in jugs and purged shots are written off.",
  },
  wasteFactorOtherDrinks: {
    key: "wasteFactorOtherDrinks",
    label: "Waste factor — other drinks",
    value: 0.4,
    unit: "ratio of unsold prepared cost",
    effectiveDate: "2026-07-01",
    source: MODELLING,
    category: "costs",
    note: "Batched juices and syrups spoil; canned and bottled stock carries over.",
  },
  wasteFactorFood: {
    key: "wasteFactorFood",
    label: "Waste factor — food",
    value: 1,
    unit: "ratio of unsold prepared cost",
    effectiveDate: "2026-07-01",
    source: MODELLING,
    category: "costs",
    note: "Prepared café food is not saleable the next day.",
  },
  costOfSalesBenchmarkPercent: {
    key: "costOfSalesBenchmarkPercent",
    label: "Cost of sales benchmark for cafés",
    value: 36,
    unit: "% of revenue ex GST",
    effectiveDate: "2026-07-01",
    source: "Australian Taxation Office — small business benchmarks, cafés and restaurants",
    category: "costs",
    note: "Reference only. Never used in a calculation; shown so the owner can see whether the simulated café is inside the industry range.",
  },
  labourBenchmarkPercent: {
    key: "labourBenchmarkPercent",
    label: "Labour benchmark for cafés",
    value: 35,
    unit: "% of revenue ex GST",
    effectiveDate: "2026-07-01",
    source: MODELLING,
    category: "costs",
    note: "Reference only. Australian café operators commonly quote a healthy range of roughly 30–38% once penalties and superannuation are included.",
  },

  /* ---------------- demand ---------------- */
  referenceFlatWhitePrice: {
    key: "referenceFlatWhitePrice",
    label: "Reference metro flat white price",
    value: 5.6,
    unit: "AUD incl. GST",
    effectiveDate: "2026-07-01",
    source: MODELLING,
    category: "demand",
    note: "Informed by 2026 Australian metropolitan café price reporting, which puts a standard flat white around AUD 5.50–7.00 depending on city and suburb.",
  },
  arrivalPriceElasticity: {
    key: "arrivalPriceElasticity",
    label: "Elasticity of footfall to the overall price index",
    value: -0.3,
    unit: "% change in arrivals per % change in prices",
    effectiveDate: "2026-07-01",
    source: MODELLING,
    category: "demand",
    note: "Kept separate from the per-group elasticities so a price rise does not shrink both the crowd and each basket by the same reasoning twice.",
  },
  priceElasticityCoffee: {
    key: "priceElasticityCoffee",
    label: "Own-price elasticity — coffee",
    value: -0.35,
    unit: "% change in items per % change in price",
    effectiveDate: "2026-07-01",
    source: MODELLING,
    category: "demand",
    note: "Habitual daily coffee is the least price-sensitive line in a café.",
  },
  priceElasticityOtherDrinks: {
    key: "priceElasticityOtherDrinks",
    label: "Own-price elasticity — other drinks",
    value: -0.6,
    unit: "% change in items per % change in price",
    effectiveDate: "2026-07-01",
    source: MODELLING,
    category: "demand",
    note: "Juices, chai and soft drinks are an add-on rather than the reason for the visit, so they give way sooner than coffee.",
  },
  priceElasticityFood: {
    key: "priceElasticityFood",
    label: "Own-price elasticity — food",
    value: -0.75,
    unit: "% change in items per % change in price",
    effectiveDate: "2026-07-01",
    source: MODELLING,
    category: "demand",
    note: "Food is the discretionary part of the basket and the easiest to skip or take elsewhere.",
  },
  demandNoiseCv: {
    key: "demandNoiseCv",
    label: "Day-to-day demand variability",
    value: 0.18,
    unit: "coefficient of variation",
    effectiveDate: "2026-07-01",
    source: MODELLING,
    category: "demand",
    note: "Applied as a lognormal multiplier on each simulated day, standing in for weather, events and school terms.",
  },
  waitToleranceMinutes: {
    key: "waitToleranceMinutes",
    label: "Wait at which half of arrivals walk away",
    value: 6,
    unit: "minutes",
    effectiveDate: "2026-07-01",
    source: MODELLING,
    category: "demand",
    note: "Café queues are short-fuse: most people glance at the line, estimate the wait and leave rather than join it.",
  },
  balkSteepness: {
    key: "balkSteepness",
    label: "Steepness of the walk-away curve",
    value: 1.8,
    unit: "logistic slope per minute",
    effectiveDate: "2026-07-01",
    source: MODELLING,
    category: "demand",
    note: "Probability of walking away is logistic in the expected wait, centred on the wait tolerance.",
  },
  hoursRampMinutes: {
    key: "hoursRampMinutes",
    label: "Opening and closing ramp",
    value: 45,
    unit: "minutes",
    effectiveDate: "2026-07-01",
    source: MODELLING,
    category: "demand",
    note: "The first and last minutes of trading run lighter than the daypart average, so extending hours by 15 minutes adds less than a full quarter-hour of trade.",
  },

  /* ---------------- operations ---------------- */
  coffeesPerBaristaHour: {
    key: "coffeesPerBaristaHour",
    label: "Coffees per barista hour",
    value: 45,
    unit: "drinks/hour",
    effectiveDate: "2026-07-01",
    source: MODELLING,
    category: "operations",
    note: "Sustainable throughput on a two-group machine with a dedicated barista, below the short-burst peak.",
  },
  ordersPerFohHour: {
    key: "ordersPerFohHour",
    label: "Orders per front of house hour",
    value: 55,
    unit: "orders/hour",
    effectiveDate: "2026-07-01",
    source: MODELLING,
    category: "operations",
    note: "Taking an order, taking payment and clearing, at roughly 65 seconds per customer.",
  },
  foodItemsPerKitchenHour: {
    key: "foodItemsPerKitchenHour",
    label: "Food items per kitchen hour",
    value: 28,
    unit: "items/hour",
    effectiveDate: "2026-07-01",
    source: MODELLING,
    category: "operations",
    note: "One cook on a café brunch menu, including plating and pass, at roughly two minutes an item.",
  },
  baristaOrdersPerHourWithoutFoh: {
    key: "baristaOrdersPerHourWithoutFoh",
    label: "Orders a barista can take with no front of house rostered",
    value: 28,
    unit: "orders/hour",
    effectiveDate: "2026-07-01",
    source: MODELLING,
    category: "operations",
    note: "Fallback rule: with nobody on the register the barista serves the counter as well.",
  },
  baristaCoffeePenaltyWithoutFoh: {
    key: "baristaCoffeePenaltyWithoutFoh",
    label: "Coffee throughput while the barista also works the register",
    value: 0.65,
    unit: "× normal throughput",
    effectiveDate: "2026-07-01",
    source: MODELLING,
    category: "operations",
    note: "Stepping away to the register between shots costs roughly a third of espresso throughput.",
  },
  fohFoodItemsPerHourWithoutKitchen: {
    key: "fohFoodItemsPerHourWithoutKitchen",
    label: "Food items front of house can serve with no kitchen rostered",
    value: 10,
    unit: "items/hour",
    effectiveDate: "2026-07-01",
    source: MODELLING,
    category: "operations",
    note: "Fallback rule: with no cook on, food sales are limited to items already prepared and simply handed over.",
  },
} as const satisfies Record<string, Assumption<AssumptionValue>>;

export type AssumptionKey = keyof typeof AU_ASSUMPTIONS;

export const ASSUMPTION_KEYS = Object.keys(AU_ASSUMPTIONS) as AssumptionKey[];

/** Order used by the assumptions sheet so related values sit together. */
export const ASSUMPTION_CATEGORY_ORDER: readonly AssumptionCategory[] = [
  "employment",
  "tax",
  "costs",
  "demand",
  "operations",
];

export const ASSUMPTION_CATEGORY_LABELS: Record<AssumptionCategory, string> = {
  employment: "Employment and wages",
  tax: "Tax",
  costs: "Costs",
  demand: "Demand",
  operations: "Operations",
};

export const DECISION_SUPPORT_DISCLAIMER =
  "Tradeoff Café is decision support for exploring trade-offs. It is not payroll, tax, legal or financial advice.";

/* ------------------------------------------------------------------ *
 * Access
 * ------------------------------------------------------------------ */

export function getAssumption(key: AssumptionKey): Assumption<AssumptionValue> {
  return AU_ASSUMPTIONS[key];
}

/** Throws rather than returning NaN, so a typo can never silently poison a result. */
export function getAssumptionNumber(key: AssumptionKey): number {
  const { value } = AU_ASSUMPTIONS[key];
  if (typeof value !== "number") {
    throw new Error(`Assumption "${key}" is not numeric`);
  }
  return value;
}

export function getAssumptionText(key: AssumptionKey): string {
  const { value } = AU_ASSUMPTIONS[key];
  return typeof value === "string" ? value : String(value);
}

/** Every assumption, grouped-friendly: sorted by category order then label. */
export function listAssumptions(): Assumption<AssumptionValue>[] {
  const all: Assumption<AssumptionValue>[] = ASSUMPTION_KEYS.map((key) => AU_ASSUMPTIONS[key]);
  return all.sort((a, b) => {
    const byCategory =
      ASSUMPTION_CATEGORY_ORDER.indexOf(a.category) - ASSUMPTION_CATEGORY_ORDER.indexOf(b.category);
    return byCategory !== 0 ? byCategory : a.label.localeCompare(b.label);
  });
}

export function listAssumptionsByCategory(
  category: AssumptionCategory,
): Assumption<AssumptionValue>[] {
  return listAssumptions().filter((a) => a.category === category);
}

/** True when this value is a modelling choice rather than a published figure. */
export function isModellingAssumption(assumption: Assumption<AssumptionValue>): boolean {
  return assumption.source.startsWith("Modelling assumption");
}

/* ------------------------------------------------------------------ *
 * Typed getters the engine uses
 * ------------------------------------------------------------------ */

export const gstRate = (): number => getAssumptionNumber("gstRate");
export const superannuationGuaranteeRate = (): number =>
  getAssumptionNumber("superannuationGuaranteeRate");
export const casualLoadingRate = (): number => getAssumptionNumber("casualLoading");
export const workersCompensationRate = (): number => getAssumptionNumber("workersCompensationRate");
export const payrollTaxRate = (): number => getAssumptionNumber("payrollTaxRate") / 100;
export const casualMinimumEngagementHours = (): number =>
  getAssumptionNumber("casualMinimumEngagementHours");
export const awardName = (): string => getAssumptionText("modernAward");

/**
 * Everything charged on top of the penalty-inclusive wage: superannuation,
 * workers compensation and payroll tax. Applied multiplicatively by the engine.
 */
export function labourOnCostRate(): number {
  return superannuationGuaranteeRate() + workersCompensationRate() + payrollTaxRate();
}

const PENALTY_MULTIPLIERS: Record<DayType, Record<EmploymentType, number>> = {
  weekday: {
    partTime: getAssumptionNumber("penaltyWeekdayPermanent"),
    casual: getAssumptionNumber("penaltyWeekdayCasual"),
  },
  saturday: {
    partTime: getAssumptionNumber("penaltySaturdayPermanent"),
    casual: getAssumptionNumber("penaltySaturdayCasual"),
  },
  sunday: {
    partTime: getAssumptionNumber("penaltySundayPermanent"),
    casual: getAssumptionNumber("penaltySundayCasual"),
  },
};

/** Multiplier on the permanent base hourly rate; casual figures include the loading. */
export function penaltyMultiplier(dayType: DayType, employmentType: EmploymentType): number {
  return PENALTY_MULTIPLIERS[dayType][employmentType];
}

/** Award base rate for a classification level used by the sample café's roles. */
export function awardHourlyRate(level: 2 | 3 | 4): number {
  const key = (["awardLevel2HourlyRate", "awardLevel3HourlyRate", "awardLevel4HourlyRate"] as const)[
    level - 2
  ];
  return getAssumptionNumber(key);
}
