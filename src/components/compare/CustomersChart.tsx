"use client";

import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

import { formatCount } from "@/lib/format";
import { DAY_TYPES, DAY_TYPE_LABELS } from "@/lib/model/types";
import { ChartFigure, ChartTooltipCard } from "./chartParts";
import { customersPerDay } from "./seriesData";
import { CHART_INK, CHART_MARGIN, TICK_STYLE, hatchFill } from "./theme";
import type { ComparisonSeries } from "./useComparison";

const SERVED_SUFFIX = "__served";
const LOST_SUFFIX = "__lost";

type Row = Record<string, string | number>;

function buildRows(series: readonly ComparisonSeries[]): Row[] {
  return DAY_TYPES.map((dayType) => {
    const row: Row = { day: DAY_TYPE_LABELS[dayType] };
    for (const entry of series) {
      const { served, lost } = customersPerDay(entry.cells, dayType);
      row[`${entry.scenarioId}${SERVED_SUFFIX}`] = served;
      row[`${entry.scenarioId}${LOST_SUFFIX}`] = lost;
    }
    return row;
  });
}

/**
 * Served and lost stack into the arrivals each day type actually produced.
 * Lost is drawn in the scenario's own fill struck through with ink hatching, so
 * "the part you did not get" reads as a flaw in the same block rather than as a
 * different, redder thing.
 */
export function CustomersChart({ series }: { series: readonly ComparisonSeries[] }) {
  const rows = buildRows(series);

  return (
    <ChartFigure
      title="Who got served, and who walked"
      caption="One representative day of each type. The hatched part of each column is the customers who arrived and left without buying."
      ariaLabel={`Customers served and lost per day type, compared across ${series.length} scenarios. Weekly totals are listed in the comparison table below.`}
      height={240}
    >
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={rows} margin={CHART_MARGIN} barGap={3} barCategoryGap="26%">
          <CartesianGrid stroke={CHART_INK.grid} strokeDasharray="2 4" vertical={false} />
          <XAxis
            dataKey="day"
            tick={TICK_STYLE}
            tickLine={false}
            axisLine={{ stroke: CHART_INK.axis }}
            interval={0}
          />
          <YAxis
            tick={TICK_STYLE}
            tickLine={false}
            axisLine={{ stroke: CHART_INK.axis }}
            tickFormatter={(value: number) => formatCount(value)}
            width={44}
          />
          <Tooltip
            cursor={{ fill: CHART_INK.cursor }}
            wrapperStyle={{ outline: "none" }}
            content={(props) => (
              <ChartTooltipCard
                active={props.active}
                label={props.label}
                payload={props.payload}
                formatValue={(value) => `${formatCount(value)} a day`}
              />
            )}
          />
          {series.flatMap((entry) => [
            <Bar
              key={`${entry.scenarioId}-served`}
              dataKey={`${entry.scenarioId}${SERVED_SUFFIX}`}
              stackId={entry.scenarioId}
              name={`${entry.name} · served`}
              fill={entry.style.fill}
              stroke={entry.style.stroke}
              strokeWidth={1}
              strokeDasharray={entry.style.dash}
              isAnimationActive={false}
            />,
            <Bar
              key={`${entry.scenarioId}-lost`}
              dataKey={`${entry.scenarioId}${LOST_SUFFIX}`}
              stackId={entry.scenarioId}
              name={`${entry.name} · lost`}
              fill={hatchFill(entry.seriesIndex)}
              stroke={entry.style.stroke}
              strokeWidth={1}
              radius={[3, 3, 0, 0]}
              isAnimationActive={false}
            />,
          ])}
        </BarChart>
      </ResponsiveContainer>
    </ChartFigure>
  );
}
