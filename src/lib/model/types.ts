/**
 * Tradeoff Café — the whole typed domain.
 *
 * Everything the engine computes and the interface renders is described here so
 * that UI code never has to invent a number, a label or a unit. Pure TypeScript:
 * no React, Next, zustand or DOM.
 */

/* ------------------------------------------------------------------ *
 * Fixed dimensions of the model
 * ------------------------------------------------------------------ */

export type DayType = "weekday" | "saturday" | "sunday";
export type Daypart = "morning" | "lunch" | "afternoon";
export type ProductGroup = "coffee" | "otherDrinks" | "food";
export type StaffRole = "barista" | "frontOfHouse" | "kitchen";

export const DAY_TYPES: readonly DayType[] = ["weekday", "saturday", "sunday"];
export const DAYPARTS: readonly Daypart[] = ["morning", "lunch", "afternoon"];
export const PRODUCT_GROUPS: readonly ProductGroup[] = ["coffee", "otherDrinks", "food"];
export const STAFF_ROLES: readonly StaffRole[] = ["barista", "frontOfHouse", "kitchen"];

/** One representative trading week: five weekday-days, one Saturday, one Sunday. */
export const DAYS_PER_WEEK: Record<DayType, number> = {
  weekday: 5,
  saturday: 1,
  sunday: 1,
};

/**
 * Daypart windows in decimal hours. Fixed (not owner-editable) so that two
 * scenarios are always compared over the same clock windows; trading hours then
 * decide how much of each window is actually open.
 */
export const DAYPART_WINDOWS: Record<Daypart, { start: number; end: number }> = {
  morning: { start: 6, end: 11 },
  lunch: { start: 11, end: 14 },
  afternoon: { start: 14, end: 17 },
};

export const DAY_TYPE_LABELS: Record<DayType, string> = {
  weekday: "Weekday",
  saturday: "Saturday",
  sunday: "Sunday",
};

export const DAYPART_LABELS: Record<Daypart, string> = {
  morning: "Morning",
  lunch: "Lunch",
  afternoon: "Afternoon",
};

export const PRODUCT_GROUP_LABELS: Record<ProductGroup, string> = {
  coffee: "Coffee",
  otherDrinks: "Other drinks",
  food: "Food",
};

export const STAFF_ROLE_LABELS: Record<StaffRole, string> = {
  barista: "Barista",
  frontOfHouse: "Front of house",
  kitchen: "Kitchen",
};

/* ------------------------------------------------------------------ *
 * Controllable parameters (what the owner or an agent may change)
 * ------------------------------------------------------------------ */

/** Decimal hours 0–24 on 15-minute steps. `open: false` closes the day entirely. */
export interface TradingHours {
  open: boolean;
  openAt: number;
  closeAt: number;
}

export type HoursByDay = Record<DayType, TradingHours>;

/** Headcount of each role on shift during that daypart. */
export type Roster = Record<DayType, Record<Daypart, Record<StaffRole, number>>>;

/** Average AUD per item, including GST — the number printed on the menu board. */
export type Prices = Record<ProductGroup, number>;

/** Multiplier of forecast demand prepared ahead of service (1.0 = prep to forecast). */
export type PrepLevels = Record<ProductGroup, number>;

export interface ScenarioParameters {
  prices: Prices;
  hours: HoursByDay;
  roster: Roster;
  prep: PrepLevels;
}

/**
 * Dot-notated address of one parameter leaf, e.g. `"prices.coffee"`,
 * `"hours.sunday.openAt"`, `"roster.weekday.morning.barista"`, `"prep.food"`.
 * A lock on a prefix locks everything beneath it.
 */
export type ParameterPath = string;

/** What kind of leaf a path addresses — lets operations build JSON Schema later. */
export type ParameterKind = "price" | "tradingOpen" | "tradingTime" | "headcount" | "prep";

export interface ParameterBounds {
  min: number;
  max: number;
  step: number;
}

export interface ParameterPathInfo {
  path: ParameterPath;
  kind: ParameterKind;
  label: string;
  /** Absent only for the boolean `hours.<day>.open` leaf. */
  bounds?: ParameterBounds;
  integer: boolean;
}

