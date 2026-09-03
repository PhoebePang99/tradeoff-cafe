/**
 * Reshaping engine cells into chart rows.
 *
 * Nothing here computes a metric: every number is a value `CellMetrics` already
 * carries, either summed across the dayparts of a day or divided by the days a
 * cell stands for. Kept out of the chart components so it can be tested in node
 * under vitest, which cannot render JSX.
 */

import type { CellMetrics, Daypart, DayType, ProductGroup } from "@/lib/model/types";

export interface DayCustomers {
  served: number;
  lost: number;
}

/**
 * Cell counting fields are **weekly totals** — a weekday cell already covers all
 * five weekday-days — so they are divided by `cell.days` to put one Saturday
 * beside one weekday rather than beside five of them.
 */
export function customersPerDay(
  cells: readonly CellMetrics[],
  dayType: DayType,
): DayCustomers {
  let served = 0;
  let lost = 0;
  let days = 0;
  for (const cell of cells) {
    if (cell.dayType !== dayType) continue;
    served += cell.served;
    lost += cell.lost;
    days = cell.days;
  }
  if (days <= 0) return { served: 0, lost: 0 };
  return { served: served / days, lost: lost / days };
}

/**
 * `avgWaitMinutes` is already a per-representative-day rate; no divisor.
 *
 * A shut cell has no wait to report. The engine stores `avgWaitMinutes: 0`
 * whenever nobody was served, so a closed Sunday would otherwise be drawn as a
 * flawless zero-minute queue and closing a day would read as the biggest service
 * improvement on the chart. `hoursOpen === 0` is the field that tells the two
 * apart, and `null` is the honest answer — Recharts skips a null datum, so no bar
 * is drawn at all.
 */
export function waitInCell(
  cells: readonly CellMetrics[],
  dayType: DayType,
  daypart: Daypart,
): number | null {
  const cell = cells.find(
    (candidate) => candidate.dayType === dayType && candidate.daypart === daypart,
  );
  if (cell === undefined || cell.hoursOpen <= 0) return null;
  return cell.avgWaitMinutes;
}

/**
 * True when the run covered this day and every daypart of it is shut. A day the
 * run never produced is not "closed", it is unknown, so it says nothing.
 */
export function isDayClosed(cells: readonly CellMetrics[], dayType: DayType): boolean {
  const dayCells = cells.filter((cell) => cell.dayType === dayType);
  return dayCells.length > 0 && dayCells.every((cell) => cell.hoursOpen <= 0);
}

/** Items thrown out across the whole week — a weekly total, summed as stored. */
export function wastedItems(cells: readonly CellMetrics[], group: ProductGroup): number {
  let total = 0;
  for (const cell of cells) total += cell.itemsWasted[group];
  return total;
}

/**
 * One ceiling for the three wait panels, or three charts of the same height say
 * three different things. Rounded up to the next half minute, and never below
 * the owner's own limit so the dotted rule is always on the page.
 */
export function waitCeiling(
  cellSets: readonly (readonly CellMetrics[])[],
  limitMinutes: number | undefined,
): number {
  let peak = limitMinutes !== undefined && Number.isFinite(limitMinutes) ? limitMinutes : 0;
  for (const cells of cellSets) {
    for (const cell of cells) {
      if (Number.isFinite(cell.avgWaitMinutes)) peak = Math.max(peak, cell.avgWaitMinutes);
    }
  }
  return Math.max(1, Math.ceil((peak + 0.5) * 2) / 2);
}
