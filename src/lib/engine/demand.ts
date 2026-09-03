/**
 * How many people walk in, and what they want when they get there.
 *
 * Two separate price responses are modelled and must not be confused:
 *
 *  - **Footfall** responds to the whole menu through one spend-weighted price
 *    index and `arrivalPriceElasticity`. Raising only the food price barely
 *    changes how many people come in.
 *  - **Basket size** responds group by group through `priceElasticity[group]`.
 *
 * Applying the group elasticities to arrivals as well would count the same price
 * response twice, so each quantity uses exactly one of them.
 */

import { DAYPART_WINDOWS, PRODUCT_GROUPS } from "../model/types";
import type {
  CafeDemandModel,
  CafeProfile,
  DayType,
  Daypart,
  Prices,
  ProductGroup,
  ScenarioParameters,
  TradingHours,
} from "../model/types";
import type { Rng } from "./random";
import { unitLognormal } from "./random";

/**
 * Trade at the very first and very last minute of the day is not zero — the
 * 6:30 regulars are real — but it is thin. The ramp interpolates from this floor
 * up to the daypart average over `hoursRampMinutes`.
 */
export const ARRIVAL_RAMP_FLOOR = 0.4;

/** The open slice of one daypart window, in clock hours. */
export interface CellWindow {
  startHour: number;
  endHour: number;
  /** Clock hours the doors are open inside this daypart window. */
  hoursOpen: number;
  /** Whole minutes simulated; the queue loop steps one minute at a time. */
  minutes: number;
}

/** Everything the service loop needs to know about demand in one cell. */
export interface CellDemand {
  dayType: DayType;
  daypart: Daypart;
  window: CellWindow;
  /** Ramp-adjusted trading hours: what the daypart is worth in average hours. */
  effectiveHours: number;
  /** Expected arrivals for this cell on this day, noise included. */
  expectedArrivals: number;
  /** Expected arrivals with the day multiplier set to 1 — what the owner preps against. */
  forecastArrivals: number;
  /** Arrival rate per minute, one entry per simulated minute. */
  arrivalRatePerMinute: number[];
  /** Items per served customer at the scenario's prices. */
  attach: Record<ProductGroup, number>;
  /** Item demand implied by `forecastArrivals`; preparation is a multiple of this. */
  forecastItems: Record<ProductGroup, number>;
}

/* ------------------------------------------------------------------ *
 * Trading window
 * ------------------------------------------------------------------ */

/** The clock envelope the demand model carries arrival rates for: 06:00–17:00. */
export const GRID_START = Math.min(...Object.values(DAYPART_WINDOWS).map((w) => w.start));
export const GRID_END = Math.max(...Object.values(DAYPART_WINDOWS).map((w) => w.end));

/** True when this clock time has a modelled arrival rate behind it. */
export function insideDaypartGrid(clockHour: number): boolean {
  return clockHour >= GRID_START && clockHour < GRID_END;
}

/**
 * The intersection of a daypart window with the day's trading hours — plus, for
 * the first and last dayparts, any trading time that falls outside the grid
 * altogether.
 *
 * `PARAMETER_BOUNDS` no longer admits such hours, but `simulateWeek` is exported
 * on its own and must not drop them: an owner who opens at 05:00 is paying the
 * opening shift for that hour. The hours are carried here so the roster is
 * charged and the queue picture stays the right length; `buildCellDemand` gives
 * them an arrival rate of zero, because the café profile has no demand rate to
 * offer outside 06:00–17:00, and `simulateWeek` warns about them.
 */
