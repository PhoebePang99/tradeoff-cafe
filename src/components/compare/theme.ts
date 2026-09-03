/**
 * Chart and table constants for the comparison area.
 *
 * Every fill and stroke used by a chart is named here, because Recharts will
 * happily fall back to its own blue/green/purple defaults for any series that
 * does not set one. The palette is the house palette: char and oat for the
 * reference, marigold for the proposed scenario, ink for structure, and quiet
 * neutrals for any further candidate. No hue carries meaning.
 */

import { METRIC_KEYS } from "@/lib/model/types";
import type { MetricKey } from "@/lib/model/types";

/* ------------------------------------------------------------------ *
 * Palette
 * ------------------------------------------------------------------ */

/**
 * The design tokens as literal hex.
 *
 * Everything a chart paints — a bar fill, an axis stroke, a tick colour —
 * becomes an **SVG presentation attribute**, and `var(--marigold)` is not a
 * valid attribute value: the reference resolves in a stylesheet, not in
 * `fill="…"`. Charts therefore carry the hex, and `compare-data.test.ts` reads
 * `src/app/globals.css` and fails if either copy drifts from the other. Ordinary
 * HTML in this directory keeps using the custom properties.
 */
export const PALETTE = {
  cream: "#fff6d2",
  creamDeep: "#fbefc2",
  marigold: "#ffd801",
  ink: "#000000",
  bone: "#ffffff",
  char: "#666664",
  oat: "#cccbc7",
  fawn: "#dcdce6",
} as const;

/** The globals.css custom property each palette entry mirrors. */
export const PALETTE_TOKENS: Record<keyof typeof PALETTE, string> = {
  cream: "--cream",
  creamDeep: "--cream-deep",
  marigold: "--marigold",
  ink: "--ink",
  bone: "--bone",
  char: "--char",
  oat: "--oat",
  fawn: "--fawn",
};

/* ------------------------------------------------------------------ *
 * Series palette
 * ------------------------------------------------------------------ */

export interface SeriesStyle {
  /** Solid fill for a bar or a legend swatch. */
  fill: string;
  stroke: string;
  /** Dash pattern on the bar edge; the only way two outline fills differ. */
  dash?: string;
}

/** The scenario every candidate is measured against — char, per the contract. */
export const REFERENCE_STYLE: SeriesStyle = { fill: PALETTE.char, stroke: PALETTE.ink };

/**
 * Index 0 is always the proposed scenario, so marigold stays attached to "the
 * change being considered" and never spreads to the rest of the field. The
 * remaining five are ink-outlined or quiet neutrals, distinguished by edge
 * treatment rather than by colour.
 */
export const CANDIDATE_STYLES: readonly SeriesStyle[] = [
  { fill: PALETTE.marigold, stroke: PALETTE.ink },
  { fill: PALETTE.fawn, stroke: PALETTE.ink },
  { fill: PALETTE.bone, stroke: PALETTE.ink, dash: "5 3" },
  { fill: PALETTE.oat, stroke: PALETTE.ink },
  { fill: PALETTE.creamDeep, stroke: PALETTE.ink },
  { fill: PALETTE.bone, stroke: PALETTE.ink, dash: "1 2" },
];

/** Grid, axis and reference-line ink. Nothing in a chart may be left to Recharts. */
export const CHART_INK = {
  axis: PALETTE.ink,
  grid: PALETTE.oat,
  tickFill: PALETTE.ink,
  referenceLine: PALETTE.ink,
  /** Hover wash behind the active category. */
  cursor: "rgba(0, 0, 0, 0.05)",
} as const;

/**
 * DM Mono on every tick, so a chart label and a table cell agree. The face comes
 * from the `.num` class rather than a `font-family` attribute — the font is a
 * `next/font` custom property, which only resolves through CSS.
 */
export const TICK_STYLE = {
  className: "num",
  fill: CHART_INK.tickFill,
  fontSize: 10,
} as const;