export interface ParameterBoundsRegistry {
  prices: Record<ProductGroup, ParameterBounds>;
  headcount: Record<StaffRole, ParameterBounds>;
  openAt: ParameterBounds;
  closeAt: ParameterBounds;
  prep: Record<ProductGroup, ParameterBounds>;
  /** A trading day must be at least this long and at most this long when open. */
  tradingHours: ParameterBounds;
  /** Simulation runs per `runSimulation` call. */
  runs: ParameterBounds;
}

/**
 * Bounds are deliberately generous: they exist to keep the simulation and the
 * UI sane (no negative prices, no 40-person cafés), not to express the owner's
 * preferences. Preferences live in `OwnerConstraints`, which produce soft
 * violations instead of rejections.
 */
export const PARAMETER_BOUNDS: ParameterBoundsRegistry = {
  prices: {
    coffee: { min: 3, max: 12, step: 0.1 },
    otherDrinks: { min: 3, max: 15, step: 0.1 },
    food: { min: 5, max: 35, step: 0.5 },
  },
  headcount: {
    barista: { min: 0, max: 6, step: 1 },
    frontOfHouse: { min: 0, max: 6, step: 1 },
    kitchen: { min: 0, max: 4, step: 1 },
  },
  // Trading times are bounded by the daypart grid, not by licensing: the demand
  // model only carries rates for 06:00–17:00 (`DAYPART_WINDOWS`), so hours the
  // registry admits outside that envelope could only ever be simulated as empty.
  // Bounding them here is the one place that cannot be forgotten. The engine
  // still charges rostered labour for any stray open hour and warns about it —
  // see docs/DECISIONS.md (trading hours restricted to the daypart grid).
  openAt: { min: 6, max: 16, step: 0.25 },
  closeAt: { min: 7, max: 17, step: 0.25 },
  prep: {
    coffee: { min: 0.5, max: 2, step: 0.05 },
    otherDrinks: { min: 0.5, max: 2, step: 0.05 },
    food: { min: 0.5, max: 2, step: 0.05 },
  },
  // 06:00–17:00 is eleven hours; a longer day cannot be expressed by the pair of
  // clock bounds above, so the span cap matches them exactly.
  tradingHours: { min: 1, max: 11, step: 0.25 },
  runs: { min: 1, max: 200, step: 1 },
};

/* ------------------------------------------------------------------ *
 * Owner constraints and scenarios
 * ------------------------------------------------------------------ */

export interface OwnerConstraints {
  maxAverageWaitMinutes?: number;
  minWeeklyOperatingProfit?: number; // AUD
  maxLabourPercentOfRevenue?: number; // 0–100
  maxWastePercentOfCostOfSales?: number; // 0–100
  maxStaffUtilisation?: number; // 0–1
  maxCustomersLostPercent?: number; // 0–100
  mustOpen?: DayType[];
}

export interface Scenario {
  id: string; // "baseline" is reserved for the owner's current operation
  name: string;
  notes?: string;
  params: ScenarioParameters;
  createdAt: string; // ISO
  updatedAt: string; // ISO
  isBaseline: boolean;
}

/* ------------------------------------------------------------------ *
 * The café itself (inputs the owner supplies once, not scenario levers)
 * ------------------------------------------------------------------ */

export type AustralianState = "NSW" | "VIC" | "QLD" | "SA" | "WA" | "TAS" | "NT" | "ACT";