export function cellWindow(hours: TradingHours, daypart: Daypart): CellWindow {
  const window = DAYPART_WINDOWS[daypart];
  // A clock nobody can read is a day the café did not open. Returning the closed
  // window here is what keeps `Math.ceil(NaN / 15)` out of the queue simulation's
  // array allocation, which throws rather than returning a bad number.
  if (!hours.open || !Number.isFinite(hours.openAt) || !Number.isFinite(hours.closeAt)) {
    return { startHour: window.start, endHour: window.start, hoursOpen: 0, minutes: 0 };
  }
  const earliest = window.start === GRID_START ? Math.min(window.start, hours.openAt) : window.start;
  const latest = window.end === GRID_END ? Math.max(window.end, hours.closeAt) : window.end;
  const startHour = Math.max(earliest, hours.openAt);
  const endHour = Math.min(latest, hours.closeAt);
  const hoursOpen = Math.max(0, endHour - startHour);
  // Trading times are on 15-minute steps, so this rounds exactly.
  return { startHour, endHour, hoursOpen, minutes: Math.round(hoursOpen * 60) };
}

/**
 * Relative arrival intensity at a clock time, 0 when shut and 1 in the middle of
 * the day. The ramp is applied at the *trading day's* boundaries, not at every
 * daypart boundary, so demand does not dip at 11:00 for no reason.
 */
export function arrivalIntensity(
  clockHour: number,
  hours: TradingHours,
  rampMinutes: number,
): number {
  if (!hours.open) return 0;
  if (clockHour < hours.openAt || clockHour >= hours.closeAt) return 0;

  const ramp = Math.max(0, rampMinutes) / 60;
  if (ramp <= 0) return 1;

  const openingShare = Math.min(1, (clockHour - hours.openAt) / ramp);
  const closingShare = Math.min(1, (hours.closeAt - clockHour) / ramp);
  const shape = Math.min(openingShare, closingShare);
  return ARRIVAL_RAMP_FLOOR + (1 - ARRIVAL_RAMP_FLOOR) * shape;
}

/**
 * Hours of *average-intensity* trade in this cell. Fifteen minutes added at the
 * end of the day is worth less than fifteen minutes at 8am, and this is where
 * that shows up.
 */
export function effectiveOpenHours(
  hours: TradingHours,
  daypart: Daypart,
  rampMinutes: number,
): number {
  const window = cellWindow(hours, daypart);
  let total = 0;
  for (let minute = 0; minute < window.minutes; minute += 1) {
    // Sample at the midpoint of the minute: the integral of a piecewise-linear
    // ramp is then exact except within one minute of a kink.
    const clockHour = window.startHour + (minute + 0.5) / 60;
    // Minutes outside the daypart grid are open but unmodelled: they carry no
    // arrival rate, so they are worth no trading hours either.
    if (!insideDaypartGrid(clockHour)) continue;
    total += arrivalIntensity(clockHour, hours, rampMinutes);
  }
  return total / 60;
}

/* ------------------------------------------------------------------ *
 * Price response
 * ------------------------------------------------------------------ */

/**
 * Cost of the reference basket at the scenario's prices, divided by its cost at
 * the reference prices.
 *
 * Weighting by `attachRate × referencePrice` means each group counts for how
 * much of the average customer's spend it actually represents: coffee dominates
 * a coffee-led café's index even though food carries the higher ticket.
 */
export function priceIndex(prices: Prices, demand: CafeDemandModel): number {
  let referenceSpend = 0;
  let scenarioSpend = 0;
  for (const group of PRODUCT_GROUPS) {
    const attach = Math.max(0, demand.attachRates[group]);
    referenceSpend += attach * demand.referencePrices[group];
    scenarioSpend += attach * prices[group];
  }
  if (referenceSpend <= 0) return 1;
  return scenarioSpend / referenceSpend;
}

/**
 * Extra footfall lost to the café down the road.
 *
 * The constant elasticity below is a local approximation fitted around the
 * café's own prices; extrapolated to twice them it claims an inelastic crowd
 * that simply pays up. In a suburb with three other cafés they do not — past a
 * tolerated premium each further dollar sends away a larger share than the last.
 * A Gaussian shoulder is the cheapest way to say that: flat inside the band,
 * accelerating outside it, and never negative or non-monotone.
 */
