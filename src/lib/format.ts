/**
 * Presentation-only formatting for Tradeoff Café.
 *
 * Pure TypeScript: no React, no Next, no DOM. Every figure the interface shows
 * is produced by the model or the engine and passed through here, so rounding,
 * grouping and sign conventions are decided in exactly one place.
 *
 * Conventions (deliberate, "honest ledger" house style):
 * - Negatives use the typographic minus U+2212, not a hyphen, so figures line
 *   up in the DM Mono tabular columns.
 * - Signs sit outside the currency symbol ("−$56.20"), which is how an
 *   Australian bank statement reads.
 * - Anything non-finite renders as an em dash rather than "NaN": a broken
 *   number must never look like a real one.
 */

import type { MetricLabel } from "./model/types";

/** Shown wherever a figure is unavailable or a change rounds to nothing. */
export const EM_DASH = "—";

/** Joins the two ends of a range of positive figures: "$379–$2,513". */
export const EN_DASH = "–";

const MINUS = "−";
const PLUS = "+";

const GLYPH_UP = "▲";
const GLYPH_DOWN = "▼";

/** Rounds half away from zero so −0.5 and +0.5 are treated symmetrically. */
function roundTo(value: number, decimals: number): number {
  const factor = 10 ** decimals;
  const sign = value < 0 ? -1 : 1;
  return (sign * Math.round(Math.abs(value) * factor)) / factor;
}

function groupThousands(integerDigits: string): string {
  return integerDigits.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
}

/** Absolute magnitude, fixed decimals, thousands-grouped. No sign. */
function magnitude(value: number, decimals: number): string {
  const fixed = Math.abs(value).toFixed(decimals);
  const [whole, fraction] = fixed.split(".");
  const grouped = groupThousands(whole);
  return fraction === undefined ? grouped : `${grouped}.${fraction}`;
}

function signFor(rounded: number, signed: boolean): string {
  if (rounded < 0) return MINUS;
  return signed && rounded > 0 ? PLUS : "";
}

export interface CurrencyOptions {
  /** 0 for weekly totals (the default), 2 for per-item prices and rates. */
  decimals?: 0 | 2;
  /** Show a leading "+" on positive values. Negatives always show "−". */
  signed?: boolean;
}

/** `formatAud(1234)` → "$1,234"; `formatAud(-56.2, { decimals: 2 })` → "−$56.20". */
export function formatAud(value: number, options: CurrencyOptions = {}): string {
  if (!Number.isFinite(value)) return EM_DASH;
  const decimals = options.decimals ?? 0;
  const rounded = roundTo(value, decimals);
  return `${signFor(rounded, options.signed ?? false)}$${magnitude(rounded, decimals)}`;
}

/**
 * `value` is already in percentage points (32.4 → "32.4%"), matching the
 * owner-constraint fields that are expressed 0–100.
 */
export function formatPercent(value: number, decimals = 1): string {
  if (!Number.isFinite(value)) return EM_DASH;
  const rounded = roundTo(value, decimals);
  return `${signFor(rounded, false)}${magnitude(rounded, decimals)}%`;
}

/**
 * For the metrics stored as a 0–1 ratio (staff utilisation): 0.82 → "82%".
 * Kept separate from `formatPercent` so no caller has to guess the unit.
 */
export function formatFractionAsPercent(fraction: number, decimals = 0): string {
  if (!Number.isFinite(fraction)) return EM_DASH;
  return formatPercent(fraction * 100, decimals);
}

/** `formatMinutes(3.42)` → "3.4 min". */
export function formatMinutes(value: number, decimals = 1): string {
  if (!Number.isFinite(value)) return EM_DASH;
  const rounded = roundTo(value, decimals);
  return `${signFor(rounded, false)}${magnitude(rounded, decimals)} min`;
}

/** `formatHours(38.5)` → "38.5 h". */
export function formatHours(value: number, decimals = 1): string {
  if (!Number.isFinite(value)) return EM_DASH;
  const rounded = roundTo(value, decimals);
  return `${signFor(rounded, false)}${magnitude(rounded, decimals)} h`;
}

/** `formatCount(1234.6)` → "1,235". Customers, cups, items. */
export function formatCount(value: number, decimals = 0): string {
  if (!Number.isFinite(value)) return EM_DASH;
  const rounded = roundTo(value, decimals);
  return `${signFor(rounded, false)}${magnitude(rounded, decimals)}`;
}

/**
 * A rate written as the operation it performs, for a ledger that shows its
 * working: `formatMultiplier(1.25)` → "×1.25", `formatDivisor(1.1)` → "÷1.10".
 * Two decimals, because an award penalty of 1.5 and one of 1.05 must not both
 * read as "×1.5".
 */