export interface CafeDemandModel {
  /** Customers arriving per open hour at `referencePrices`, before noise and balking. */
  baseCustomersPerHour: Record<DayType, Record<Daypart, number>>;
  /** Prices at which `baseCustomersPerHour` and `attachRates` were observed (incl. GST). */
  referencePrices: Prices;
  /**
   * Elasticity of *footfall* with respect to the overall (spend-weighted) price
   * index. Kept separate from `priceElasticity` so raising one group's price
   * does not both shrink the crowd and shrink the basket twice over.
   */
  arrivalPriceElasticity: number;
  /**
   * Own-price elasticity of items per served customer, per group (negative).
   * `attach_g = attachRates_g × (price_g / referencePrice_g) ** elasticity_g`.
   */
  priceElasticity: Record<ProductGroup, number>;
  /** Items of each group bought by an average served customer at reference prices. */
  attachRates: Record<ProductGroup, number>;
  /**
   * Price index at which customers start defecting to a competitor.
   *
   * Below it, footfall follows the constant elasticity above. A constant
   * elasticity alone is only credible near the observed prices: an inelastic
   * exponent extrapolated far enough says a café can double its prices and keep
   * most of its customers, which no suburban café can. Past this index the
   * substitution term below takes over.
   */
  competitorPriceTolerance: number;
  /**
   * Curvature of that defection. Footfall is multiplied by
   * `exp(-steepness × (index − tolerance)²)` once the index passes the tolerance,
   * so the loss accelerates the further prices drift above the local going rate.
   */
  competitorSubstitutionSteepness: number;
  /** Coefficient of variation of the daily lognormal demand multiplier. */
  demandNoiseCv: number;
  /**
   * Share of arrivals who came *for the coffee* and walk straight back out if the
   * espresso machine is dark. Without this a café that cannot make coffee still
   * counts those people as served, which makes losing the last barista look like
   * a speed-up. 0–1.
   */
  coffeeLedShare: number;
  /** Share of arrivals who came *for the food* and leave when the tray is empty. 0–1. */
  foodLedShare: number;
  /** Expected wait at which half of arrivals balk (walk away). */
  waitToleranceMinutes: number;
  /** Logistic steepness of the balking curve around `waitToleranceMinutes`. */
  balkSteepness: number;
  /** First and last minutes of trading run lighter than the daypart average. */
  hoursRampMinutes: number;
}

export interface CafeServiceFallback {
  /** Orders a barista can also take when no front of house is rostered. */
  baristaOrdersPerHourWithoutFoh: number;
  /** Coffee throughput multiplier while a barista is also on the register. */
  baristaCoffeePenaltyWithoutFoh: number;
  /** Front of house can plate/hand out ready-made items when no cook is on. */
  fohFoodItemsPerHourWithoutKitchen: number;
  /**
   * Coffees the whole café can turn out with no barista rostered but somebody
   * else on the floor — a café total, not a per-person rate, because there is one
   * machine and whoever steps onto it is not trained on it. Must sit well below
   * `coffeesPerBaristaHour` so rostering a barista always speeds the café up.
   */
  fohCoffeesPerHourWithoutBarista: number;
  /** With no kitchen, food sales are capped by what was prepared ahead. */
  kitchenlessFoodFromPreparedOnly: boolean;
}

export interface CafeServiceModel {
  coffeesPerBaristaHour: number;
  ordersPerFohHour: number;
  foodItemsPerKitchenHour: number;
  fallback: CafeServiceFallback;
}

export interface CafeCostModel {
  /** Ex-GST cost per item sold, including packaging. */
  unitCost: Record<ProductGroup, number>;
  /** Share of an unsold prepared item's cost that is actually written off. */
  wasteFactor: Record<ProductGroup, number>;
  cardShareOfSales: number; // 0–1 of revenue taken on card
  cardFeePercent: number; // % of card revenue
}

export type OverheadKey =
  | "rent"
  | "utilities"
  | "insurance"
  | "softwareAndPos"
  | "marketing"
  | "cleaningAndSupplies"
  | "ownerDrawings"
  | "other";

export const OVERHEAD_KEYS: readonly OverheadKey[] = [
  "rent",
  "utilities",
  "insurance",
  "softwareAndPos",
  "marketing",
  "cleaningAndSupplies",
  "ownerDrawings",
  "other",
];

export const OVERHEAD_LABELS: Record<OverheadKey, string> = {
  rent: "Rent and outgoings",
  utilities: "Utilities",
  insurance: "Insurance",
  softwareAndPos: "Software and POS",
  marketing: "Marketing",
  cleaningAndSupplies: "Cleaning and supplies",
  ownerDrawings: "Owner's drawings",
  other: "Repairs, fees and other",
};

/** Weekly fixed overheads in AUD ex GST. Card fees are variable and computed. */
export type WeeklyOverheads = Record<OverheadKey, number>;

