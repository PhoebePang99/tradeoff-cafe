/**
 * The queue: one minute at a time, for one cell.
 *
 * A café is a two-stage system. Someone takes the order and takes the money;
 * someone else makes it. Both stages have to keep up, so the number of customers
 * a minute can absorb is the *smaller* of the two — that is where a queue starts,
 * and where the roster trade-off lives.
 *
 * Waiting is modelled as queue time plus the irreducible handling time of one
 * customer at the bottleneck stage, because even an empty café takes a couple of
 * minutes to hand over a flat white.
 *
 * Two rules keep the roster lever honest, and both exist because the naive model
 * rewarded *removing* staff:
 *
 *  - Taking a station off the menu never removes its work from the model. With no
 *    barista the machine is covered badly by whoever is on the floor
 *    (`fohCoffeesPerHourWithoutBarista`), not switched off — otherwise dropping
 *    the last barista made the café faster.
 *  - A customer who cannot be given what they came for **leaves**, and is counted
 *    as lost, never as served.
 */

import type { CafeServiceModel, ProductGroup, StaffRole } from "../model/types";
import type { Rng } from "./random";

/**
 * An "other drink" is poured, not pulled: it occupies the espresso station for
 * about half as long as a coffee. Expressed in coffee-equivalents so the café
 * profile does not need a fourth service rate.
 */
export const OTHER_DRINK_COFFEE_EQUIVALENT = 0.5;

/** Minutes after close spent clearing the queue before the rest walk out. */
export const CLOSING_GRACE_MINUTES = 10;

/** Queue length is recorded on this grid for the café visualisation. */
export const QUEUE_SAMPLE_MINUTES = 15;

/** Stand-in for an unbounded wait when nobody at all can serve. */
const EFFECTIVELY_FOREVER = 1000;

export interface ServiceInputs {
  /** One arrival rate per simulated minute (customers per minute). */
  arrivalRatePerMinute: readonly number[];
  staffing: Record<StaffRole, number>;
  /** Items per served customer at the scenario's prices. */
  attach: Record<ProductGroup, number>;
  /** Food and other drinks are limited by what was made ahead; coffee is not. */
  preparedStock: Record<ProductGroup, number>;
  service: CafeServiceModel;
  waitToleranceMinutes: number;
  balkSteepness: number;
  /** Share of arrivals who leave rather than stay when there is no coffee. */
  coffeeLedShare: number;
  /** Share of arrivals who leave rather than stay when there is no food. */
  foodLedShare: number;
  rng: Rng;
}

export interface ServiceOutcome {
  arrivals: number;
  served: number;
  /** Walked away on sight of the queue. */
  lostToWait: number;
  /** Still waiting when the doors shut. */
  lostToCapacity: number;
  /** Turned round at the door because what they came for could not be made. */
  lostToUnavailable: number;
  itemsDemanded: Record<ProductGroup, number>;
  itemsSold: Record<ProductGroup, number>;
  avgWaitMinutes: number;
  maxWaitMinutes: number;
  maxQueue: number;
  queueSeries: number[];
  /** Person-minutes of actual work, per role — the numerator of utilisation. */
  busyPersonMinutes: Record<StaffRole, number>;
  /** Every served customer's wait, so the week can report a true p90. */
  waits: number[];
}

/** Per-minute service capability implied by one roster and the food on hand. */
interface Capacity {
  /** Customers per minute the whole cell can complete. */
  customersPerMinute: number;
  /** Handling time for one customer with no queue in front of them. */
  baseServiceMinutes: number;
  /** False only when literally nobody can put a cup under the group head. */
  coffeeAvailable: boolean;
  /** Food is off the menu once the prepared stock runs out. */
  foodAvailable: boolean;
  /** Items per minute each station can turn out, café-wide. */
  coffeeItemsPerMinute: number;
  foodItemsPerMinute: number;
  ordersPerMinute: number;
  /** The same three rates for one person, used for one customer's handling time. */
  coffeePerServerPerMinute: number;
  foodPerServerPerMinute: number;
  ordersPerServerPerMinute: number;
  /** True while a barista is covering the register as well. */
  baristaOnRegister: boolean;
  /** Which role is actually standing at each station, for utilisation. */
  espressoRole: StaffRole | null;
  foodRole: StaffRole | null;
  orderRole: StaffRole | null;
}

