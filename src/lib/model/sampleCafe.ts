/**
 * The café the prototype opens with: a busy, coffee-led inner-west Sydney shop.
 *
 * The numbers are chosen so the baseline is *viable but improvable* — it turns a
 * small weekly profit with labour in the high-30s as a share of revenue, while
 * Saturday lunch is visibly under-staffed and the weekday afternoon is visibly
 * over-staffed. That gives an owner (or an agent) something real to trade off.
 *
 * Every Australian financial value is read from the assumptions registry so it
 * appears exactly once in the codebase.
 */

import {
  awardHourlyRate,
  getAssumptionNumber,
} from "./assumptions";
import type {
  CafeProfile,
  OwnerConstraints,
  ParameterPath,
  ScenarioParameters,
} from "./types";

export const SAMPLE_CAFE: CafeProfile = {
  id: "sample-marrickville",
  name: "Wicks Lane Coffee",
  suburb: "Marrickville",
  state: "NSW",
  description:
    "A 34-seat corner café on a busy Marrickville walking route, five minutes from the station. " +
    "Weekday trade is coffee-led and relentless between seven and nine; weekends are slower to " +
    "start but sit longer and order far more food. The owner works the floor most days and takes " +
    "a modest weekly drawing, which the model treats as a fixed cost.",
  sizeLabel: "Small independent café — 34 seats, two-group machine",

  demand: {
    // Customers per open hour at reference prices, before noise and walk-aways.
    baseCustomersPerHour: {
      weekday: { morning: 57, lunch: 34, afternoon: 16 },
      saturday: { morning: 60, lunch: 44, afternoon: 22 },
      sunday: { morning: 54, lunch: 40, afternoon: 20 },
    },
    referencePrices: { coffee: 5.6, otherDrinks: 7.2, food: 14 },
    arrivalPriceElasticity: getAssumptionNumber("arrivalPriceElasticity"),
    priceElasticity: {
      coffee: getAssumptionNumber("priceElasticityCoffee"),
      otherDrinks: getAssumptionNumber("priceElasticityOtherDrinks"),
      food: getAssumptionNumber("priceElasticityFood"),
    },
    // Items per served customer: nearly everyone buys a coffee, two in five eat.
    attachRates: { coffee: 0.95, otherDrinks: 0.18, food: 0.42 },
    // Three other cafés inside a five-minute walk. Regulars absorb about a 10%
    // premium on the local going rate; past that they start going elsewhere, and
    // faster the further prices drift. The shoulder is applied to each group's
    // own price as well as to the basket (weighted by spend share), so a $8.40
    // flat white is felt as a $8.40 flat white and not as a 21% menu rise.
    // Calibrated so the profit-maximising menu is roughly 20–25% above today's
    // prices rather than the parameter ceiling.
    // See docs/DECISIONS.md (competitor substitution).
    competitorPriceTolerance: 1.1,
    competitorSubstitutionSteepness: 2,
    demandNoiseCv: getAssumptionNumber("demandNoiseCv"),
    // Who leaves rather than settles for what is left. Coffee is why most people
    // walk in here, so almost all of them go elsewhere if the machine is dark;
    // food is a smaller pull, and plenty of the people who wanted a toastie will
    // still take the coffee. Both are modelling assumptions — see
    // docs/DECISIONS.md (walk-outs when a product is unavailable).
    coffeeLedShare: 0.85,
    foodLedShare: 0.25,
    waitToleranceMinutes: getAssumptionNumber("waitToleranceMinutes"),
    balkSteepness: getAssumptionNumber("balkSteepness"),
    hoursRampMinutes: getAssumptionNumber("hoursRampMinutes"),
  },

  service: {
    coffeesPerBaristaHour: getAssumptionNumber("coffeesPerBaristaHour"),
    ordersPerFohHour: getAssumptionNumber("ordersPerFohHour"),
    foodItemsPerKitchenHour: getAssumptionNumber("foodItemsPerKitchenHour"),
    fallback: {
      baristaOrdersPerHourWithoutFoh: getAssumptionNumber("baristaOrdersPerHourWithoutFoh"),
      baristaCoffeePenaltyWithoutFoh: getAssumptionNumber("baristaCoffeePenaltyWithoutFoh"),
      fohFoodItemsPerHourWithoutKitchen: getAssumptionNumber("fohFoodItemsPerHourWithoutKitchen"),
      // One machine, covered by whoever is on the floor: a third of a trained
      // barista's throughput, for the café as a whole. Not in the assumptions
      // registry because it is a service-model fallback, not an Australian
      // financial value — see docs/DECISIONS.md (front of house on the machine).
      fohCoffeesPerHourWithoutBarista: 15,
      kitchenlessFoodFromPreparedOnly: true,
    },
  },

  costs: {
    // Ex GST, including cup, lid and packaging.
    unitCost: { coffee: 1.3, otherDrinks: 2.1, food: 4.6 },
    wasteFactor: {
      coffee: getAssumptionNumber("wasteFactorCoffee"),
      otherDrinks: getAssumptionNumber("wasteFactorOtherDrinks"),
      food: getAssumptionNumber("wasteFactorFood"),
    },
    cardShareOfSales: getAssumptionNumber("cardShareOfSales"),
    cardFeePercent: getAssumptionNumber("cardFeePercent"),
  },

  // Weekly, ex GST. Card fees are variable and computed by the engine.
  overheads: {
    rent: 1850,
    utilities: 460,
    insurance: 125,
    softwareAndPos: 115,
    marketing: 130,
    cleaningAndSupplies: 330,
    ownerDrawings: 1800,
    other: 430,
  },

  staff: {
    barista: {
      classificationLabel: "Level 3 — Food and beverage attendant grade 3 (espresso)",
      baseHourlyRate: awardHourlyRate(3),
      employmentType: "casual",
    },
    frontOfHouse: {
      classificationLabel: "Level 2 — Food and beverage attendant grade 2",
      baseHourlyRate: awardHourlyRate(2),
      employmentType: "casual",
    },
    kitchen: {
      classificationLabel: "Level 4 — Cook grade 2",
      baseHourlyRate: awardHourlyRate(4),
      employmentType: "casual",
    },
  },
};