export function competitorSubstitutionEffect(
  priceIndexValue: number,
  demand: CafeDemandModel,
): number {
  const tolerance = Number.isFinite(demand.competitorPriceTolerance)
    ? Math.max(0, demand.competitorPriceTolerance)
    : 1;
  const steepness = Number.isFinite(demand.competitorSubstitutionSteepness)
    ? Math.max(0, demand.competitorSubstitutionSteepness)
    : 0;
  const excess = priceIndexValue - tolerance;
  if (excess <= 0 || steepness === 0) return 1;
  return Math.exp(-steepness * excess * excess);
}

/**
 * The share of the reference customer's spend each group represents. Used to
 * weight one group's price premium against the whole menu's.
 */
function spendShares(demand: CafeDemandModel): Record<ProductGroup, number> {
  const shares = {} as Record<ProductGroup, number>;
  let total = 0;
  for (const group of PRODUCT_GROUPS) {
    const spend = Math.max(0, demand.attachRates[group]) * Math.max(0, demand.referencePrices[group]);
    shares[group] = Number.isFinite(spend) ? spend : 0;
    total += shares[group];
  }
  for (const group of PRODUCT_GROUPS) {
    shares[group] = total > 0 ? shares[group] / total : 0;
  }
  return shares;
}

/**
 * Substitution loss measured **group by group**, not on the basket alone.
 *
 * Charging $8.40 for a flat white when every café on the strip charges $5.60 is
 * not a 21% menu premium a regular shrugs at; it is a coffee they buy somewhere
 * else, and the toastie goes with them. Reading only the spend-weighted index
 * diluted a single-item outlier into near-invisibility — a 50% coffee rise cost
 * about 8% of footfall, and the profit optimum sat at a price no Marrickville
 * café charges.
 *
 * Each group's own premium is squared and weighted by that group's share of the
 * reference customer's spend, then summed in the exponent. The weights sum to 1,
 * so a *uniform* price move gives exactly the basket-level shoulder it always
 * did — the baseline and the whole-menu calibration are untouched — while a
 * single item carries its own excess instead of a diluted one.
 */
export function competitorSubstitutionByGroup(prices: Prices, demand: CafeDemandModel): number {
  const tolerance = Number.isFinite(demand.competitorPriceTolerance)
    ? Math.max(0, demand.competitorPriceTolerance)
    : 1;
  const steepness = Number.isFinite(demand.competitorSubstitutionSteepness)
    ? Math.max(0, demand.competitorSubstitutionSteepness)
    : 0;
  if (steepness === 0) return 1;

  const shares = spendShares(demand);
  let exponent = 0;
  for (const group of PRODUCT_GROUPS) {
    const reference = demand.referencePrices[group];
    const price = prices[group];
    if (!(reference > 0) || !Number.isFinite(price)) continue;
    const excess = Math.max(0, price) / reference - tolerance;
    if (excess <= 0) continue;
    exponent += shares[group] * excess * excess;
  }
  if (exponent <= 0) return 1;
  return Math.exp(-steepness * exponent);
}

/**
 * Multiplier on footfall from the menu as a whole: `index ** elasticity` inside
 * the tolerated price band, times the substitution loss beyond it — measured per
 * product group, so one item priced out of the market is felt as such.
 */
export function arrivalPriceEffect(prices: Prices, demand: CafeDemandModel): number {
  const index = priceIndex(prices, demand);
  if (index <= 0) return 1;
  return index ** demand.arrivalPriceElasticity * competitorSubstitutionByGroup(prices, demand);
}

/**
 * Items per served customer at the scenario's prices — constant-elasticity on
 * each group independently.
 */
