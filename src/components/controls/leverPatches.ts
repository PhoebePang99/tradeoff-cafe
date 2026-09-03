/**
 * Bookkeeping for the lever pane.
 *
 * Pure TypeScript on top of the model: it builds the dot-path patches that go to
 * `setParameters`, and answers the two questions the panel keeps asking — which
 * levers have moved off the baseline, and which ones are locked.
 *
 * Nothing here computes a domain metric. Every value it puts in a patch was read
 * out of a `ScenarioParameters` that the store already owns.
 */

import { formatTime } from "@/lib/format";
import { getParameterValue, isPathLocked, listParameterPathInfos, lockStateFor } from "@/lib/model";
import { DAYPARTS, SAMPLE_LOCK_REASONS, STAFF_ROLES } from "@/lib/model";
import type {
  DayType,
  Daypart,
  DeepPartial,
  HoursByDay,
  ParameterPath,
  ParameterPathInfo,
  PrepLevels,
  Prices,
  ProductGroup,
  Roster,
  ScenarioParameters,
  StaffRole,
  TradingHours,
} from "@/lib/model";

/** Every settable leaf, in the model's own canonical order. */
const LEVER_INFOS: readonly ParameterPathInfo[] = listParameterPathInfos();

export function leverInfos(): readonly ParameterPathInfo[] {
  return LEVER_INFOS;
}

/* ------------------------------------------------------------------ *
 * Paths
 * ------------------------------------------------------------------ */

export function pricePath(group: ProductGroup): ParameterPath {
  return `prices.${group}`;
}

export function prepPath(group: ProductGroup): ParameterPath {
  return `prep.${group}`;
}

export function hoursPath(day: DayType): ParameterPath {
  return `hours.${day}`;
}

export function hoursPathsForDay(day: DayType): ParameterPath[] {
  return [`hours.${day}.open`, `hours.${day}.openAt`, `hours.${day}.closeAt`];
}

export function rosterDayPath(day: DayType): ParameterPath {
  return `roster.${day}`;
}

export function rosterCellPath(day: DayType, daypart: Daypart, role: StaffRole): ParameterPath {
  return `roster.${day}.${daypart}.${role}`;
}

export function rosterPathsForDay(day: DayType): ParameterPath[] {
  return DAYPARTS.flatMap((daypart) =>
    STAFF_ROLES.map((role) => rosterCellPath(day, daypart, role)),
  );
}

/* ------------------------------------------------------------------ *
 * Which levers have moved, and which are locked
 * ------------------------------------------------------------------ */

/**
 * Leaves whose draft value differs from the baseline. Exact equality is right
 * here: both sides came off the same step grid, snapped by the model.
 */
export function changedLeverPaths(
  draft: ScenarioParameters,
  baseline: ScenarioParameters,
): ParameterPathInfo[] {
  return LEVER_INFOS.filter(
    (info) => getParameterValue(draft, info.path) !== getParameterValue(baseline, info.path),
  );
}

export function lockedLeafCount(locks: readonly ParameterPath[]): number {
  return LEVER_INFOS.reduce(
    (count, info) => (isPathLocked(info.path, locks) ? count + 1 : count),
    0,
  );
}

/**
 * The twelve groups the pane actually draws a padlock beside, named as the owner
 * would say them.
 *
 * The footer used to count locked *leaves*, so the single shipped lock on
 * `hours.saturday` reported "3 levers locked" against one visible padlock. What
 * can be counted honestly is what is on the screen.
 */
const LOCK_GROUPS: readonly { readonly path: ParameterPath; readonly label: string }[] = [
  { path: pricePath("coffee"), label: "coffee price" },
  { path: pricePath("otherDrinks"), label: "other drinks price" },
  { path: pricePath("food"), label: "food price" },
  { path: hoursPath("weekday"), label: "weekday hours" },
  { path: hoursPath("saturday"), label: "Saturday hours" },
  { path: hoursPath("sunday"), label: "Sunday hours" },
  { path: rosterDayPath("weekday"), label: "weekday roster" },
  { path: rosterDayPath("saturday"), label: "Saturday roster" },
  { path: rosterDayPath("sunday"), label: "Sunday roster" },
  { path: prepPath("coffee"), label: "coffee prep" },
  { path: prepPath("otherDrinks"), label: "other drinks prep" },
  { path: prepPath("food"), label: "food prep" },
];

/** The names of the groups showing a closed or part-closed padlock, in pane order. */
export function lockedGroupLabels(locks: readonly ParameterPath[]): string[] {
  return LOCK_GROUPS.filter((group) => lockStateFor(group.path, locks) !== "unlocked").map(
    (group) => group.label,
  );
}

/** "Saturday hours locked" — the footer line, naming what the owner can see. */
export function lockedSummary(locks: readonly ParameterPath[]): string {
  const labels = lockedGroupLabels(locks);
  if (labels.length === 0) return "Nothing locked";
  if (labels.length === 1) return `${labels[0]} locked`;
  if (labels.length === 2) return `${labels[0]} and ${labels[1]} locked`;
  return `${labels.length} locked: ${labels[0]}, ${labels[1]} and ${labels.length - 2} more`;
}

/**
 * The explanation for a lock the sample shipped with, or undefined for one the
 * owner made — nobody has to be told why their own padlock is closed.
 */
export function lockReasonFor(
  path: ParameterPath,
  locks: readonly ParameterPath[],
): string | undefined {
  return locks.includes(path) ? SAMPLE_LOCK_REASONS[path] : undefined;
}

/** Segment-aware prefix test, so `prices.cof` never matches `prices.coffee`. */
function covers(prefix: string, path: string): boolean {
  return path === prefix || path.startsWith(`${prefix}.`);
}

