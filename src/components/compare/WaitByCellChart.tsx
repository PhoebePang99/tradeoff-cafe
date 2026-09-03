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

import { formatMinutes } from "@/lib/format";
import { DAYPARTS, DAYPART_LABELS, DAY_TYPES, DAY_TYPE_LABELS } from "@/lib/model/types";
import type { DayType } from "@/lib/model/types";
import { ChartFigure, ChartTooltipCard } from "./chartParts";
import { isDayClosed, waitCeiling, waitInCell } from "./seriesData";
import { CHART_INK, CHART_MARGIN, TICK_STYLE } from "./theme";
import type { ComparisonSeries } from "./useComparison";

// `null` where the café is shut: a missing bar, not a bar of height zero.
type Row = Record<string, string | number | null>;

function buildRows(series: readonly ComparisonSeries[], dayType: DayType): Row[] {
  return DAYPARTS.map((daypart) => {
    const row: Row = { part: DAYPART_LABELS[daypart] };
    for (const entry of series) row[entry.scenarioId] = waitInCell(entry.cells, dayType, daypart);
    return row;
  });
}

/** Named so a missing bar is read as "shut", never as "no queue". */
function closedSeriesNames(series: readonly ComparisonSeries[], dayType: DayType): string[] {
  return series.filter((entry) => isDayClosed(entry.cells, dayType)).map((entry) => entry.name);
}

interface PanelProps {
  dayType: DayType;
  series: readonly ComparisonSeries[];
  ceiling: number;
  waitLimitMinutes?: number;
  showAxis: boolean;
}

function WaitPanel({ dayType, series, ceiling, waitLimitMinutes, showAxis }: PanelProps) {
  const closed = closedSeriesNames(series, dayType);
  return (
    <div className="min-w-0 flex-1">
      <p className="caption" style={{ margin: "0 0 4px" }}>
        {DAY_TYPE_LABELS[dayType]}
      </p>
      <div style={{ width: "100%", height: 180 }}>
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={buildRows(series, dayType)} margin={CHART_MARGIN} barGap={2}>
            <CartesianGrid stroke={CHART_INK.grid} strokeDasharray="2 4" vertical={false} />
            <XAxis
              dataKey="part"
              tick={TICK_STYLE}
              tickLine={false}
              axisLine={{ stroke: CHART_INK.axis }}
              interval={0}
            />
            <YAxis
              domain={[0, ceiling]}
              tick={showAxis ? TICK_STYLE : false}
              tickLine={false}
              axisLine={{ stroke: CHART_INK.axis }}
              tickFormatter={(value: number) => formatMinutes(value, 0)}
              width={showAxis ? 46 : 8}
            />
            {waitLimitMinutes === undefined ? null : (
              <ReferenceLine
                y={waitLimitMinutes}
                stroke={CHART_INK.referenceLine}
                strokeWidth={1.5}
                strokeDasharray="1 3"
                ifOverflow="extendDomain"
              />
            )}
            <Tooltip
              cursor={{ fill: CHART_INK.cursor }}
              wrapperStyle={{ outline: "none" }}
              content={(props) => (
                <ChartTooltipCard
                  active={props.active}
                  label={`${DAY_TYPE_LABELS[dayType]} · ${String(props.label)}`}
                  payload={props.payload}
                  formatValue={(value) => formatMinutes(value)}
                  emptyLabel="closed"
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
      </div>
      {closed.length > 0 ? (
        <p className="text-[12px] leading-snug text-char" style={{ margin: "2px 0 0" }}>
          <span aria-hidden="true">▨ </span>
          {closed.length === series.length
            ? "Closed all day — no wait to measure."
            : `Closed all day in ${closed.join(", ")} — no wait to measure.`}
        </p>
      ) : null}
    </div>
  );
}

export interface WaitByCellChartProps {
  series: readonly ComparisonSeries[];
  /** The owner's non-negotiable average wait, drawn as a dotted rule. */
  waitLimitMinutes?: number;
}

/**
 * Nine cells is too many bars for one axis once there is more than one scenario,
 * so the week is drawn as three small multiples on a shared vertical scale.
 */
export function WaitByCellChart({ series, waitLimitMinutes }: WaitByCellChartProps) {
  const ceiling = waitCeiling(
    series.map((entry) => entry.cells),
    waitLimitMinutes,
  );

  return (
    <ChartFigure
      title="Average wait, cell by cell"
      caption={
        waitLimitMinutes === undefined
          ? "Average minutes from joining the queue to being served, on a representative day. All three panels share one scale."
          : `Average minutes from joining the queue to being served, on a representative day. The dotted rule is the ${formatMinutes(
              waitLimitMinutes,
            )} the owner will not go past.`
      }
      ariaLabel={`Average wait for each of the nine day-and-daypart cells, compared across ${series.length} scenarios.`}
    >
      <div className="flex flex-col gap-4 sm:flex-row sm:gap-3">
        {DAY_TYPES.map((dayType, index) => (
          <WaitPanel
            key={dayType}
            dayType={dayType}
            series={series}
            ceiling={ceiling}
            waitLimitMinutes={waitLimitMinutes}
            showAxis={index === 0}
          />
        ))}
      </div>
    </ChartFigure>
  );
}
