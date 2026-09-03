"use client";

import {
  Bar,
  BarChart,
  CartesianGrid,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

import { formatAud } from "@/lib/format";
import type { MetricKey } from "@/lib/model/types";
import { ChartFigure, ChartTooltipCard } from "./chartParts";
import { CHART_INK, CHART_MARGIN, PROFIT_AND_LOSS_METRICS, TICK_STYLE } from "./theme";
import type { ComparisonSeries } from "./useComparison";

/** The axis has no room for "Revenue (ex GST)", and the table spells them out. */
const SHORT_LABEL: Partial<Record<MetricKey, string>> = {
  revenueExGst: "Revenue",
  costOfSales: "Cost of sales",
  labourCost: "Labour",
  overheads: "Overheads",
  operatingProfit: "Op. profit",
};

type Row = Record<string, string | number>;

function buildRows(series: readonly ComparisonSeries[]): Row[] {
  return PROFIT_AND_LOSS_METRICS.map((metric) => {
    const row: Row = { line: SHORT_LABEL[metric] ?? metric };
    for (const entry of series) row[entry.scenarioId] = entry.summary[metric];
    return row;
  });
}

export function ProfitAndLossChart({ series }: { series: readonly ComparisonSeries[] }) {
  const rows = buildRows(series);

  return (
    <ChartFigure
      title="The trading week, line by line"
      caption="Ex GST, one representative week. Operating profit is what is left after cost of sales, labour and overheads."
      ariaLabel={`Weekly profit and loss compared across ${series.length} scenarios. Every figure is listed in the comparison table below.`}
      height={260}
    >
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={rows} margin={CHART_MARGIN} barGap={2} barCategoryGap="22%">
          <CartesianGrid stroke={CHART_INK.grid} strokeDasharray="2 4" vertical={false} />
          <XAxis
            dataKey="line"
            tick={TICK_STYLE}
            tickLine={false}
            axisLine={{ stroke: CHART_INK.axis }}
            interval={0}
          />
          <YAxis
            tick={TICK_STYLE}
            tickLine={false}
            axisLine={{ stroke: CHART_INK.axis }}
            tickFormatter={(value: number) => formatAud(value)}
            width={64}
          />
          <ReferenceLine y={0} stroke={CHART_INK.axis} strokeWidth={1} />
          <Tooltip
            cursor={{ fill: CHART_INK.cursor }}
            wrapperStyle={{ outline: "none" }}
            content={(props) => (
              <ChartTooltipCard
                active={props.active}
                label={props.label}
                payload={props.payload}
                formatValue={(value) => formatAud(value)}
              />
            )}
          />
          {series.map((entry) => (
            <Bar
              key={entry.scenarioId}
              dataKey={entry.scenarioId}
              name={entry.name}
              fill={entry.style.fill}
              stroke={entry.style.stroke}
              strokeWidth={1}
              strokeDasharray={entry.style.dash}
              radius={[3, 3, 0, 0]}
              isAnimationActive={false}
            />
          ))}
        </BarChart>
      </ResponsiveContainer>
    </ChartFigure>
  );
}
