/**
 * One representative trading week, from one seed.
 *
 * The week is five weekday-days, one Saturday and one Sunday. Each weekday is
 * drawn **separately** — five distinct demand multipliers, five distinct queue
 * simulations — rather than simulating one Tuesday and multiplying by five. The
 * cost is a little run time; the gain is that a roster which only just copes on
 * an average Tuesday shows its failures on the busy ones, which is exactly the
 * trade-off the owner is trying to see.
 *
 * Nothing here mutates `params` or `cafe`.
 */

import { formatTime } from "../format";
import {
  DAYPARTS,
  DAY_TYPES,
  DAY_TYPE_LABELS,
  DAYS_PER_WEEK,
  OVERHEAD_KEYS,
  PRODUCT_GROUPS,
  STAFF_ROLES,
} from "../model/types";
import type {
  CafeProfile,
  CellMetrics,
  DayType,
  Daypart,
  MetricsSummary,
  OverheadKey,
  Prices,
  ProductGroup,
  ProfitAndLossWorking,
  RunMetrics,
  Roster,
  ScenarioParameters,
  StaffRole,
  TradingHours,
  WorkingLabourRole,
  WorstWaitCell,
} from "../model/types";
import type { CostOfSales, GstSplit, Overheads } from "./costs";
import type { EngineAssumptions, LabourComponents } from "./costs";
import {
  addLabour,
  costOfSalesFor,
  defaultEngineAssumptions,
  emptyLabourComponents,
  labourForCell,
  overheadsFor,
  splitGst,
  wastedItems,
} from "./costs";
import {
  GRID_END,
  GRID_START,
  buildCellDemand,
  cellWindow,
  dayDemandMultiplier,
  preparedItems,
} from "./demand";
import { createSubRng } from "./random";
import { QUEUE_SAMPLE_MINUTES, customersPerMinuteCapacity, simulateCell } from "./service";

function zeroGroups(): Record<ProductGroup, number> {
  return { coffee: 0, otherDrinks: 0, food: 0 };
}

function zeroRoles(): Record<StaffRole, number> {
  return { barista: 0, frontOfHouse: 0, kitchen: 0 };
}

function zeroDays(): Record<DayType, number> {
  return { weekday: 0, saturday: 0, sunday: 0 };
}

/** A weekday cell accumulates five days before it is finalised. */
interface CellAccumulator {
  dayType: DayType;
  daypart: Daypart;
  days: number;
  hoursOpen: number;
  minutes: number;
  arrivals: number;
  served: number;
  lostToWait: number;
  lostToCapacity: number;
  lostToUnavailable: number;
  totalWait: number;
  /**
   * Each day's own peak, weighted by how busy that day was: waits by the
   * customers served, the queue by the customers who arrived. Divided by the same
   * weight in `finaliseCell`, so a weekday cell reports the peak of a typical
   * weekday instead of the worst of five, and a day nobody came to cannot drag
   * the peak below the average wait.
   */
  maxWaitWeighted: number;
  maxQueueWeighted: number;
  queueSeriesTotal: number[];
  itemsDemanded: Record<ProductGroup, number>;
  itemsSold: Record<ProductGroup, number>;
  itemsPrepared: Record<ProductGroup, number>;
  revenueIncGst: number;
  busyPersonMinutes: Record<StaffRole, number>;
  staffing: Record<StaffRole, number>;
}

/** Linear-interpolated percentile of an unsorted sample. */
export function percentileOf(values: readonly number[], fraction: number): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  if (sorted.length === 1) return sorted[0];
  const position = (sorted.length - 1) * Math.min(1, Math.max(0, fraction));
  const lower = Math.floor(position);
  const upper = Math.ceil(position);
  if (lower === upper) return sorted[lower];
  return sorted[lower] + (sorted[upper] - sorted[lower]) * (position - lower);
}

/**
 * Run one seeded week.
 *
 * `assumptions` may be `undefined`, in which case the dated registry values are
 * read once at the top of the run.
 */
