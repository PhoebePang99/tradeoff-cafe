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

import { formatAud, formatMetric } from "@/lib/format";
import { METRIC_LABELS, PRODUCT_GROUPS, PRODUCT_GROUP_LABELS } from "@/lib/model/types";
import { Delta } from "@/components/ui";
import { ChartFigure, ChartTooltipCard } from "./chartParts";
import { CHART_INK, CHART_MARGIN, TICK_STYLE } from "./theme";
import { metricDeltaValue } from "./metricCell";
import type { ComparisonSeries } from "./useComparison";

type Row = Record<string, string | number>;

function buildRows(series: readonly ComparisonSeries[]): Row[] {
  return PRODUCT_GROUPS.map((group) => {
    const row: Row = { group: PRODUCT_GROUP_LABELS[group] };
    for (const entry of series) row[entry.scenarioId] = entry.wasteCostByGroup[group];
    return row;
  });
}

export interface WasteChartProps {
  series: readonly ComparisonSeries[];
  reference: ComparisonSeries;
  candidates: readonly ComparisonSeries[];
}

/**
 * Bars are what the waste cost, per product group, exactly as the engine
 * reported it (`SimulationResult.wasteCostByGroup`); the ledger underneath
 * carries the weekly total and its movement. Nothing here re-derives a cost
 * from unit prices — that is the engine's job.
 */
export function WasteChart({ series, reference, candidates }: WasteChartProps) {
  const rows = buildRows(series);

  return (
    <ChartFigure
      title="What went in the bin"
      caption="Prepared and unsold over the week, priced at what it cost to make. The weekly total is underneath."
      ariaLabel={`Cost of waste by product group, compared across ${series.length} scenarios.`}
      height={220}
      footer={
        <dl
          className="hairline-soft flex flex-wrap gap-x-8 gap-y-2 pt-3"
          style={{ margin: 0 }}
        >
          <div className="flex items-baseline gap-2">
            <dt className="caption" style={{ margin: 0 }}>
              {reference.name}
            </dt>
            <dd className="num text-[14px]" style={{ margin: 0 }}>
              {formatMetric(reference.summary.wasteCost, METRIC_LABELS.wasteCost)}
            </dd>
          </div>
          {candidates.map((candidate) => (
            <div key={candidate.scenarioId} className="flex items-baseline gap-2">
              <dt className="caption" style={{ margin: 0 }}>
                {candidate.name}
              </dt>
              <dd className="flex items-baseline gap-2" style={{ margin: 0 }}>
                <span className="num text-[14px]">
                  {formatMetric(candidate.summary.wasteCost, METRIC_LABELS.wasteCost)}
                </span>
                <Delta
                  value={metricDeltaValue(candidate, "wasteCost")}
                  unit="aud"
                  sense={METRIC_LABELS.wasteCost.betterWhen}
                  size="sm"
                />
              </dd>
            </div>
          ))}
        </dl>
      }
    >
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={rows} margin={CHART_MARGIN} barGap={2} barCategoryGap="26%">
          <CartesianGrid stroke={CHART_INK.grid} strokeDasharray="2 4" vertical={false} />
          <XAxis
            dataKey="group"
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
            width={56}
          />
          <Tooltip
            cursor={{ fill: CHART_INK.cursor }}
            wrapperStyle={{ outline: "none" }}
            content={(props) => (
              <ChartTooltipCard
                active={props.active}
                label={props.label}
                payload={props.payload}
                formatValue={(value) => formatAud(value, { decimals: 2 })}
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