function emptyByGroup(): Record<ProductGroup, number> {
  return { coffee: 0, otherDrinks: 0, food: 0 };
}

function emptyByRole(): Record<StaffRole, number> {
  return { barista: 0, frontOfHouse: 0, kitchen: 0 };
}

/** 0–1, tolerating a profile that supplies nonsense. */
function share(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(1, Math.max(0, value));
}

/**
 * Capacity is recomputed whenever the food runs out, because a café that has
 * sold its last toastie is a faster café.
 */
function computeCapacity(
  staffing: Record<StaffRole, number>,
  attach: Record<ProductGroup, number>,
  service: CafeServiceModel,
  foodInStock: boolean,
): Capacity {
  const baristas = Math.max(0, staffing.barista);
  const foh = Math.max(0, staffing.frontOfHouse);
  const kitchen = Math.max(0, staffing.kitchen);

  const hasFoh = foh > 0;
  const baristaOnRegister = !hasFoh && baristas > 0;

  // Stage 1 — taking the order. With nobody on the register the barista does it,
  // more slowly, and pays for it in espresso throughput.
  const orderRatePerPerson = hasFoh
    ? service.ordersPerFohHour
    : service.fallback.baristaOrdersPerHourWithoutFoh;
  const orderStaff = hasFoh ? foh : baristas;
  const orderRole: StaffRole | null =
    orderStaff <= 0 ? null : hasFoh ? "frontOfHouse" : "barista";
  const ordersPerServerPerMinute = orderStaff > 0 ? orderRatePerPerson / 60 : 0;
  const ordersPerMinute = orderStaff * ordersPerServerPerMinute;

  // Stage 2a — coffee (and other drinks) at the espresso station.
  //
  // With no barista rostered the machine is still there and people still want
  // what it makes, so whoever is on the floor covers it — slowly, and for the
  // café as a whole rather than per head, because there is one machine and they
  // are not trained on it. The fallback is capped at the throughput a single
  // barista would manage on their worst day, which is what makes "rostering a
  // barista never lengthens the wait" true for *any* café profile rather than
  // just this one.
  const registerPenalty = share(service.fallback.baristaCoffeePenaltyWithoutFoh);
  const baristaCoffeeRate =
    Math.max(0, service.coffeesPerBaristaHour) * (baristaOnRegister ? registerPenalty : 1);
  const coverRate = Math.min(
    Math.max(0, service.fallback.fohCoffeesPerHourWithoutBarista),
    Math.max(0, service.coffeesPerBaristaHour) * registerPenalty,
  );
  const espressoCover: StaffRole | null = hasFoh ? "frontOfHouse" : kitchen > 0 ? "kitchen" : null;

  let espressoRole: StaffRole | null;
  let coffeeRatePerPerson: number;
  let coffeeServers: number;
  if (baristas > 0) {
    espressoRole = "barista";
    coffeeRatePerPerson = baristaCoffeeRate;
    coffeeServers = baristas;
  } else if (espressoCover !== null) {
    espressoRole = espressoCover;
    coffeeRatePerPerson = coverRate;
    coffeeServers = 1;
  } else {
    espressoRole = null;
    coffeeRatePerPerson = 0;
    coffeeServers = 0;
  }
  const coffeePerServerPerMinute = coffeeRatePerPerson / 60;
  const coffeeItemsPerMinute = coffeeServers * coffeePerServerPerMinute;
  const coffeeAvailable = coffeeItemsPerMinute > 0;

  // Stage 2b — food. With no cook, front of house can only hand over what was
  // already prepared, and only slowly.
  const kitchenlessFoodAllowed =
    !service.fallback.kitchenlessFoodFromPreparedOnly || foodInStock;
  const foodRatePerPerson =
    kitchen > 0 ? service.foodItemsPerKitchenHour : service.fallback.fohFoodItemsPerHourWithoutKitchen;
  const foodStaff = kitchen > 0 ? kitchen : foh;
  const foodRole: StaffRole | null = foodStaff <= 0 ? null : kitchen > 0 ? "kitchen" : "frontOfHouse";
  const foodPerServerPerMinute = foodStaff > 0 ? Math.max(0, foodRatePerPerson) / 60 : 0;
  const foodItemsPerMinute = foodStaff * foodPerServerPerMinute;
  const foodAvailable =
    foodInStock && foodItemsPerMinute > 0 && (kitchen > 0 || (foh > 0 && kitchenlessFoodAllowed));

  const coffeeLoad = coffeeAvailable
    ? attach.coffee + OTHER_DRINK_COFFEE_EQUIVALENT * attach.otherDrinks
    : 0;
  const foodLoad = foodAvailable ? attach.food : 0;

  const coffeeCustomerCap =
    coffeeLoad > 0 ? coffeeItemsPerMinute / coffeeLoad : Number.POSITIVE_INFINITY;
  const foodCustomerCap =
    foodLoad > 0 ? foodItemsPerMinute / foodLoad : Number.POSITIVE_INFINITY;

  const customersPerMinute = Math.min(ordersPerMinute, coffeeCustomerCap, foodCustomerCap);

  // One customer's own handling time: order stage, then whichever station takes
  // longest — the barista and the cook work in parallel, so it is a max, not a sum.
  const orderMinutes = ordersPerServerPerMinute > 0 ? 1 / ordersPerServerPerMinute : 0;
  const coffeeMinutes =
    coffeeLoad > 0 && coffeePerServerPerMinute > 0 ? coffeeLoad / coffeePerServerPerMinute : 0;
  const foodMinutes =
    foodLoad > 0 && foodPerServerPerMinute > 0 ? foodLoad / foodPerServerPerMinute : 0;
  const baseServiceMinutes = orderMinutes + Math.max(coffeeMinutes, foodMinutes);

  return {
    customersPerMinute: Number.isFinite(customersPerMinute) ? customersPerMinute : 0,
    baseServiceMinutes,
    coffeeAvailable,
    foodAvailable,
    coffeeItemsPerMinute,
    foodItemsPerMinute,
    ordersPerMinute,
    coffeePerServerPerMinute,
    foodPerServerPerMinute,
    ordersPerServerPerMinute,
    baristaOnRegister,
    espressoRole,
    foodRole,
    orderRole,
  };
}