export function simulateWeek(
  params: ScenarioParameters,
  cafe: CafeProfile,
  assumptions: EngineAssumptions | undefined,
  seed: number,
): RunMetrics {
  const rates = assumptions ?? defaultEngineAssumptions();
  // The generator already tolerates a rubbish seed, but the seed is also written
  // into the result and read back by callers, so it is sanitised once here and
  // the sanitised value is the only one that leaves this function.
  const safeSeed = Number.isFinite(seed) ? Math.trunc(seed) : 0;

  // Rubbish in, zero out — once, at the top. `runSimulation` clamps its input,
  // but `simulateWeek` is exported in its own right and ARCHITECTURE.md §5
  // states the no-NaN invariant for it, so a non-finite price or headcount is
  // neutralised here rather than allowed to spread through seventy-five fields
  // of the profit and loss. Non-finite trading times are handled in
  // `demand.cellWindow`, which reads them as a day the café did not open.
  const safeParams = sanitiseParameters(params);
  const warnings = unmodelledHoursWarnings(safeParams);

  const accumulators = new Map<string, CellAccumulator>();
  const labourByRole: Record<StaffRole, LabourComponents> = {
    barista: emptyLabourComponents(),
    frontOfHouse: emptyLabourComponents(),
    kitchen: emptyLabourComponents(),
  };
  // Collected only for the working: one role's blended cost sits between three
  // penalty multipliers, and the split of its hours is what explains where.
  const labourHoursByDayType: Record<StaffRole, Record<DayType, number>> = {
    barista: zeroDays(),
    frontOfHouse: zeroDays(),
    kitchen: zeroDays(),
  };
  const allWaits: number[] = [];

  for (const dayType of DAY_TYPES) {
    const days = DAYS_PER_WEEK[dayType];
    const hours = safeParams.hours[dayType];

    // Labour is paid per rostered daypart whether or not anybody walks in — and
    // `cellWindow` hands back any trading time outside 06:00–17:00 with the
    // first or last daypart, so an hour the demand model cannot simulate is
    // still an hour the roster is charged for.
    for (const daypart of DAYPARTS) {
      const { hoursOpen } = cellWindow(hours, daypart);
      for (const role of STAFF_ROLES) {
        const headcount = safeParams.roster[dayType][daypart][role];
        const components = labourForCell(
          headcount,
          hoursOpen,
          days,
          cafe.staff[role],
          dayType,
          rates,
        );
        addLabour(labourByRole[role], components);
        labourHoursByDayType[role][dayType] += components.hours;
      }
    }

    for (let dayIndex = 0; dayIndex < days; dayIndex += 1) {
      // The day multiplier is drawn once per day and shared by its three
      // dayparts: a wet Wednesday is wet all day.
      const dayRng = createSubRng(safeSeed, "day", dayType, dayIndex);
      const multiplier = hours.open ? dayDemandMultiplier(dayRng, cafe.demand) : 1;

      for (const daypart of DAYPARTS) {
        const cell = buildCellDemand(cafe, safeParams, dayType, daypart, multiplier);
        const staffing: Record<StaffRole, number> = {
          barista: Math.max(0, safeParams.roster[dayType][daypart].barista),
          frontOfHouse: Math.max(0, safeParams.roster[dayType][daypart].frontOfHouse),
          kitchen: Math.max(0, safeParams.roster[dayType][daypart].kitchen),
        };

        // Prep is planned against what this roster could actually sell, not
        // against everyone who might walk past the door.
        const throughput =
          customersPerMinuteCapacity(staffing, cell.attach, cafe.service) * cell.window.minutes;
        const prepared = preparedItems(cell, safeParams.prep, throughput);

        // Every cell gets its own stream, keyed by where it sits in the week, so
        // a change to the roster cannot shift a later cell's arrivals.
        const serviceRng = createSubRng(safeSeed, "cell", dayType, dayIndex, daypart);
        const outcome = simulateCell({
          arrivalRatePerMinute: cell.arrivalRatePerMinute,
          staffing,
          attach: cell.attach,
          preparedStock: prepared,
          service: cafe.service,
          waitToleranceMinutes: cafe.demand.waitToleranceMinutes,
          balkSteepness: cafe.demand.balkSteepness,
          coffeeLedShare: cafe.demand.coffeeLedShare,
          foodLedShare: cafe.demand.foodLedShare,
          rng: serviceRng,
        });

        const key = `${dayType}:${daypart}`;
        let accumulator = accumulators.get(key);
        if (!accumulator) {
          accumulator = createAccumulator(dayType, daypart, days, cell.window.hoursOpen, cell.window.minutes, staffing);
          accumulators.set(key, accumulator);
        }

        accumulator.arrivals += outcome.arrivals;
        accumulator.served += outcome.served;
        accumulator.lostToWait += outcome.lostToWait;
        accumulator.lostToCapacity += outcome.lostToCapacity;
        accumulator.lostToUnavailable += outcome.lostToUnavailable;
        accumulator.totalWait += outcome.avgWaitMinutes * outcome.served;
        // Peaks are averaged over the days simulated, not maxed across them: the
        // max of five weekday draws against one Saturday draw makes the weekday
        // look busier than a Saturday that genuinely has more people in it.
        accumulator.maxWaitWeighted += outcome.maxWaitMinutes * outcome.served;
        accumulator.maxQueueWeighted += outcome.maxQueue * outcome.arrivals;

        for (let i = 0; i < accumulator.queueSeriesTotal.length; i += 1) {
          accumulator.queueSeriesTotal[i] += outcome.queueSeries[i] ?? 0;
        }

        for (const group of PRODUCT_GROUPS) {
          accumulator.itemsDemanded[group] += outcome.itemsDemanded[group];
          accumulator.itemsSold[group] += outcome.itemsSold[group];
          accumulator.itemsPrepared[group] += prepared[group];
          accumulator.revenueIncGst += outcome.itemsSold[group] * safeParams.prices[group];
        }

        for (const role of STAFF_ROLES) {
          accumulator.busyPersonMinutes[role] += outcome.busyPersonMinutes[role];
        }

        for (const wait of outcome.waits) allWaits.push(wait);
      }
    }
  }

  const cells = DAY_TYPES.flatMap((dayType) =>
    DAYPARTS.map((daypart) => finaliseCell(accumulators.get(`${dayType}:${daypart}`), dayType, daypart, safeParams)),
  );

  return assembleRunMetrics(
    cells,
    labourByRole,
    labourHoursByDayType,
    allWaits,
    cafe,
    safeParams,
    rates,
    safeSeed,
    warnings,
  );
}