export function formatMultiplier(value: number, decimals = 2): string {
  if (!Number.isFinite(value)) return EM_DASH;
  return `×${magnitude(roundTo(value, decimals), decimals)}`;
}

export function formatDivisor(value: number, decimals = 2): string {
  if (!Number.isFinite(value)) return EM_DASH;
  return `÷${magnitude(roundTo(value, decimals), decimals)}`;
}

/**
 * A line the ledger takes *away*: the amount as it is, behind the ledger's
 * minus. `formatDeduction(2314)` → "−$2,314".
 *
 * The sign is a statement about the row, not about the figure, so the caller
 * passes the amount it was given rather than negating a café number itself —
 * and a deduction that arrives already negative still prints one minus.
 */
export function formatDeduction(value: number, options: CurrencyOptions = {}): string {
  if (!Number.isFinite(value)) return EM_DASH;
  return `${MINUS}${formatAud(Math.abs(value), { ...options, signed: false })}`;
}

/**
 * Decimal trading hours → wall clock. `formatTime(6.5)` → "6:30 am".
 * 24 wraps to "12:00 am" so a midnight close reads correctly.
 */
export function formatTime(decimalHours: number): string {
  if (!Number.isFinite(decimalHours)) return EM_DASH;
  const totalMinutes = Math.round(decimalHours * 60);
  const wrapped = ((totalMinutes % 1440) + 1440) % 1440;
  const hour24 = Math.floor(wrapped / 60);
  const minute = wrapped % 60;
  const meridiem = hour24 < 12 ? "am" : "pm";
  const hour12 = hour24 % 12 === 0 ? 12 : hour24 % 12;
  return `${hour12}:${String(minute).padStart(2, "0")} ${meridiem}`;
}

/** `formatTimeRange(6.5, 15)` → "6:30 am – 3:00 pm". */
export function formatTimeRange(openAt: number, closeAt: number): string {
  return `${formatTime(openAt)} – ${formatTime(closeAt)}`;
}

/** Units a metric delta can carry. `points` = percentage points. */
export type DeltaUnit =
  | "aud"
  | "price"
  | "percent"
  | "points"
  | "minutes"
  | "hours"
  | "count"
  | "none";

export type DeltaDirection = "up" | "down" | "flat";

/** Display precision per unit — also decides when a change rounds away to flat. */
const UNIT_DECIMALS: Record<DeltaUnit, number> = {
  aud: 0,
  price: 2,
  percent: 1,
  points: 1,
  minutes: 1,
  hours: 1,
  count: 0,
  none: 0,
};

export function deltaDecimals(unit: DeltaUnit): number {
  return UNIT_DECIMALS[unit];
}

/**
 * Direction is decided *after* rounding to the displayed precision, so a change
 * the owner cannot see on screen is never labelled as movement.
 */
export function deltaDirection(delta: number, unit: DeltaUnit = "none"): DeltaDirection {
  if (!Number.isFinite(delta)) return "flat";
  const rounded = roundTo(delta, UNIT_DECIMALS[unit]);
  if (rounded > 0) return "up";
  if (rounded < 0) return "down";
  return "flat";
}

export function deltaGlyph(direction: DeltaDirection): string {
  if (direction === "up") return GLYPH_UP;
  if (direction === "down") return GLYPH_DOWN;
  return EM_DASH;
}

/** Signed magnitude with its unit, no glyph: "+$1,240", "−3.4 min", "+2.5 pts". */
export function formatDeltaMagnitude(delta: number, unit: DeltaUnit = "none"): string {
  if (!Number.isFinite(delta)) return EM_DASH;
  const decimals = UNIT_DECIMALS[unit];
  const rounded = roundTo(delta, decimals);
  const sign = signFor(rounded, true);
  const digits = magnitude(rounded, decimals);
  switch (unit) {
    case "aud":
    case "price":
      return `${sign}$${digits}`;
    case "percent":
      return `${sign}${digits}%`;
    case "points":
      return `${sign}${digits} pts`;
    case "minutes":
      return `${sign}${digits} min`;
    case "hours":
      return `${sign}${digits} h`;
    case "count":
    case "none":
      return `${sign}${digits}`;
  }
}

/**
 * `formatDelta(1240, "aud")` → "▲ +$1,240"; a change that rounds to zero is a
 * bare em dash, because "$0" implies a measurement that was actually taken.
 */
export function formatDelta(delta: number, unit: DeltaUnit = "none"): string {
  const direction = deltaDirection(delta, unit);
  if (direction === "flat") return EM_DASH;
  return `${deltaGlyph(direction)} ${formatDeltaMagnitude(delta, unit)}`;
}