export const CHART_MARGIN = { top: 8, right: 8, bottom: 4, left: 4 } as const;

/* ------------------------------------------------------------------ *
 * SVG pattern ids
 * ------------------------------------------------------------------ */

/**
 * Hatching is how "lost" is drawn: the same fill as the scenario it belongs to,
 * struck through with ink. One pattern per series, defined once per page in
 * `<ChartDefs>` and referenced by `url(#id)` from any SVG in the document.
 */
export function hatchPatternId(seriesIndex: number): string {
  return `tc-compare-hatch-${seriesIndex}`;
}

export function hatchFill(seriesIndex: number): string {
  return `url(#${hatchPatternId(seriesIndex)})`;
}

/* ------------------------------------------------------------------ *
 * Table layout
 * ------------------------------------------------------------------ */

export interface MetricGroup {
  title: string;
  metrics: MetricKey[];
}

/**
 * Every `MetricsSummary` key appears in the table exactly once. The grouping is
 * the owner's reading order — money, then people, then the counter, then what
 * went in the bin, then the roster — not the model's declaration order.
 */
const DECLARED_GROUPS: readonly MetricGroup[] = [
  {
    title: "Weekly profit and loss",
    metrics: [
      "revenueIncGst",
      "revenueExGst",
      "gst",
      "costOfSales",
      "grossProfit",
      "labourCost",
      "labourPercentOfRevenue",
      "overheads",
      "operatingProfit",
      "operatingMarginPercent",
      "revenuePerLabourHour",
    ],
  },
  {
    title: "Customers and items",
    metrics: [
      "customersArrived",
      "customersServed",
      "customersLost",
      "customersLostPercent",
      "itemsSold",
      "itemsUnmet",
    ],
  },
  { title: "Service", metrics: ["avgWaitMinutes", "p90WaitMinutes", "maxQueue"] },
  { title: "Waste", metrics: ["wasteCost", "wastePercentOfCostOfSales"] },
  {
    title: "Staff",
    metrics: [
      "staffHours",
      "staffHoursBarista",
      "staffHoursFrontOfHouse",
      "staffHoursKitchen",
      "utilisationOverall",
      "utilisationBarista",
      "utilisationFrontOfHouse",
      "utilisationKitchen",
    ],
  },
];

/**
 * A metric added to the model after this file was written still reaches the
 * table — it lands in "Other" rather than silently disappearing.
 */
function buildGroups(): MetricGroup[] {
  const claimed = new Set(DECLARED_GROUPS.flatMap((group) => group.metrics));
  const leftover = METRIC_KEYS.filter((metric) => !claimed.has(metric));
  return leftover.length === 0
    ? [...DECLARED_GROUPS]
    : [...DECLARED_GROUPS, { title: "Other", metrics: [...leftover] }];
}

export const METRIC_GROUPS: readonly MetricGroup[] = buildGroups();

/**
 * Ratio metrics are stored as 0 when their denominator is 0 — a placeholder for
 * "undefined", not a measurement (see the note on `MetricsSummary`). A week that
 * took nothing has no operating margin, so the cell must read as an em dash
 * rather than as 0.0%.
 */
export const RATIO_DENOMINATOR: Partial<Record<MetricKey, MetricKey>> = {
  operatingMarginPercent: "revenueExGst",
  labourPercentOfRevenue: "revenueExGst",
  customersLostPercent: "customersArrived",
  wastePercentOfCostOfSales: "costOfSales",
  revenuePerLabourHour: "staffHours",
  utilisationOverall: "staffHours",
  utilisationBarista: "staffHoursBarista",
  utilisationFrontOfHouse: "staffHoursFrontOfHouse",
  utilisationKitchen: "staffHoursKitchen",
};

/** The five P&L lines the grouped bar chart draws, in ledger order. */
export const PROFIT_AND_LOSS_METRICS: readonly MetricKey[] = [
  "revenueExGst",
  "costOfSales",
  "labourCost",
  "overheads",
  "operatingProfit",
];