/* ------------------------------------------------------------------ *
 * Guards: rubbish input, and hours the daypart grid cannot hold
 * ------------------------------------------------------------------ */

/**
 * Open hours falling before the first daypart window and after the last one.
 * Zero for every day the bounds registry allows — this exists for direct
 * `simulateWeek` callers, who are not clamped. The hours themselves are carried
 * by `cellWindow` (charged as labour, simulated with no arrivals); this only
 * measures them so the run can say so out loud.
 */
function hoursOutsideDaypartGrid(hours: TradingHours): { before: number; after: number } {
  if (!hours.open || !Number.isFinite(hours.openAt) || !Number.isFinite(hours.closeAt)) {
    return { before: 0, after: 0 };
  }
  const openAt = hours.openAt;
  const closeAt = Math.max(openAt, hours.closeAt);
  return {
    before: Math.max(0, Math.min(closeAt, GRID_START) - openAt),
    after: Math.max(0, closeAt - Math.max(openAt, GRID_END)),
  };
}

/** One sentence per day whose trading hours reach outside the modelled grid. */
function unmodelledHoursWarnings(params: ScenarioParameters): string[] {
  const warnings: string[] = [];
  for (const dayType of DAY_TYPES) {
    const hours = params.hours[dayType];
    const outside = hoursOutsideDaypartGrid(hours);
    const total = outside.before + outside.after;
    if (total <= 0) continue;
    warnings.push(
      `${DAY_TYPE_LABELS[dayType]} trades ${formatTime(hours.openAt)}–${formatTime(hours.closeAt)}; ` +
        `the model only carries demand for ${formatTime(GRID_START)}–${formatTime(GRID_END)}, so ` +
        `${total.toFixed(2)} h a day is charged as labour but not simulated as trade.`,
    );
  }
  return warnings;
}

/** Non-finite prices and headcounts become zero; everything else is untouched. */
function sanitiseParameters(params: ScenarioParameters): ScenarioParameters {
  const prices = {} as Prices;
  let changed = false;
  for (const group of PRODUCT_GROUPS) {
    const price = params.prices[group];
    // A price nobody can read is a group that takes no money — the alternative
    // is a NaN that reaches the profit and loss and the visualisation alike.
    if (Number.isFinite(price)) {
      prices[group] = price;
    } else {
      prices[group] = 0;
      changed = true;
    }
  }

  const roster = {} as Roster;
  for (const dayType of DAY_TYPES) {
    const byDaypart = {} as Roster[DayType];
    for (const daypart of DAYPARTS) {
      const counts = {} as Record<StaffRole, number>;
      for (const role of STAFF_ROLES) {
        const headcount = params.roster[dayType][daypart][role];
        if (Number.isFinite(headcount)) {
          counts[role] = headcount;
        } else {
          counts[role] = 0;
          changed = true;
        }
      }
      byDaypart[daypart] = counts;
    }
    roster[dayType] = byDaypart;
  }

  return changed ? { ...params, prices, roster } : params;
}