/** Screen-reader wording for a delta; glyphs alone announce badly. */
export function formatDeltaSpoken(delta: number, unit: DeltaUnit = "none"): string {
  const direction = deltaDirection(delta, unit);
  if (direction === "flat") return "no change";
  const magnitudeText = formatDeltaMagnitude(delta, unit).replace(PLUS, "").replace(MINUS, "");
  return `${direction} ${magnitudeText}`;
}

/**
 * Renders any headline metric from its `METRIC_LABELS` entry, so a surface can
 * display a metric it has never heard of without knowing its unit:
 * `formatMetric(0.6, METRIC_LABELS.utilisationBarista)` → "60%".
 */
export function formatMetric(value: number, label: MetricLabel): string {
  switch (label.format) {
    case "aud":
      return formatAud(value);
    case "percent":
      return formatPercent(value);
    case "minutes":
      return formatMinutes(value);
    case "hours":
      return formatHours(value);
    case "ratio":
      return formatFractionAsPercent(value);
    case "count":
      return formatCount(value);
  }
}

/** The delta unit a metric's own format implies — percentages move in points. */
export function deltaUnitForMetric(label: MetricLabel): DeltaUnit {
  switch (label.format) {
    case "aud":
      return "aud";
    case "percent":
    case "ratio":
      return "points";
    case "minutes":
      return "minutes";
    case "hours":
      return "hours";
    case "count":
      return "count";
  }
}

/**
 * Both ends of a range of the same metric: "$24,128–$26,834".
 *
 * A negative end brings its own typographic minus, and an en dash pressed up
 * against one reads as a second dash ("−$5,098–−$4,066"), so any range that
 * shows a negative is joined with the word "to" instead. The decision is made
 * on the *rendered* strings, not the raw numbers, so a figure that rounds away
 * to "$0" does not quietly change the joiner.
 */
export function formatMetricRange(low: number, high: number, label: MetricLabel): string {
  const lowText = formatMetric(low, label);
  const highText = formatMetric(high, label);
  const negative = lowText.startsWith(MINUS) || highText.startsWith(MINUS);
  return negative ? `${lowText} to ${highText}` : `${lowText}${EN_DASH}${highText}`;
}

/**
 * How many decimals a metric's own tile prints, counted in the unit its delta
 * is spoken in — utilisation is stored 0–1, shown as a whole percentage, and
 * moved in percentage points, so it is 0 here and not 2.
 */
export function metricDisplayDecimals(label: MetricLabel): number {
  switch (label.format) {
    case "aud":
      return 0;
    case "percent":
      return 1;
    case "minutes":
      return 1;
    case "hours":
      return 1;
    case "ratio":
      return 0;
    case "count":
      return 0;
  }
}

/** Stored value × this = the number on screen. Ratios are shown as percentages. */
export function metricDisplayScale(label: MetricLabel): number {
  return label.format === "ratio" ? 100 : 1;
}

/**
 * The change between two figures *as displayed*: each end rounded to the
 * precision its own tile prints, and only then subtracted.
 *
 * Subtracting first and rounding afterwards produces a chip the owner cannot
 * verify — "2,254 → 2,251" showing "▼ −4" — because the tiles round
 * independently. Rounding first means the chip is always exactly the difference
 * between the two numbers on screen.
 */
export function displayedDelta(reference: number, candidate: number, label: MetricLabel): number {
  if (!Number.isFinite(reference) || !Number.isFinite(candidate)) return Number.NaN;
  const scale = metricDisplayScale(label);
  const decimals = metricDisplayDecimals(label);
  return roundTo(candidate * scale, decimals) - roundTo(reference * scale, decimals);
}

/** Title Case for a machine-ish label. `titleCase("front of house")` → "Front Of House". */
export function titleCase(value: string): string {
  return value.replace(/\b[a-z]/g, (letter) => letter.toUpperCase());
}

/** camelCase domain keys → readable labels: "otherDrinks" → "Other drinks". */
export function humanise(value: string): string {
  const spaced = value.replace(/([a-z0-9])([A-Z])/g, "$1 $2").toLowerCase();
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
}

const MONTH_NAMES = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

/**
 * `formatIsoDate("2026-07-01")` → "1 July 2026". Reads the date part of the
 * string rather than constructing a `Date`, so it cannot drift a day either way
 * with the reader's time zone and renders identically on server and client.
 */
export function formatIsoDate(iso: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  if (!match) return iso;
  const [, year, month, day] = match;
  const monthName = MONTH_NAMES[Number(month) - 1];
  if (monthName === undefined) return iso;
  return `${Number(day)} ${monthName} ${year}`;
}