export type EmploymentType = "casual" | "partTime";

export interface StaffRoleProfile {
  classificationLabel: string;
  /** Permanent ordinary-hours award rate; loading and penalties are applied by the engine. */
  baseHourlyRate: number;
  employmentType: EmploymentType;
}

export interface CafeProfile {
  id: string;
  name: string;
  suburb: string;
  state: AustralianState;
  description: string;
  sizeLabel: string;
  demand: CafeDemandModel;
  service: CafeServiceModel;
  costs: CafeCostModel;
  overheads: WeeklyOverheads;
  staff: Record<StaffRole, StaffRoleProfile>;
}

/* ------------------------------------------------------------------ *
 * Assumptions registry
 * ------------------------------------------------------------------ */

export type AssumptionCategory = "employment" | "tax" | "demand" | "operations" | "costs";

export interface Assumption<T = number> {
  key: string;
  label: string;
  value: T;
  unit: string;
  effectiveDate: string; // ISO date the value applies from
  source: string;
  category: AssumptionCategory;
  note?: string;
}

/* ------------------------------------------------------------------ *
 * Metrics
 * ------------------------------------------------------------------ */

/**
 * One (dayType, daypart) cell of the week. `queueSeries` is what the café
 * visualisation draws, so it is sampled on a fixed 15-minute grid.
 *
 * Counting fields (arrivals, served, lost, items, revenue, staffHours) are
 * **weekly totals** — a weekday cell already covers all five weekday-days — so
 * summing the cells gives the week. Rate-like fields (hoursOpen, staffing,
 * utilisation, waits, queueSeries) describe a single representative day of that
 * type — including the peaks (`maxWaitMinutes`, `maxQueue`), which average each
 * simulated day's own peak rather than taking the worst day of the week. Maxing
 * across the five weekday-days would make a weekday cell look busier than a
 * Saturday cell that genuinely has more people in it, purely because it was
 * sampled five times.
 */
export interface CellMetrics {
  dayType: DayType;
  daypart: Daypart;
  /** Days of the week this cell represents: 5 for weekday, 1 for Sat/Sun. */
  days: number;
  /** Open hours inside this daypart window on one day of this type. */
  hoursOpen: number;
  arrivals: number;
  served: number;
  lost: number;
  /** Balked at the queue. `lost` is the sum of the three `lostTo*` fields. */
  lostToWait: number;
  /** Still waiting when the doors shut. */
  lostToCapacity: number;
  /** Left because what they came for could not be made or had run out. */
  lostToUnavailable: number;
  avgWaitMinutes: number;
  /** Longest wait on a representative day of this type: the days' peaks averaged,
   *  weighted by customers served, so a day nobody came to cannot pull the peak
   *  below `avgWaitMinutes`. */
  maxWaitMinutes: number;
  /** Longest queue on a representative day, averaged the same way and weighted by
   *  arrivals. */
  maxQueue: number;
  /** Queue length every 15 minutes across the open part of the window; empty when closed. */
  queueSeries: number[];
  itemsDemanded: Record<ProductGroup, number>;
  itemsSold: Record<ProductGroup, number>;
  itemsPrepared: Record<ProductGroup, number>;
  itemsWasted: Record<ProductGroup, number>;
  revenueIncGst: number;
  staffHours: Record<StaffRole, number>;
  utilisation: Record<StaffRole, number>; // 0–1
  staffing: Record<StaffRole, number>; // headcount on shift
}

export interface LabourByRole {
  hours: number;
  cost: number;
}

export interface WorstWaitCell {
  dayType: DayType;
  daypart: Daypart;
  avgWaitMinutes: number;
}

/* ------------------------------------------------------------------ *
 * The working: the profit and loss with its arithmetic left showing
 * ------------------------------------------------------------------ */