function createAccumulator(
  dayType: DayType,
  daypart: Daypart,
  days: number,
  hoursOpen: number,
  minutes: number,
  staffing: Record<StaffRole, number>,
): CellAccumulator {
  const samples = minutes > 0 ? Math.ceil(minutes / QUEUE_SAMPLE_MINUTES) : 0;
  return {
    dayType,
    daypart,
    days,
    hoursOpen,
    minutes,
    arrivals: 0,
    served: 0,
    lostToWait: 0,
    lostToCapacity: 0,
    lostToUnavailable: 0,
    totalWait: 0,
    maxWaitWeighted: 0,
    maxQueueWeighted: 0,
    queueSeriesTotal: new Array<number>(samples).fill(0),
    itemsDemanded: zeroGroups(),
    itemsSold: zeroGroups(),
    itemsPrepared: zeroGroups(),
    revenueIncGst: 0,
    busyPersonMinutes: zeroRoles(),
    staffing: { ...staffing },
  };
}

function finaliseCell(
  accumulator: CellAccumulator | undefined,
  dayType: DayType,
  daypart: Daypart,
  params: ScenarioParameters,
): CellMetrics {
  const days = DAYS_PER_WEEK[dayType];
  if (!accumulator) {
    const staffing: Record<StaffRole, number> = { ...params.roster[dayType][daypart] };
    return {
      dayType,
      daypart,
      days,
      hoursOpen: 0,
      arrivals: 0,
      served: 0,
      lost: 0,
      lostToWait: 0,
      lostToCapacity: 0,
      lostToUnavailable: 0,
      avgWaitMinutes: 0,
      maxWaitMinutes: 0,
      maxQueue: 0,
      queueSeries: [],
      itemsDemanded: zeroGroups(),
      itemsSold: zeroGroups(),
      itemsPrepared: zeroGroups(),
      itemsWasted: zeroGroups(),
      revenueIncGst: 0,
      staffHours: zeroRoles(),
      utilisation: zeroRoles(),
      staffing,
    };
  }

  const staffHours = zeroRoles();
  const utilisation = zeroRoles();
  for (const role of STAFF_ROLES) {
    const headcount = accumulator.staffing[role];
    staffHours[role] = headcount * accumulator.hoursOpen * accumulator.days;
    const staffedPersonMinutes = headcount * accumulator.minutes * accumulator.days;
    utilisation[role] =
      staffedPersonMinutes > 0
        ? Math.min(1, Math.max(0, accumulator.busyPersonMinutes[role] / staffedPersonMinutes))
        : 0;
  }

  return {
    dayType,
    daypart,
    days: accumulator.days,
    hoursOpen: accumulator.hoursOpen,
    arrivals: accumulator.arrivals,
    served: accumulator.served,
    lost: accumulator.lostToWait + accumulator.lostToCapacity + accumulator.lostToUnavailable,
    lostToWait: accumulator.lostToWait,
    lostToCapacity: accumulator.lostToCapacity,
    lostToUnavailable: accumulator.lostToUnavailable,
    avgWaitMinutes: accumulator.served > 0 ? accumulator.totalWait / accumulator.served : 0,
    maxWaitMinutes: accumulator.served > 0 ? accumulator.maxWaitWeighted / accumulator.served : 0,
    maxQueue: accumulator.arrivals > 0 ? accumulator.maxQueueWeighted / accumulator.arrivals : 0,
    queueSeries: accumulator.queueSeriesTotal.map((total) => total / accumulator.days),
    itemsDemanded: accumulator.itemsDemanded,
    itemsSold: accumulator.itemsSold,
    itemsPrepared: accumulator.itemsPrepared,
    itemsWasted: zeroGroups(),
    revenueIncGst: accumulator.revenueIncGst,
    staffHours,
    utilisation,
    staffing: accumulator.staffing,
  };
}

