/**
 * Presentation helpers for the assumptions sheet.
 *
 * The registry stores a value and a free-text unit ("AUD/hour", "ratio of base
 * rate", "× base rate", "% of wages"). This turns that pair into a figure the
 * owner reads at a glance plus the remainder of the unit, without inventing a
 * number: every branch delegates to `src/lib/format.ts`.
 *
 * Pure TypeScript — no React, no store.
 */

import type { Assumption } from "@/lib/model/types";
import type { AssumptionValue } from "@/lib/model/assumptions";
import { formatAud, formatCount, formatFractionAsPercent, formatHours, formatMinutes, formatPercent } from "@/lib/format";

export interface FormattedAssumption {
  /** The figure itself, always mono-set. */
  value: string;
  /** Whatever the unit still says once the figure has absorbed its symbol. */
  unit?: string;
}

/**
 * `formatIsoDate` now lives beside the other formatters in `src/lib/format.ts`
 * (it is presentation-only and nothing about it is specific to assumptions);
 * it is re-exported here so existing imports keep working.
 */
export { formatIsoDate } from "@/lib/format";

function trimmed(unit: string, prefix: string): string | undefined {
  const rest = unit.slice(prefix.length).trim();
  return rest.length === 0 ? undefined : rest;
}

/** The precision the value actually carries: 4.75 keeps two places, 36 keeps none. */
function significantDecimals(value: number): 0 | 1 | 2 {
  if (Number.isInteger(value)) return 0;
  return Number.isInteger(value * 10) ? 1 : 2;
}

/** A plain number, showing decimals only where the value actually has them. */
function plain(value: number): string {
  return formatCount(value, significantDecimals(value));
}

export function formatAssumptionValue(
  assumption: Assumption<AssumptionValue>,
): FormattedAssumption {
  const { value, unit } = assumption;
  if (typeof value === "string") return { value };

  if (unit.startsWith("AUD")) {
    // Rates and prices are cents-precise; a threshold in the millions is not.
    const decimals = Math.abs(value) >= 10000 ? 0 : 2;
    return { value: formatAud(value, { decimals }), unit: trimmed(unit, "AUD") };
  }
  if (unit.startsWith("ratio")) {
    return { value: formatFractionAsPercent(value), unit: trimmed(unit, "ratio") };
  }
  if (unit.startsWith("%")) {
    // A published rate keeps every figure it was published with: 4.75%, not 4.8%.
    return { value: formatPercent(value, significantDecimals(value)), unit: trimmed(unit, "%") };
  }
  if (unit.startsWith("×")) {
    return { value: `${plain(value)}×`, unit: trimmed(unit, "×") };
  }
  if (unit === "hours") return { value: formatHours(value) };
  if (unit === "minutes") return { value: formatMinutes(value) };

  return { value: plain(value), unit };
}