/**
 * `ProfitAndLossWorking` carries **every** number needed to print the profit and
 * loss line by line — each multiplicand as well as each product, each rate as
 * well as each amount it produced. The interface (and an agent reading
 * `readMetrics` at `"full"` detail) can therefore show the owner the whole
 * calculation without multiplying, dividing or summing anything itself, which is
 * the only way the printed working can be guaranteed to be the arithmetic the
 * engine actually did.
 *
 * Nothing here is a new measurement: every field is either a figure already in
 * `RunMetrics`, an input it was computed from, or a dated assumption. Averaging
 * a working across runs is element-wise on the numeric leaves; the constants
 * (prices, rates, labels, unit costs, fixed overheads) are the same in every run
 * and are carried across as they are.
 */
export interface WorkingRevenueGroup {
  itemsSold: number;
  /** Menu price including GST, as the owner set it. */
  price: number;
  /** `itemsSold × price`. */
  incGst: number;
}

export interface WorkingRevenue {
  byGroup: Record<ProductGroup, WorkingRevenueGroup>;
  /** Sum of `byGroup[*].incGst` — the takings. */
  incGst: number;
  gstRate: number;
  /** `1 + gstRate`, so the ledger can print "÷ 1.10" without doing the sum. */
  gstDivisor: number;
  gst: number;
  exGst: number;
}

export interface WorkingCostOfSalesGroup {
  itemsSold: number;
  /** Ex-GST cost of one item, including packaging. */
  unitCost: number;
  /** `itemsSold × unitCost`. */
  soldCost: number;
  /** Items written off — the unsold prepared count *after* the waste factor. */
  itemsWasted: number;
  /** Share of an unsold prepared item that is genuinely unrecoverable, 0–1. */
  wasteFactor: number;
  /** `itemsWasted × unitCost`. */
  wasteCost: number;
  total: number;
}

export interface WorkingCostOfSales {
  byGroup: Record<ProductGroup, WorkingCostOfSalesGroup>;
  total: number;
  wasteCost: number;
}

export interface WorkingLabourRole {
  classificationLabel: string;
  employmentType: EmploymentType;
  /** Permanent ordinary-hours award rate, before loading and penalties. */
  baseHourlyRate: number;
  hours: number;
  /** Where those hours fell, which is what makes the blended multiplier explicable. */
  hoursByDayType: Record<DayType, number>;
  /** `hours × baseHourlyRate`. */
  ordinaryWages: number;
  /** What the casual loading and the weekend penalties added on top. */
  penaltyLoading: number;
  /** `ordinaryWages + penaltyLoading` — the base superannuation and on-costs are charged on. */
  penaltyInclusive: number;
  superannuation: number;
  /** Workers compensation and payroll tax. */
  onCosts: number;
  total: number;
}

export interface WorkingLabour {
  byRole: Record<StaffRole, WorkingLabourRole>;
  superannuationRate: number;
  onCostRate: number;
  /** The dated award multipliers, by day type and employment type. */
  penaltyMultiplier: Record<DayType, Record<EmploymentType, number>>;
  hours: number;
  ordinaryWages: number;
  penaltyLoading: number;
  superannuation: number;
  onCosts: number;
  total: number;
  /** 0 when there is no revenue — a placeholder, not a measurement. */
  percentOfRevenueExGst: number;
}

export interface WorkingCardFees {
  revenueIncGst: number;
  /** Share of takings tapped rather than paid in cash, 0–1. */
  cardShareOfSales: number;
  /** `revenueIncGst × cardShareOfSales`. */
  cardRevenue: number;
  /** Merchant service fee, in percentage points of card revenue. */
  cardFeePercent: number;
  /** `cardRevenue × cardFeePercent / 100`. */
  variable: number;
}

export interface WorkingOverheads {
  fixed: Record<OverheadKey, number>;
  fixedTotal: number;
  cardFees: WorkingCardFees;
  total: number;
}

export interface WorkingOperatingProfit {
  revenueExGst: number;
  costOfSales: number;
  labour: number;
  overheads: number;
  /** `revenueExGst − costOfSales − labour − overheads`. */
  value: number;
  /** 0 when there is no revenue — a placeholder, not a measurement. */
  marginPercent: number;
}

export interface ProfitAndLossWorking {
  revenue: WorkingRevenue;
  costOfSales: WorkingCostOfSales;
  labour: WorkingLabour;
  overheads: WorkingOverheads;
  operatingProfit: WorkingOperatingProfit;
}

