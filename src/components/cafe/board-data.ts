/**
 * View-model layer for the WeekBoard.
 *
 * No modelling happens here. The engine hands the interface `CellMetrics`, in
 * which the counting fields (arrivals, served, lost, items, revenue, staff
 * hours) are **weekly totals** while the rate-like fields (hoursOpen, staffing,
 * utilisation, waits, queueSeries) already describe **one representative day**.
 * `CellMetrics.days` is the documented divisor between the two. Everything in
 * this file is that division plus the max() calls a shared drawing scale needs —
 * presentation arithmetic, not domain arithmetic.
 *
 * The board draws per-day figures so the three rows are comparable: a weekday
 * cell holds five days of trade, and left as a weekly total it would tower over
 * a Saturday cell that genuinely has more people in it.
 */

import {
  DAYPARTS,
  DAYPART_WINDOWS,
  DAY_TYPES,
  PRODUCT_GROUPS,
  STAFF_ROLES,
} from "@/lib/model/types";
import type {
  CellMetrics,
  DayType,
  Daypart,
  ProductGroup,
  StaffRole,
} from "@/lib/model/types";

/** A figure that arrived broken is drawn as nothing, never as a stray mark. */
function safe(value: number | undefined): number {
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}

function perDay(total: number | undefined, days: number): number {
  const value = safe(total);
  return days > 0 ? value / days : 0;
}

function mapGroups(
  source: Record<ProductGroup, number> | undefined,
  days: number,
): Record<ProductGroup, number> {
  return {
    coffee: perDay(source?.coffee, days),
    otherDrinks: perDay(source?.otherDrinks, days),
    food: perDay(source?.food, days),
  };
}

function sumGroups(source: Record<ProductGroup, number>): number {
  return PRODUCT_GROUPS.reduce((total, group) => total + source[group], 0);
}

export interface GroupTotals {
  prepared: number;
  sold: number;
  wasted: number;
  demanded: number;
}

/** One (day type, daypart) square, ready to draw. */
export interface CellView {
  key: string;
  dayType: DayType;
  daypart: Daypart;
  /** 5 for a weekday cell, 1 for Saturday and Sunday. */
  days: number;
  /** False when the café is shut across this window — drawn as a cream block. */
  open: boolean;
  /** Open hours inside this daypart on one day of this type. */
  hoursOpen: number;
  /** Hours in the daypart window itself, so partial opening can be shown. */
  windowHours: number;

  /* Per representative day. */
  arrivals: number;
  served: number;
  lost: number;
  lostToWait: number;
  lostToCapacity: number;
  lostToUnavailable: number;
  revenueIncGst: number;
  itemsPerDay: Record<ProductGroup, GroupTotals>;
  itemsSoldTotal: number;
  itemsWastedTotal: number;

  /* Already per representative day in `CellMetrics`. */
  avgWaitMinutes: number;
  maxWaitMinutes: number;
  maxQueue: number;
  queueSeries: number[];
  staffing: Record<StaffRole, number>;
  utilisation: Record<StaffRole, number>;

  /* Weekly totals, kept for the popover's "across the week" line. */
  weekArrivals: number;
  weekServed: number;
  weekLost: number;
  weekRevenueIncGst: number;
  weekStaffHours: Record<StaffRole, number>;
}

export function cellKey(dayType: DayType, daypart: Daypart): string {
  return `${dayType}:${daypart}`;
}

