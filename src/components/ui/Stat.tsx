import type { ReactNode } from "react";

import { Delta, type DeltaSense } from "./Delta";
import type { DeltaUnit } from "@/lib/format";

export interface StatProps {
  label: string;
  /**
   * Already formatted by `src/lib/format.ts`. The kit never receives raw domain
   * numbers, so it cannot round or relabel them differently from the model.
   */
  value: string;
  /** Small trailing unit shown next to the figure, e.g. "per week". */
  unit?: string;
  /** Change against the baseline; rendered as a <Delta> line under the figure. */
  delta?: { value: number; unit?: DeltaUnit; sense?: DeltaSense; suffix?: string };
  footnote?: ReactNode;
  /** Denser type for 2x2 / 3x3 metric grids. */
  compact?: boolean;
  /** The single headline metric on a surface may carry the marigold underline. */
  emphasis?: "default" | "accent";
  className?: string;
}

export function Stat({
  label,
  value,
  unit,
  delta,
  footnote,
  compact = false,
  emphasis = "default",
  className = "",
}: StatProps) {
  return (
    <div className={`flex flex-col gap-1 ${className}`.trim()}>
      <p className="caption" style={{ margin: 0 }}>
        {label}
      </p>

      <p
        className="display"
        style={{
          margin: 0,
          fontWeight: 800,
          // Slab display face owns the headline figure (design-inspo "Stat Callout").
          fontSize: compact ? "clamp(26px, 2.6vw, 30px)" : "clamp(34px, 3.6vw, 44px)",
          lineHeight: 1.02,
          fontVariantNumeric: "tabular-nums",
          // Marigold appears as a rule under the number, never as the number's colour.
          boxShadow: emphasis === "accent" ? "inset 0 -0.14em 0 0 var(--marigold)" : undefined,
          display: "inline-block",
          alignSelf: "flex-start",
        }}
      >
        {value}
        {unit ? (
          <span
            style={{ fontSize: "0.42em", fontWeight: 500, marginLeft: 6, letterSpacing: "0.02em" }}
          >
            {unit}
          </span>
        ) : null}
      </p>

      {delta ? (
        <div className="mt-1">
          <Delta
            value={delta.value}
            unit={delta.unit}
            sense={delta.sense}
            suffix={delta.suffix}
            size={compact ? "sm" : "md"}
          />
        </div>
      ) : null}

      {footnote ? (
        <p className="text-[13px] text-char" style={{ margin: "4px 0 0" }}>
          {footnote}
        </p>
      ) : null}
    </div>
  );
}