/** The full result of one seeded week. Every headline figure is derived from here. */
export interface RunMetrics {
  seed: number;
  revenue: {
    incGst: number;
    exGst: number;
    gst: number;
    byGroup: Record<ProductGroup, number>; // ex GST
  };
  costOfSales: {
    total: number;
    byGroup: Record<ProductGroup, number>;
    wasteCost: number;
  };
  labour: {
    total: number;
    hours: number;
    byRole: Record<StaffRole, LabourByRole>;
    superannuation: number;
    /** Extra cost created by casual loading and weekend penalty multipliers. */
    penaltyLoading: number;
    /** Workers compensation and payroll tax. */
    onCosts: number;
  };
  overheads: {
    total: number;
    fixed: number;
    variable: number; // card fees
  };
  operatingProfit: number;
  operatingMarginPercent: number;
  labourPercentOfRevenue: number;
  /**
   * The same profit and loss with its arithmetic left showing — every
   * multiplicand, rate and subtotal the figures above were built from. Nothing
   * new is measured here; see `ProfitAndLossWorking`.
   */
  working: ProfitAndLossWorking;
  customers: {
    arrivals: number;
    served: number;
    lost: number;
    lostPercent: number;
  };
  wait: {
    avgMinutes: number;
    p90Minutes: number;
    worstCell: WorstWaitCell | null;
  };
  utilisation: Record<StaffRole, number>;
  waste: {
    itemsByGroup: Record<ProductGroup, number>;
    cost: number;
    /** What each group's waste cost, at unit cost. Sums to `cost`. */
    costByGroup: Record<ProductGroup, number>;
    percentOfCostOfSales: number;
  };
  cells: CellMetrics[];
  /**
   * Anything the run could not model faithfully and refused to drop silently —
   * today, trading hours outside `DAYPART_WINDOWS`, whose rostered labour is
   * charged but whose trade is not simulated. Empty on a well-formed week.
   */
  warnings: string[];
}

/**
 * The flat headline set. Every value is a plain number so that deltas,
 * constraint checks and agent-readable output can be written generically
 * against `keyof MetricsSummary` without special-casing nested shapes.
 */
export type MetricKey =
  | "revenueIncGst"
  | "revenueExGst"
  | "gst"
  | "costOfSales"
  | "grossProfit"
  | "labourCost"
  | "labourPercentOfRevenue"
  | "overheads"
  | "operatingProfit"
  | "operatingMarginPercent"
  | "customersArrived"
  | "customersServed"
  | "customersLost"
  | "customersLostPercent"
  | "avgWaitMinutes"
  | "p90WaitMinutes"
  | "maxQueue"
  | "wasteCost"
  | "wastePercentOfCostOfSales"
  | "itemsSold"
  | "itemsUnmet"
  | "staffHours"
  | "staffHoursBarista"
  | "staffHoursFrontOfHouse"
  | "staffHoursKitchen"
  | "utilisationOverall"
  | "utilisationBarista"
  | "utilisationFrontOfHouse"
  | "utilisationKitchen"
  | "revenuePerLabourHour";

export const METRIC_KEYS: readonly MetricKey[] = [
  "revenueIncGst",
  "revenueExGst",
  "gst",
  "costOfSales",
  "grossProfit",
  "labourCost",
  "labourPercentOfRevenue",
  "overheads",
  "operatingProfit",
  "operatingMarginPercent",
  "customersArrived",
  "customersServed",
  "customersLost",
  "customersLostPercent",
  "avgWaitMinutes",
  "p90WaitMinutes",
  "maxQueue",
  "wasteCost",
  "wastePercentOfCostOfSales",
  "itemsSold",
  "itemsUnmet",
  "staffHours",
  "staffHoursBarista",
  "staffHoursFrontOfHouse",
  "staffHoursKitchen",
  "utilisationOverall",
  "utilisationBarista",
  "utilisationFrontOfHouse",
  "utilisationKitchen",
  "revenuePerLabourHour",
];