export function attachRatesAtPrices(
  prices: Prices,
  demand: CafeDemandModel,
): Record<ProductGroup, number> {
  const attach = {} as Record<ProductGroup, number>;
  for (const group of PRODUCT_GROUPS) {
    const reference = demand.referencePrices[group];
    const price = prices[group];
    const ratio = reference > 0 && price > 0 ? price / reference : 1;
    const adjusted = demand.attachRates[group] * ratio ** demand.priceElasticity[group];
    attach[group] = Number.isFinite(adjusted) ? Math.max(0, adjusted) : 0;
  }
  return attach;
}

/** One lognormal multiplier per simulated day, shared by that day's three cells. */
export function dayDemandMultiplier(rng: Rng, demand: CafeDemandModel): number {
  return unitLognormal(rng, demand.demandNoiseCv);
}

/* ------------------------------------------------------------------ *
 * The cell
 * ------------------------------------------------------------------ */

/**
 * Build the demand side of one cell.
 *
 * `dayMultiplier` is passed in rather than drawn here so that the same draw can
 * be shared across the day's three dayparts — a busy Saturday is busy all day.
 */
export function buildCellDemand(
  cafe: CafeProfile,
  params: ScenarioParameters,
  dayType: DayType,
  daypart: Daypart,
  dayMultiplier: number,
): CellDemand {
  const hours = params.hours[dayType];
  const window = cellWindow(hours, daypart);
  const demand = cafe.demand;
  const attach = attachRatesAtPrices(params.prices, demand);

  const base = Math.max(0, demand.baseCustomersPerHour[dayType][daypart]);
  const priceEffect = arrivalPriceEffect(params.prices, demand);
  const multiplier = Number.isFinite(dayMultiplier) && dayMultiplier > 0 ? dayMultiplier : 1;

  const arrivalRatePerMinute: number[] = new Array<number>(window.minutes);
  let effectiveHours = 0;
  for (let minute = 0; minute < window.minutes; minute += 1) {
    const clockHour = window.startHour + (minute + 0.5) / 60;
    // Open but unmodelled minutes (before 06:00, after 17:00) get no arrivals:
    // the café profile has no rate for them and inventing one would be worse
    // than saying so. `simulateWeek` warns; the staff on shift are still paid.
    const intensity = insideDaypartGrid(clockHour)
      ? arrivalIntensity(clockHour, hours, demand.hoursRampMinutes)
      : 0;
    effectiveHours += intensity / 60;
    arrivalRatePerMinute[minute] = (base * intensity * priceEffect * multiplier) / 60;
  }

  const expectedArrivals = base * effectiveHours * priceEffect * multiplier;
  const forecastArrivals = base * effectiveHours * priceEffect;

  const forecastItems = {} as Record<ProductGroup, number>;
  for (const group of PRODUCT_GROUPS) {
    forecastItems[group] = forecastArrivals * attach[group];
  }

  return {
    dayType,
    daypart,
    window,
    effectiveHours,
    expectedArrivals,
    forecastArrivals,
    arrivalRatePerMinute,
    attach,
    forecastItems,
  };
}

/**
 * What is made ahead for this cell: the prep multiplier applied to the item
 * demand the owner expects to actually *sell*.
 *
 * Preparation is per cell — the kitchen sets up again for each service period —
 * so leftovers do not carry from the morning into lunch. `forecastServed` is
 * capped by the roster's throughput upstream: nobody butters forty rolls for a
 * rush a single barista could never get through, and pretending otherwise would
 * blame the prep lever for a staffing problem.
 */
export function preparedItems(
  cell: CellDemand,
  prep: Record<ProductGroup, number>,
  forecastServed: number,
): Record<ProductGroup, number> {
  const prepared = {} as Record<ProductGroup, number>;
  const served = Math.max(0, Math.min(forecastServed, cell.forecastArrivals));
  for (const group of PRODUCT_GROUPS) {
    const level = Number.isFinite(prep[group]) ? Math.max(0, prep[group]) : 0;
    prepared[group] = level * served * cell.attach[group];
  }
  return prepared;
}