/**
 * Customers this roster can complete per minute, with every station stocked.
 *
 * Exported because preparation is planned against it: an owner with one barista
 * on Saturday lunch does not butter forty rolls for a rush the counter could
 * never get through.
 */
export function customersPerMinuteCapacity(
  staffing: Record<StaffRole, number>,
  attach: Record<ProductGroup, number>,
  service: CafeServiceModel,
): number {
  return computeCapacity(staffing, attach, service, true).customersPerMinute;
}

/** Probability that an arrival takes one look at the queue and keeps walking. */
export function balkProbability(
  expectedWaitMinutes: number,
  toleranceMinutes: number,
  steepness: number,
): number {
  const exponent = -steepness * (expectedWaitMinutes - toleranceMinutes);
  if (exponent > 700) return 0; // exp() would overflow to Infinity
  if (exponent < -700) return 1;
  return 1 / (1 + Math.exp(exponent));
}

/**
 * Run one cell.
 *
 * The customer's own arrival minute is carried through the queue so the reported
 * wait is a real per-customer figure rather than a Little's-law estimate.
 */
export function simulateCell(inputs: ServiceInputs): ServiceOutcome {
  const minutes = inputs.arrivalRatePerMinute.length;
  const itemsSold = emptyByGroup();
  const itemsDemanded = emptyByGroup();
  const busyPersonMinutes = emptyByRole();
  const queueSeries: number[] = [];
  const waits: number[] = [];

  if (minutes <= 0) {
    return {
      arrivals: 0,
      served: 0,
      lostToWait: 0,
      lostToCapacity: 0,
      lostToUnavailable: 0,
      itemsDemanded,
      itemsSold,
      avgWaitMinutes: 0,
      maxWaitMinutes: 0,
      maxQueue: 0,
      queueSeries,
      busyPersonMinutes,
      waits,
    };
  }

  const { staffing, attach, rng } = inputs;
  const coffeeLedShare = share(inputs.coffeeLedShare);
  const foodLedShare = share(inputs.foodLedShare);
  const stock = {
    coffee: Number.POSITIVE_INFINITY, // made to order; prep only governs waste
    otherDrinks: Math.max(0, inputs.preparedStock.otherDrinks),
    food: Math.max(0, inputs.preparedStock.food),
  };

  let capacity = computeCapacity(staffing, attach, inputs.service, stock.food > 0);
  let arrivals = 0;
  let served = 0;
  let lostToWait = 0;
  let lostToUnavailable = 0;
  let maxQueue = 0;
  let maxWaitMinutes = 0;
  let totalWait = 0;

  /** Arrival minute of each waiting customer, oldest first. */
  const queue: number[] = [];
  let queueHead = 0;
  /** Fractional service capacity carried into the next minute. */
  let capacityCredit = 0;

  const totalMinutes = minutes + CLOSING_GRACE_MINUTES;

  for (let minute = 0; minute < totalMinutes; minute += 1) {
    const openForArrivals = minute < minutes;
    const queueLength = queue.length - queueHead;

    if (minute < minutes && minute % QUEUE_SAMPLE_MINUTES === 0) {
      queueSeries.push(queueLength);
    }

    // --- arrivals, walk-outs and balking --------------------------------------
    if (openForArrivals) {
      const arrivalsThisMinute = rng.poisson(inputs.arrivalRatePerMinute[minute]);
      arrivals += arrivalsThisMinute;

      const expectedWait =
        capacity.customersPerMinute > 0
          ? capacity.baseServiceMinutes + queueLength / capacity.customersPerMinute
          : EFFECTIVELY_FOREVER;
      const balkChance = balkProbability(
        expectedWait,
        inputs.waitToleranceMinutes,
        inputs.balkSteepness,
      );

      for (let i = 0; i < arrivalsThisMinute; i += 1) {
        // Exactly two draws per arrival, whatever the café can and cannot make,
        // so the same seed sends the same people through the door under every
        // roster. Spending draws only in the unavailable case would shift the
        // arrival stream and make two rosters face different customers.
        const motive = rng.next();
        const balkRoll = rng.next();

        // What they came in for. The two shares are marginals of one draw, so a
        // customer in the overlap came for the coffee *and* the toastie and is
        // lost if either is off — which is the honest reading of a crowd where
        // most people want both.
        const coffeeLed = motive < coffeeLedShare;
        const foodLed = motive >= 1 - foodLedShare;

        // A café that cannot make what someone came in for has not served them.
        // Counting these people as served would let a scenario improve its wait
        // and its loss rate by taking the espresso machine or the food off the
        // menu; they are lost customers, and the revenue leaves with them.
        if ((coffeeLed && !capacity.coffeeAvailable) || (foodLed && !capacity.foodAvailable)) {
          lostToUnavailable += 1;
          continue;
        }
        if (balkRoll < balkChance) {
          lostToWait += 1;
        } else {
          queue.push(minute);
        }
      }
    }

    // --- service --------------------------------------------------------------
    capacityCredit += capacity.customersPerMinute;
    let servable = Math.floor(capacityCredit);
    const waiting = queue.length - queueHead;
    if (servable > waiting) servable = waiting;

    if (servable > 0) {
      capacityCredit -= servable;
      for (let i = 0; i < servable; i += 1) {
        const arrivedAt = queue[queueHead];
        queueHead += 1;
        // Mid-minute convention: a customer arriving and served in the same
        // minute still waits the base handling time, never zero.
        const wait = minute - arrivedAt + capacity.baseServiceMinutes;
        waits.push(wait);
        totalWait += wait;
        if (wait > maxWaitMinutes) maxWaitMinutes = wait;
      }
      served += servable;

      // Items: what those customers wanted, and what the café could give them.
      // Demand is always booked in full, for every group. The people who stayed
      // despite an empty tray are still asked about it, and recording that ask as
      // zero would make the shortfall invisible — `itemsDemanded` minus
      // `itemsSold` is the only place it shows up.
      const wantedCoffee = servable * attach.coffee;
      const wantedOther = servable * attach.otherDrinks;
      const wantedFood = servable * attach.food;

      itemsDemanded.coffee += wantedCoffee;
      itemsDemanded.otherDrinks += wantedOther;
      itemsDemanded.food += wantedFood;

      // Other drinks are poured at the espresso station too, so they go off the
      // menu with it.
      const soldCoffee = capacity.coffeeAvailable ? wantedCoffee : 0;
      const soldOther = capacity.coffeeAvailable
        ? Math.min(wantedOther, stock.otherDrinks)
        : 0;
      const soldFood = capacity.foodAvailable ? Math.min(wantedFood, stock.food) : 0;

      itemsSold.coffee += soldCoffee;
      itemsSold.otherDrinks += soldOther;
      itemsSold.food += soldFood;
      stock.otherDrinks -= soldOther;
      stock.food -= soldFood;

      // --- utilisation -------------------------------------------------------
      // Work is charged to whoever is actually standing at the station, which is
      // not always the obvious role: with no barista on, the espresso work lands
      // on front of house.
      const coffeeWorkMinutes =
        capacity.coffeePerServerPerMinute > 0
          ? (soldCoffee + OTHER_DRINK_COFFEE_EQUIVALENT * soldOther) /
            capacity.coffeePerServerPerMinute
          : 0;
      const foodWorkMinutes =
        capacity.foodPerServerPerMinute > 0 ? soldFood / capacity.foodPerServerPerMinute : 0;
      const orderWorkMinutes =
        capacity.ordersPerServerPerMinute > 0 ? servable / capacity.ordersPerServerPerMinute : 0;

      // Work is accumulated uncapped and clipped once at the end of the cell.
      // Capping minute by minute would throw away the overflow of a minute in
      // which two customers were completed, and a saturated barista would then
      // report well under 100% busy.
      if (capacity.espressoRole !== null) {
        busyPersonMinutes[capacity.espressoRole] += coffeeWorkMinutes;
      }
      if (capacity.foodRole !== null) {
        busyPersonMinutes[capacity.foodRole] += foodWorkMinutes;
      }
      if (capacity.orderRole !== null) {
        busyPersonMinutes[capacity.orderRole] += orderWorkMinutes;
      }

      if (capacity.foodAvailable && stock.food <= 0) {
        capacity = computeCapacity(staffing, attach, inputs.service, false);
      }
    } else if (servable === 0 && queue.length - queueHead === 0) {
      // Idle capacity is not banked: an empty ten minutes does not let the café
      // clear ten minutes' worth of queue the instant a bus pulls up.
      capacityCredit = Math.min(capacityCredit, capacity.customersPerMinute);
    }

    const afterService = queue.length - queueHead;
    if (afterService > maxQueue) maxQueue = afterService;
  }

  const lostToCapacity = queue.length - queueHead;

  return {
    arrivals,
    served,
    lostToWait,
    lostToCapacity,
    lostToUnavailable,
    itemsDemanded,
    itemsSold,
    avgWaitMinutes: served > 0 ? totalWait / served : 0,
    maxWaitMinutes,
    maxQueue,
    queueSeries,
    busyPersonMinutes,
    waits,
  };
}