/**
 * The owner's current operation.
 *
 * Deliberate tensions to discover: Saturday lunch runs on a single barista
 * against 46 arrivals an hour, and the weekday afternoon keeps four people on
 * for the quietest hour of the week.
 */
export const SAMPLE_BASELINE_PARAMETERS: ScenarioParameters = {
  prices: { coffee: 5.6, otherDrinks: 7.2, food: 14 },

  hours: {
    weekday: { open: true, openAt: 6.5, closeAt: 15 },
    saturday: { open: true, openAt: 7, closeAt: 15 },
    sunday: { open: true, openAt: 7.5, closeAt: 14.5 },
  },

  roster: {
    weekday: {
      morning: { barista: 2, frontOfHouse: 2, kitchen: 1 },
      lunch: { barista: 1, frontOfHouse: 1, kitchen: 1 },
      afternoon: { barista: 1, frontOfHouse: 2, kitchen: 1 }, // generous for 16 customers/hour
    },
    saturday: {
      morning: { barista: 2, frontOfHouse: 2, kitchen: 1 },
      lunch: { barista: 1, frontOfHouse: 1, kitchen: 1 }, // stretched against 46 customers/hour
      afternoon: { barista: 1, frontOfHouse: 1, kitchen: 0 },
    },
    sunday: {
      morning: { barista: 2, frontOfHouse: 2, kitchen: 1 },
      lunch: { barista: 1, frontOfHouse: 1, kitchen: 1 },
      afternoon: { barista: 1, frontOfHouse: 1, kitchen: 0 },
    },
  },

  // Coffee is made to order; food and batched drinks carry a small safety margin.
  prep: { coffee: 1, otherDrinks: 1.05, food: 1.05 },
};

/** What the owner will not trade away, expressed as soft constraints. */
export const SAMPLE_OWNER_CONSTRAINTS: OwnerConstraints = {
  maxAverageWaitMinutes: 6,
  minWeeklyOperatingProfit: 800,
  maxLabourPercentOfRevenue: 42,
  maxWastePercentOfCostOfSales: 12,
  maxStaffUtilisation: 0.9,
  maxCustomersLostPercent: 8,
  mustOpen: ["saturday"],
};

/**
 * One illustrative lock: the owner's Saturday hours are set by the growers'
 * market across the road and are not up for negotiation. Locking the prefix locks
 * `hours.saturday.open`, `.openAt` and `.closeAt` together.
 */
export const SAMPLE_LOCKS: ParameterPath[] = ["hours.saturday"];

/**
 * Why the sample ships a lever locked, keyed by the locked path.
 *
 * A padlock the owner did not fit themselves has to explain itself, or the first
 * thing they meet is a control that refuses to move for no stated reason. The
 * interface shows this sentence on the locked card; it says nothing for locks the
 * owner (or an agent) added, because those are not ours to explain.
 */
export const SAMPLE_LOCK_REASONS: Readonly<Record<string, string>> = Object.freeze({
  "hours.saturday":
    "The sample café locks these: Saturday trade is set by the growers' market across the road, so the hours are not up for negotiation. Unlock them if yours are.",
});