/** All figures are for one representative trading week. */
/**
 * Every field is finite, always — the engine sanitises its inputs so a summary
 * can be rendered without guards.
 *
 * The ratio metrics (`operatingMarginPercent`, `labourPercentOfRevenue`,
 * `customersLostPercent`, `wastePercentOfCostOfSales`, `revenuePerLabourHour`
 * and the utilisations) are **0 when their denominator is 0**: a placeholder
 * standing in for "undefined", not a measurement. A week with no revenue has no
 * margin, not a margin of zero. Anything that turns these into words or tiles
 * must check the denominator first — `explain.describeSummary` drops the clause,
 * and a UI should render an em dash. Losing that check is how a $5,240 loss came
 * to be described as breaking even.
 */
export type MetricsSummary = Record<MetricKey, number>;

export type MetricFormat = "aud" | "percent" | "minutes" | "count" | "ratio" | "hours";
export type BetterWhen = "higher" | "lower" | "neutral";

export interface MetricLabel {
  label: string;
  unit: string;
  betterWhen: BetterWhen;
  format: MetricFormat;
}

/**
 * Lets any surface (stat tile, comparison table, agent response) render a
 * metric it has never heard of: name it, unit it, and say which way is better.
 */
export const METRIC_LABELS: Record<MetricKey, MetricLabel> = {
  revenueIncGst: { label: "Revenue (incl. GST)", unit: "AUD/week", betterWhen: "higher", format: "aud" },
  revenueExGst: { label: "Revenue (ex GST)", unit: "AUD/week", betterWhen: "higher", format: "aud" },
  gst: { label: "GST collected", unit: "AUD/week", betterWhen: "neutral", format: "aud" },
  costOfSales: { label: "Cost of sales", unit: "AUD/week", betterWhen: "lower", format: "aud" },
  grossProfit: { label: "Gross profit", unit: "AUD/week", betterWhen: "higher", format: "aud" },
  labourCost: { label: "Labour cost", unit: "AUD/week", betterWhen: "lower", format: "aud" },
  labourPercentOfRevenue: { label: "Labour share of revenue", unit: "%", betterWhen: "lower", format: "percent" },
  overheads: { label: "Overheads", unit: "AUD/week", betterWhen: "lower", format: "aud" },
  operatingProfit: { label: "Operating profit", unit: "AUD/week", betterWhen: "higher", format: "aud" },
  operatingMarginPercent: { label: "Operating margin", unit: "%", betterWhen: "higher", format: "percent" },
  customersArrived: { label: "Customers arrived", unit: "customers/week", betterWhen: "higher", format: "count" },
  customersServed: { label: "Customers served", unit: "customers/week", betterWhen: "higher", format: "count" },
  customersLost: { label: "Customers lost", unit: "customers/week", betterWhen: "lower", format: "count" },
  customersLostPercent: { label: "Customers lost", unit: "%", betterWhen: "lower", format: "percent" },
  avgWaitMinutes: { label: "Average wait", unit: "min", betterWhen: "lower", format: "minutes" },
  p90WaitMinutes: { label: "90th percentile wait", unit: "min", betterWhen: "lower", format: "minutes" },
  maxQueue: { label: "Longest queue", unit: "people", betterWhen: "lower", format: "count" },
  wasteCost: { label: "Waste cost", unit: "AUD/week", betterWhen: "lower", format: "aud" },
  wastePercentOfCostOfSales: { label: "Waste share of cost of sales", unit: "%", betterWhen: "lower", format: "percent" },
  itemsSold: { label: "Items sold", unit: "items/week", betterWhen: "higher", format: "count" },
  // Items a served customer asked for and did not get — food once the tray is
  // empty, drinks once the batch is gone. Customers who leave because a whole
  // product group is off show up in `customersLost` instead, not here.
  itemsUnmet: {
    label: "Items asked for but not served",
    unit: "items/week",
    betterWhen: "lower",
    format: "count",
  },
  staffHours: { label: "Staff hours", unit: "h/week", betterWhen: "neutral", format: "hours" },
  staffHoursBarista: { label: "Barista hours", unit: "h/week", betterWhen: "neutral", format: "hours" },
  staffHoursFrontOfHouse: { label: "Front of house hours", unit: "h/week", betterWhen: "neutral", format: "hours" },
  staffHoursKitchen: { label: "Kitchen hours", unit: "h/week", betterWhen: "neutral", format: "hours" },
  utilisationOverall: { label: "Staff utilisation", unit: "0–1", betterWhen: "neutral", format: "ratio" },
  utilisationBarista: { label: "Barista utilisation", unit: "0–1", betterWhen: "neutral", format: "ratio" },
  utilisationFrontOfHouse: { label: "Front of house utilisation", unit: "0–1", betterWhen: "neutral", format: "ratio" },
  utilisationKitchen: { label: "Kitchen utilisation", unit: "0–1", betterWhen: "neutral", format: "ratio" },
  revenuePerLabourHour: { label: "Revenue per labour hour", unit: "AUD/h", betterWhen: "higher", format: "aud" },
};