/**
 * `lockStateFor` and its `LockState` now live in the model beside `isPathLocked`
 * (`src/lib/model/constraints.ts`), so every surface that shows a group padlock
 * reads the same answer. Re-exported here for the editors in this directory.
 */
export { lockStateFor };
export type { LockState } from "@/lib/model/constraints";

/**
 * The lock array after clicking the padlock on `path`.
 *
 * A fully locked group unlocks: every lock that still binds the path is dropped
 * — the one on it, any broader lock above it, and any narrower locks beneath it
 * — because a padlock that looks open must actually let the field be edited.
 * Anything less than fully locked locks, dropping the locks it makes redundant
 * so the array stays the shortest description of the same state.
 */
export function toggleLock(path: ParameterPath, locks: readonly ParameterPath[]): ParameterPath[] {
  if (lockStateFor(path, locks) === "locked") {
    return locks.filter((lock) => !covers(lock, path) && !covers(path, lock));
  }
  return [...locks.filter((lock) => !covers(path, lock)), path];
}

/* ------------------------------------------------------------------ *
 * Patch builders
 * ------------------------------------------------------------------ */

export function pricePatch(group: ProductGroup, value: number): DeepPartial<ScenarioParameters> {
  const prices: DeepPartial<Prices> = {};
  prices[group] = value;
  return { prices };
}

export function prepPatch(group: ProductGroup, value: number): DeepPartial<ScenarioParameters> {
  const prep: DeepPartial<PrepLevels> = {};
  prep[group] = value;
  return { prep };
}

export function hoursPatch(
  day: DayType,
  change: DeepPartial<TradingHours>,
): DeepPartial<ScenarioParameters> {
  const hours: DeepPartial<HoursByDay> = {};
  hours[day] = change;
  return { hours };
}

export function rosterPatch(
  day: DayType,
  daypart: Daypart,
  role: StaffRole,
  value: number,
): DeepPartial<ScenarioParameters> {
  const byRole: DeepPartial<Record<StaffRole, number>> = {};
  byRole[role] = value;
  const byDaypart: DeepPartial<Record<Daypart, Record<StaffRole, number>>> = {};
  byDaypart[daypart] = byRole;
  const roster: DeepPartial<Roster> = {};
  roster[day] = byDaypart;
  return { roster };
}

/** Nine headcounts at once — used by "copy this roster onto another day". */
export function rosterDayPatch(
  day: DayType,
  source: Record<Daypart, Record<StaffRole, number>>,
): DeepPartial<ScenarioParameters> {
  const byDaypart: DeepPartial<Record<Daypart, Record<StaffRole, number>>> = {};
  for (const daypart of DAYPARTS) {
    const byRole: DeepPartial<Record<StaffRole, number>> = {};
    for (const role of STAFF_ROLES) byRole[role] = source[daypart][role];
    byDaypart[daypart] = byRole;
  }
  const roster: DeepPartial<Roster> = {};
  roster[day] = byDaypart;
  return { roster };
}

/**
 * A patch that copies the named leaves out of `source` — the shape every reset
 * uses, from one field back to the baseline up to the whole pane.
 */
export function patchForPaths(
  paths: readonly ParameterPath[],
  source: ScenarioParameters,
): DeepPartial<ScenarioParameters> {
  const prices: DeepPartial<Prices> = {};
  const prep: DeepPartial<PrepLevels> = {};
  const hours: DeepPartial<HoursByDay> = {};
  const roster: DeepPartial<Roster> = {};

  for (const path of paths) {
    const value = getParameterValue(source, path);
    if (value === undefined) continue;
    const parts = path.split(".");

    if (parts[0] === "prices" && typeof value === "number") {
      prices[parts[1] as ProductGroup] = value;
      continue;
    }
    if (parts[0] === "prep" && typeof value === "number") {
      prep[parts[1] as ProductGroup] = value;
      continue;
    }
    if (parts[0] === "hours") {
      const day = parts[1] as DayType;
      const entry: DeepPartial<TradingHours> = hours[day] ?? {};
      if (parts[2] === "open" && typeof value === "boolean") entry.open = value;
      if (parts[2] === "openAt" && typeof value === "number") entry.openAt = value;
      if (parts[2] === "closeAt" && typeof value === "number") entry.closeAt = value;
      hours[day] = entry;
      continue;
    }
    if (parts[0] === "roster" && typeof value === "number") {
      const day = parts[1] as DayType;
      const byDaypart: DeepPartial<Record<Daypart, Record<StaffRole, number>>> = roster[day] ?? {};
      const byRole: DeepPartial<Record<StaffRole, number>> = byDaypart[parts[2] as Daypart] ?? {};
      byRole[parts[3] as StaffRole] = value;
      byDaypart[parts[2] as Daypart] = byRole;
      roster[day] = byDaypart;
    }
  }

  const patch: DeepPartial<ScenarioParameters> = {};
  if (Object.keys(prices).length > 0) patch.prices = prices;
  if (Object.keys(prep).length > 0) patch.prep = prep;
  if (Object.keys(hours).length > 0) patch.hours = hours;
  if (Object.keys(roster).length > 0) patch.roster = roster;
  return patch;
}

/* ------------------------------------------------------------------ *
 * Small display helpers
 * ------------------------------------------------------------------ */

/** `6` → "6 am". Column headers have no room for "6:00 am". */
export function compactTime(hour: number): string {
  return formatTime(hour).replace(":00", "");
}

/** `1.05` → "1.05×", the preparation multiplier as the owner reads it. */
export function formatMultiplier(value: number): string {
  return `${value.toFixed(2)}×`;
}