function assembleRunMetrics(
  cells: CellMetrics[],
  labourByRole: Record<StaffRole, LabourComponents>,
  labourHoursByDayType: Record<StaffRole, Record<DayType, number>>,
  allWaits: number[],
  cafe: CafeProfile,
  params: ScenarioParameters,
  rates: EngineAssumptions,
  seed: number,
  warnings: string[],
): RunMetrics {
  const itemsSold = zeroGroups();
  const itemsWasted = zeroGroups();
  let arrivals = 0;
  let served = 0;
  let lost = 0;
  let revenueIncGst = 0;
  let worstCell: WorstWaitCell | null = null;

  for (const cell of cells) {
    // Waste is settled per cell so an unsold morning croissant is not quietly
    // rescued by a busy lunch.
    cell.itemsWasted = wastedItems(cell.itemsPrepared, cell.itemsSold, cafe);

    arrivals += cell.arrivals;
    served += cell.served;
    lost += cell.lost;
    revenueIncGst += cell.revenueIncGst;

    for (const group of PRODUCT_GROUPS) {
      itemsSold[group] += cell.itemsSold[group];
      itemsWasted[group] += cell.itemsWasted[group];
    }

    if (cell.served > 0 && (worstCell === null || cell.avgWaitMinutes > worstCell.avgWaitMinutes)) {
      worstCell = {
        dayType: cell.dayType,
        daypart: cell.daypart,
        avgWaitMinutes: cell.avgWaitMinutes,
      };
    }
  }

  const revenue = splitGst(revenueIncGst, rates.gstRate);
  const revenueByGroupExGst = zeroGroups();
  for (const group of PRODUCT_GROUPS) {
    revenueByGroupExGst[group] = splitGst(
      itemsSold[group] * params.prices[group],
      rates.gstRate,
    ).exGst;
  }

  const costOfSales = costOfSalesFor(itemsSold, itemsWasted, cafe);
  // `revenue.incGst`, not the raw accumulator: `splitGst` has already sanitised
  // it, and reading the raw figure here is what once let a single unreadable
  // price put NaN into card fees, overheads and the operating profit while the
  // headline said the café took nothing.
  const overheads = overheadsFor(cafe, revenue.incGst);

  const labour = {
    total: 0,
    hours: 0,
    byRole: { barista: { hours: 0, cost: 0 }, frontOfHouse: { hours: 0, cost: 0 }, kitchen: { hours: 0, cost: 0 } },
    superannuation: 0,
    penaltyLoading: 0,
    onCosts: 0,
  };
  for (const role of STAFF_ROLES) {
    const components = labourByRole[role];
    labour.byRole[role] = { hours: components.hours, cost: components.total };
    labour.total += components.total;
    labour.hours += components.hours;
    labour.superannuation += components.superannuation;
    labour.penaltyLoading += components.penaltyLoading;
    labour.onCosts += components.onCosts;
  }

  const operatingProfit = revenue.exGst - costOfSales.total - labour.total - overheads.total;
  const operatingMarginPercent = revenue.exGst > 0 ? (operatingProfit / revenue.exGst) * 100 : 0;
  const labourPercentOfRevenue = revenue.exGst > 0 ? (labour.total / revenue.exGst) * 100 : 0;

  const working = buildWorking({
    itemsSold,
    itemsWasted,
    revenue,
    costOfSales,
    overheads,
    labourByRole,
    labourHoursByDayType,
    labourTotals: labour,
    labourPercentOfRevenue,
    operatingProfit,
    operatingMarginPercent,
    cafe,
    params,
    rates,
  });

  const utilisation = zeroRoles();
  for (const role of STAFF_ROLES) {
    let busy = 0;
    let staffed = 0;
    for (const cell of cells) {
      const hours = cell.staffHours[role];
      staffed += hours;
      busy += hours * cell.utilisation[role];
    }
    utilisation[role] = staffed > 0 ? Math.min(1, Math.max(0, busy / staffed)) : 0;
  }

  return {
    seed,
    revenue: {
      incGst: revenue.incGst,
      exGst: revenue.exGst,
      gst: revenue.gst,
      byGroup: revenueByGroupExGst,
    },
    costOfSales,
    labour,
    overheads,
    operatingProfit,
    operatingMarginPercent,
    labourPercentOfRevenue,
    working,
    customers: {
      arrivals,
      served,
      lost,
      lostPercent: arrivals > 0 ? (lost / arrivals) * 100 : 0,
    },
    wait: {
      avgMinutes: allWaits.length > 0 ? allWaits.reduce((a, b) => a + b, 0) / allWaits.length : 0,
      p90Minutes: percentileOf(allWaits, 0.9),
      worstCell,
    },
    utilisation,
    waste: {
      itemsByGroup: itemsWasted,
      cost: costOfSales.wasteCost,
      costByGroup: costOfSales.wasteByGroup,
      percentOfCostOfSales:
        costOfSales.total > 0 ? (costOfSales.wasteCost / costOfSales.total) * 100 : 0,
    },
    cells,
    warnings,
  };
}

