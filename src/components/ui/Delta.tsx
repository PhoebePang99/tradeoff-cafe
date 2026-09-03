import type { CSSProperties } from "react";

import {
  type DeltaUnit,
  deltaDirection,
  deltaGlyph,
  formatDeltaMagnitude,
  formatDeltaSpoken,
} from "@/lib/format";

/** Which way is good for this metric. Profit is `higher`; wait time is `lower`. */
export type DeltaSense = "higher" | "lower" | "neutral";
export type DeltaVerdict = "better" | "worse" | "same";

export interface DeltaProps {
  /** Proposed minus baseline, already computed by the engine. */
  value: number;
  unit?: DeltaUnit;
  /** Defaults to `neutral`: movement is reported, not judged. */
  sense?: DeltaSense;
  /** Trailing context, e.g. "vs baseline". */
  suffix?: string;
  size?: "sm" | "md";
  className?: string;
}

export function deltaVerdict(value: number, unit: DeltaUnit, sense: DeltaSense): DeltaVerdict {
  const direction = deltaDirection(value, unit);
  if (direction === "flat" || sense === "neutral") return "same";
  if (sense === "higher") return direction === "up" ? "better" : "worse";
  return direction === "up" ? "worse" : "better";
}

/**
 * Good and bad are carried by weight, border treatment and a hatched fill —
 * never by hue. The palette has no green or red on purpose.
 */
const VERDICT_STYLE: Record<DeltaVerdict, CSSProperties> = {
  better: {
    border: "1.5px solid var(--ink)",
    fontWeight: 700,
    background: "var(--bone)",
  },
  worse: {
    border: "1.5px dashed var(--ink)",
    fontWeight: 500,
    // Diagonal hatching reads as "flagged" in a printed ledger.
    background:
      "repeating-linear-gradient(135deg, transparent 0 5px, rgba(0,0,0,0.07) 5px 6px)",
  },
  same: {
    border: "1px solid var(--oat)",
    fontWeight: 400,
    background: "transparent",
    color: "var(--char)",
  },
};

const SIZE_STYLE: Record<"sm" | "md", CSSProperties> = {
  sm: { fontSize: 12, padding: "2px 8px", gap: 5 },
  md: { fontSize: 14, padding: "4px 12px", gap: 6 },
};

export function Delta({
  value,
  unit = "none",
  sense = "neutral",
  suffix,
  size = "md",
  className = "",
}: DeltaProps) {
  const direction = deltaDirection(value, unit);
  const verdict = deltaVerdict(value, unit, sense);
  const spoken = formatDeltaSpoken(value, unit);
  const senseWord = verdict === "same" ? "" : `, ${verdict}`;

  return (
    <span
      className={`inline-flex items-center rounded-pill leading-none whitespace-nowrap ${className}`.trim()}
      style={{ ...SIZE_STYLE[size], ...VERDICT_STYLE[verdict] }}
    >
      <span aria-hidden="true" style={{ fontSize: "0.85em" }}>
        {deltaGlyph(direction)}
      </span>
      <span className="num" aria-hidden="true">
        {direction === "flat" ? "no change" : formatDeltaMagnitude(value, unit)}
      </span>
      {suffix ? (
        <span aria-hidden="true" style={{ opacity: 0.7 }}>
          {suffix}
        </span>
      ) : null}
      <span className="sr-only">{`${spoken}${senseWord}${suffix ? ` ${suffix}` : ""}`}</span>
    </span>
  );
}
