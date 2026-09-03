"use client";

import type { ReactNode } from "react";
import type { TooltipContentProps } from "recharts";

import { EM_DASH } from "@/lib/format";
import { PALETTE, hatchPatternId } from "./theme";
import type { ComparisonSeries } from "./useComparison";

/* ------------------------------------------------------------------ *
 * Pattern definitions
 * ------------------------------------------------------------------ */

/**
 * Hatch fills for the "lost customers" segments, one per series.
 *
 * They live in a zero-sized SVG rather than inside a chart: an SVG paint server
 * is addressed by id across the whole document, so one definition serves every
 * chart, the legend and the tooltip swatches — and Recharts has no `<defs>`
 * child of its own to hang them on.
 */
export function ChartDefs({ series }: { series: readonly ComparisonSeries[] }) {
  return (
    <svg
      aria-hidden="true"
      focusable="false"
      width="0"
      height="0"
      style={{ position: "absolute", width: 0, height: 0, overflow: "hidden" }}
    >
      <defs>
        {series.map((entry) => (
          <pattern
            key={entry.scenarioId}
            id={hatchPatternId(entry.seriesIndex)}
            width="6"
            height="6"
            patternUnits="userSpaceOnUse"
            patternTransform="rotate(45)"
          >
            <rect width="6" height="6" fill={entry.style.fill} />
            <line x1="0" y1="0" x2="0" y2="6" stroke={PALETTE.ink} strokeWidth="2.4" />
          </pattern>
        ))}
      </defs>
    </svg>
  );
}

/* ------------------------------------------------------------------ *
 * Swatches and legend
 * ------------------------------------------------------------------ */

export interface SwatchProps {
  fill: string;
  stroke?: string;
  dash?: string;
  size?: number;
}

/**
 * Drawn as SVG, not as a styled `<span>`, so a `url(#pattern)` fill renders in
 * the legend exactly as it does in the bar it stands for.
 */
export function Swatch({ fill, stroke = PALETTE.ink, dash, size = 12 }: SwatchProps) {
  return (
    <svg width={size} height={size} aria-hidden="true" focusable="false" style={{ flexShrink: 0 }}>
      <rect
        x="0.5"
        y="0.5"
        width={size - 1}
        height={size - 1}
        rx="2"
        fill={fill}
        stroke={stroke}
        strokeWidth="1"
        strokeDasharray={dash}
      />
    </svg>
  );
}

export interface LegendEntry {
  key: string;
  label: string;
  fill: string;
  dash?: string;
  /** Second line, e.g. "the change being considered". */
  note?: string;
}

export function ChartLegend({ entries }: { entries: readonly LegendEntry[] }) {
  return (
    <ul
      className="flex flex-wrap items-center gap-x-5 gap-y-2"
      style={{ listStyle: "none", margin: 0, padding: 0 }}
    >
      {entries.map((entry) => (
        <li key={entry.key} className="flex items-center gap-2 text-[12px] leading-tight">
          <Swatch fill={entry.fill} dash={entry.dash} />
          <span>
            {entry.label}
            {entry.note ? <span className="text-char"> · {entry.note}</span> : null}
          </span>
        </li>
      ))}
    </ul>
  );
}

/* ------------------------------------------------------------------ *
 * Tooltip
 * ------------------------------------------------------------------ */

export interface ChartTooltipCardProps {
  active?: boolean;
  label?: ReactNode;
  payload?: TooltipContentProps<number | string, string>["payload"];
  formatValue: (value: number) => string;
  /**
   * Shown where a series has no number for this row. The default em dash means
   * "not measured"; the wait chart passes "closed", because a shut day is a
   * known fact rather than a missing reading.
   */
  emptyLabel?: string;
}

/** A white card with a hairline ink border — the same object as a `.card`. */
export function ChartTooltipCard({
  active,
  label,
  payload,
  formatValue,
  emptyLabel = EM_DASH,
}: ChartTooltipCardProps) {
  if (!active || !payload || payload.length === 0) return null;

  return (
    <div
      style={{
        background: "var(--bone)",
        border: "1px solid var(--ink)",
        borderRadius: 12,
        padding: "10px 12px",
        boxShadow: "var(--shadow-float)",
        minWidth: 180,
      }}
    >
      <p className="caption" style={{ margin: "0 0 6px" }}>
        {label}
      </p>
      <ul style={{ listStyle: "none", margin: 0, padding: 0, display: "grid", gap: 4 }}>
        {payload.map((entry, index) => (
          <li
            key={`${String(entry.dataKey)}-${index}`}
            className="flex items-center justify-between gap-4 text-[12px]"
          >
            <span className="flex min-w-0 items-center gap-2">
              <Swatch fill={typeof entry.fill === "string" ? entry.fill : PALETTE.bone} size={10} />
              <span className="truncate">{entry.name}</span>
            </span>
            <span className="num" style={{ fontWeight: 500 }}>
              {typeof entry.value === "number" ? formatValue(entry.value) : emptyLabel}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/* ------------------------------------------------------------------ *
 * Figure frame
 * ------------------------------------------------------------------ */

export interface ChartFigureProps {
  title: string;
  caption: string;
  /** Read out in place of the chart; the table below carries every figure. */
  ariaLabel: string;
  /** Fixed plot height. Omit when the children size themselves. */
  height?: number;
  children: ReactNode;
  footer?: ReactNode;
}

export function ChartFigure({
  title,
  caption,
  ariaLabel,
  height,
  children,
  footer,
}: ChartFigureProps) {
  return (
    <figure style={{ margin: 0 }} className="flex flex-col gap-2">
      <figcaption>
        <p className="display" style={{ margin: 0, fontSize: 17, fontWeight: 800 }}>
          {title}
        </p>
        <p className="text-[12px] text-char" style={{ margin: "2px 0 0" }}>
          {caption}
        </p>
      </figcaption>
      <div
        style={{ width: "100%", ...(height === undefined ? null : { height }) }}
        role="img"
        aria-label={ariaLabel}
      >
        {children}
      </div>
      {footer}
    </figure>
  );
}