/* ------------------------------------------------------------------ *
 * The working
 * ------------------------------------------------------------------ */

interface WorkingInputs {
  itemsSold: Record<ProductGroup, number>;
  itemsWasted: Record<ProductGroup, number>;
  revenue: GstSplit;
  costOfSales: CostOfSales;
  overheads: Overheads;
  labourByRole: Record<StaffRole, LabourComponents>;
  labourHoursByDayType: Record<StaffRole, Record<DayType, number>>;
  labourTotals: {
    total: number;
    hours: number;
    superannuation: number;
    penaltyLoading: number;
    onCosts: number;
  };
  labourPercentOfRevenue: number;
  operatingProfit: number;
  operatingMarginPercent: number;
  cafe: CafeProfile;
  params: ScenarioParameters;
  rates: EngineAssumptions;
}

/**
 * The same profit and loss, with the arithmetic left showing.
 *
 * Every field is copied from a figure the run already computed or from the
 * input it was computed from — nothing is measured a second time and no total
 * is re-derived, so a ledger printed from this cannot drift away from the
 * headline it sits under. The one thing added is `ordinaryWages`, which the
 * labour components already carry per role and which only needed transposing.
 */
function buildWorking(input: WorkingInputs): ProfitAndLossWorking {
  const { cafe, params, rates } = input;

  const revenueByGroup = {} as Record<ProductGroup, { itemsSold: number; price: number; incGst: number }>;
  const costByGroup = {} as Record<
    ProductGroup,
    {
      itemsSold: number;
      unitCost: number;
      soldCost: number;
      itemsWasted: number;
      wasteFactor: number;
      wasteCost: number;
      total: number;
    }
  >;

  for (const group of PRODUCT_GROUPS) {
    const itemsSold = input.itemsSold[group];
    const price = params.prices[group];
    revenueByGroup[group] = { itemsSold, price, incGst: itemsSold * price };

    const unitCost = cafe.costs.unitCost[group];
    const wasteCost = input.costOfSales.wasteByGroup[group];
    costByGroup[group] = {
      itemsSold,
      unitCost,
      // The same clamp `costOfSalesFor` applies, so the parts printed here are
      // exactly the parts that were charged.
      soldCost: Math.max(0, itemsSold) * unitCost,
      itemsWasted: input.itemsWasted[group],
      wasteFactor: cafe.costs.wasteFactor[group],
      wasteCost,
      total: input.costOfSales.byGroup[group],
    };
  }

  const labourByRole = {} as Record<StaffRole, WorkingLabourRole>;
  let ordinaryWages = 0;
  for (const role of STAFF_ROLES) {
    const components = input.labourByRole[role];
    const profile = cafe.staff[role];
    ordinaryWages += components.ordinaryWages;
    labourByRole[role] = {
      classificationLabel: profile.classificationLabel,
      employmentType: profile.employmentType,
      baseHourlyRate: profile.baseHourlyRate,
      hours: components.hours,
      hoursByDayType: { ...input.labourHoursByDayType[role] },
      ordinaryWages: components.ordinaryWages,
      penaltyLoading: components.penaltyLoading,
      penaltyInclusive: components.ordinaryWages + components.penaltyLoading,
      superannuation: components.superannuation,
      onCosts: components.onCosts,
      total: components.total,
    };
  }

  const fixed = {} as Record<OverheadKey, number>;
  for (const key of OVERHEAD_KEYS) fixed[key] = cafe.overheads[key] || 0;

  return {
    revenue: {
      byGroup: revenueByGroup,
      incGst: input.revenue.incGst,
      gstRate: rates.gstRate,
      gstDivisor: 1 + rates.gstRate,
      gst: input.revenue.gst,
      exGst: input.revenue.exGst,
    },
    costOfSales: {
      byGroup: costByGroup,
      total: input.costOfSales.total,
      wasteCost: input.costOfSales.wasteCost,
    },
    labour: {
      byRole: labourByRole,
      superannuationRate: rates.superannuationRate,
      onCostRate: rates.onCostRate,
      penaltyMultiplier: {
        weekday: { ...rates.penalty.weekday },
        saturday: { ...rates.penalty.saturday },
        sunday: { ...rates.penalty.sunday },
      },
      hours: input.labourTotals.hours,
      ordinaryWages,
      penaltyLoading: input.labourTotals.penaltyLoading,
      superannuation: input.labourTotals.superannuation,
      onCosts: input.labourTotals.onCosts,
      total: input.labourTotals.total,
      percentOfRevenueExGst: input.labourPercentOfRevenue,
    },
    overheads: {
      fixed,
      fixedTotal: input.overheads.fixed,
      cardFees: {
        revenueIncGst: input.revenue.incGst,
        cardShareOfSales: cafe.costs.cardShareOfSales,
        cardRevenue: Math.max(0, input.revenue.incGst) * cafe.costs.cardShareOfSales,
        cardFeePercent: cafe.costs.cardFeePercent,
        variable: input.overheads.variable,
      },
      total: input.overheads.total,
    },
    operatingProfit: {
      revenueExGst: input.revenue.exGst,
      costOfSales: input.costOfSales.total,
      labour: input.labourTotals.total,
      overheads: input.overheads.total,
      value: input.operatingProfit,
      marginPercent: input.operatingMarginPercent,
    },
  };
}