/**
 * The band a roster is comfortable in. Below it people are paid to wait; above
 * it the queue is absorbing the slack and service quality is the thing paying.
 * A guidance range, not a rule: the owner's own limit is
 * `OwnerConstraints.maxStaffUtilisation`.
 */
export const UTILISATION_GUIDANCE = { healthyMin: 0.6, healthyMax: 0.8 } as const;

export const UTILISATION_METRIC_BY_ROLE: Record<StaffRole, MetricKey> = {
  barista: "utilisationBarista",
  frontOfHouse: "utilisationFrontOfHouse",
  kitchen: "utilisationKitchen",
};

export const STAFF_HOURS_METRIC_BY_ROLE: Record<StaffRole, MetricKey> = {
  barista: "staffHoursBarista",
  frontOfHouse: "staffHoursFrontOfHouse",
  kitchen: "staffHoursKitchen",
};

/* ------------------------------------------------------------------ *
 * Constraint violations, deltas and simulation results
 * ------------------------------------------------------------------ */

export type ViolationSeverity = "hard" | "soft";

/**
 * Where a rule came from. It matters in the prose: an award minimum engagement is
 * not something the owner chose and must never be described as their own
 * preference, or they will simply switch it off.
 */
export type ViolationSource = "owner" | "award" | "structural";

export interface ConstraintViolation {
  code: string;
  severity: ViolationSeverity;
  /** Omitted by older producers; consumers fall back to classifying by `code`. */
  source?: ViolationSource;
  message: string;
  metric?: MetricKey;
  actual?: number;
  limit?: number;
  path?: ParameterPath;
}

export type DeltaDirection = "better" | "worse" | "same";

export interface MetricDelta {
  metric: MetricKey;
  label: string;
  unit: string;
  reference: number;
  candidate: number;
  delta: number;
  /** Null when the reference is zero, so the UI never prints "Infinity%". */
  deltaPercent: number | null;
  direction: DeltaDirection;
  sentence: string;
}

export interface SimulationResult {
  scenarioId: string;
  /** Snapshot of the parameters that produced this result, so it can go stale safely. */
  params: ScenarioParameters;
  runs: number;
  seed: number;
  computedAt: string; // ISO
  summary: MetricsSummary; // mean across runs
  p10: Partial<MetricsSummary>;
  p90: Partial<MetricsSummary>;
  /** Mean cell metrics across runs; `queueSeries` averaged element-wise. */
  meanCells: CellMetrics[];
  /**
   * The line-by-line profit and loss, averaged across runs the same way
   * `summary` is: element-wise on every numeric leaf, with the constants
   * (prices, rates, labels, unit costs, fixed overheads) carried across as they
   * are because they are identical in every run.
   */
  working: ProfitAndLossWorking;
  perRun: MetricsSummary[];
  /** Mean cost of the waste in each product group, in AUD per week. */
  wasteCostByGroup: Record<ProductGroup, number>;
  /** Wall-clock time the runs took, in milliseconds. */
  durationMs: number;
  violations: ConstraintViolation[];
  warnings: string[];
}

/* ------------------------------------------------------------------ *
 * Small shared utility type
 * ------------------------------------------------------------------ */

/** Patch shape for `setParameters`: any subset of the parameter tree. */
export type DeepPartial<T> = {
  [K in keyof T]?: T[K] extends object ? DeepPartial<T[K]> : T[K];
};