function toCellView(cell: CellMetrics): CellView {
  const days = safe(cell.days) > 0 ? cell.days : 1;
  const window = DAYPART_WINDOWS[cell.daypart];
  const hoursOpen = safe(cell.hoursOpen);

  const prepared = mapGroups(cell.itemsPrepared, days);
  const sold = mapGroups(cell.itemsSold, days);
  const wasted = mapGroups(cell.itemsWasted, days);
  const demanded = mapGroups(cell.itemsDemanded, days);

  const itemsPerDay = {
    coffee: {
      prepared: prepared.coffee,
      sold: sold.coffee,
      wasted: wasted.coffee,
      demanded: demanded.coffee,
    },
    otherDrinks: {
      prepared: prepared.otherDrinks,
      sold: sold.otherDrinks,
      wasted: wasted.otherDrinks,
      demanded: demanded.otherDrinks,
    },
    food: {
      prepared: prepared.food,
      sold: sold.food,
      wasted: wasted.food,
      demanded: demanded.food,
    },
  } satisfies Record<ProductGroup, GroupTotals>;

  return {
    key: cellKey(cell.dayType, cell.daypart),
    dayType: cell.dayType,
    daypart: cell.daypart,
    days,
    open: hoursOpen > 0,
    hoursOpen,
    windowHours: window.end - window.start,

    arrivals: perDay(cell.arrivals, days),
    served: perDay(cell.served, days),
    lost: perDay(cell.lost, days),
    lostToWait: perDay(cell.lostToWait, days),
    lostToCapacity: perDay(cell.lostToCapacity, days),
    lostToUnavailable: perDay(cell.lostToUnavailable, days),
    revenueIncGst: perDay(cell.revenueIncGst, days),
    itemsPerDay,
    itemsSoldTotal: sumGroups(sold),
    itemsWastedTotal: sumGroups(wasted),

    avgWaitMinutes: safe(cell.avgWaitMinutes),
    maxWaitMinutes: safe(cell.maxWaitMinutes),
    maxQueue: safe(cell.maxQueue),
    queueSeries: (cell.queueSeries ?? []).map(safe),
    staffing: {
      barista: safe(cell.staffing?.barista),
      frontOfHouse: safe(cell.staffing?.frontOfHouse),
      kitchen: safe(cell.staffing?.kitchen),
    },
    utilisation: {
      barista: safe(cell.utilisation?.barista),
      frontOfHouse: safe(cell.utilisation?.frontOfHouse),
      kitchen: safe(cell.utilisation?.kitchen),
    },

    weekArrivals: safe(cell.arrivals),
    weekServed: safe(cell.served),
    weekLost: safe(cell.lost),
    weekRevenueIncGst: safe(cell.revenueIncGst),
    weekStaffHours: {
      barista: safe(cell.staffHours?.barista),
      frontOfHouse: safe(cell.staffHours?.frontOfHouse),
      kitchen: safe(cell.staffHours?.kitchen),
    },
  };
}

/** Cells keyed by square, so a missing cell reads as "closed" instead of crashing. */
export function indexCells(cells: readonly CellMetrics[] | undefined): Map<string, CellView> {
  const index = new Map<string, CellView>();
  for (const cell of cells ?? []) {
    if (!DAY_TYPES.includes(cell.dayType) || !DAYPARTS.includes(cell.daypart)) continue;
    index.set(cellKey(cell.dayType, cell.daypart), toCellView(cell));
  }
  return index;
}

/**
 * One set of drawing scales for the whole board, computed across the proposed
 * *and* baseline cells so a ghost mark and the bar it sits over are measured
 * with the same ruler. Every maximum has a floor of 1 so an empty week draws
 * empty tracks rather than dividing by zero.
 */
export interface BoardScales {
  arrivalsPerDay: number;
  queue: number;
  waitMinutes: number;
  itemsPerDay: number;
}

export function computeScales(
  cellSets: ReadonlyArray<Map<string, CellView>>,
  waitToleranceMinutes: number,
): BoardScales {
  let arrivals = 0;
  let queue = 0;
  let wait = 0;
  let items = 0;

  for (const cells of cellSets) {
    for (const cell of cells.values()) {
      arrivals = Math.max(arrivals, cell.arrivals);
      queue = Math.max(queue, cell.maxQueue, ...cell.queueSeries);
      wait = Math.max(wait, cell.maxWaitMinutes, cell.avgWaitMinutes);
      for (const group of PRODUCT_GROUPS) {
        const totals = cell.itemsPerDay[group];
        items = Math.max(items, totals.sold + totals.wasted);
      }
    }
  }

  const tolerance = safe(waitToleranceMinutes);
  return {
    arrivalsPerDay: Math.max(1, arrivals),
    queue: Math.max(1, queue),
    // Always leave the tolerance mark inside the track, even on a calm week.
    waitMinutes: Math.max(1, wait, tolerance * 1.25),
    itemsPerDay: Math.max(1, items),
  };
}

/** Clamped 0–100 percentage of a scale, for a CSS width or an SVG coordinate. */
export function share(value: number, scale: number): number {
  if (!Number.isFinite(value) || !Number.isFinite(scale) || scale <= 0) return 0;
  return Math.max(0, Math.min(100, (value / scale) * 100));
}

/** Roles actually on shift in a cell, in the model's canonical order. */
export function rosteredRoles(cell: CellView): StaffRole[] {
  return STAFF_ROLES.filter((role) => cell.staffing[role] > 0);
}

/** Groups with something to show, so a cell with no food does not draw an empty rule. */
export function activeGroups(cell: CellView): ProductGroup[] {
  return PRODUCT_GROUPS.filter((group) => {
    const totals = cell.itemsPerDay[group];
    return totals.sold + totals.wasted + totals.prepared > 0.05;
  });
}