/** The flat headline set derived from one week. */
export function summariseRun(run: RunMetrics): MetricsSummary {
  const itemsSold = PRODUCT_GROUPS.reduce(
    (total, group) => total + run.cells.reduce((sum, cell) => sum + cell.itemsSold[group], 0),
    0,
  );

  // Demand booked against served customers that the café could not fill. Summed
  // per cell and per group so a surplus of coffee cannot hide a food shortfall.
  const itemsUnmet = PRODUCT_GROUPS.reduce(
    (total, group) =>
      total +
      run.cells.reduce(
        (sum, cell) => sum + Math.max(0, cell.itemsDemanded[group] - cell.itemsSold[group]),
        0,
      ),
    0,
  );

  const summary = {
    revenueIncGst: run.revenue.incGst,
    revenueExGst: run.revenue.exGst,
    gst: run.revenue.gst,
    costOfSales: run.costOfSales.total,
    grossProfit: run.revenue.exGst - run.costOfSales.total,
    labourCost: run.labour.total,
    labourPercentOfRevenue: run.labourPercentOfRevenue,
    overheads: run.overheads.total,
    operatingProfit: run.operatingProfit,
    operatingMarginPercent: run.operatingMarginPercent,
    customersArrived: run.customers.arrivals,
    customersServed: run.customers.served,
    customersLost: run.customers.lost,
    customersLostPercent: run.customers.lostPercent,
    avgWaitMinutes: run.wait.avgMinutes,
    p90WaitMinutes: run.wait.p90Minutes,
    maxQueue: run.cells.reduce((max, cell) => Math.max(max, cell.maxQueue), 0),
    wasteCost: run.waste.cost,
    wastePercentOfCostOfSales: run.waste.percentOfCostOfSales,
    itemsSold,
    itemsUnmet,
    staffHours: run.labour.hours,
    staffHoursBarista: run.labour.byRole.barista.hours,
    staffHoursFrontOfHouse: run.labour.byRole.frontOfHouse.hours,
    staffHoursKitchen: run.labour.byRole.kitchen.hours,
    utilisationOverall: overallUtilisation(run),
    utilisationBarista: run.utilisation.barista,
    utilisationFrontOfHouse: run.utilisation.frontOfHouse,
    utilisationKitchen: run.utilisation.kitchen,
    revenuePerLabourHour: run.labour.hours > 0 ? run.revenue.exGst / run.labour.hours : 0,
  } satisfies MetricsSummary;

  return summary;
}

function overallUtilisation(run: RunMetrics): number {
  let busy = 0;
  let staffed = 0;
  for (const role of STAFF_ROLES) {
    const hours = run.labour.byRole[role].hours;
    staffed += hours;
    busy += hours * run.utilisation[role];
  }
  return staffed > 0 ? Math.min(1, Math.max(0, busy / staffed)) : 0;
}

