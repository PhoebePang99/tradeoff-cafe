"use client";

import { Card } from "@/components/ui";
import { ChartDefs, ChartLegend, Swatch } from "./chartParts";
import { CustomersChart } from "./CustomersChart";
import { ProfitAndLossChart } from "./ProfitAndLossChart";
import { WaitByCellChart } from "./WaitByCellChart";
import { WasteChart } from "./WasteChart";
import { hatchFill } from "./theme";
import type { LegendEntry } from "./chartParts";
import type { ComparisonSeries } from "./useComparison";

export interface ComparisonChartsProps {
  reference: ComparisonSeries;
  candidates: readonly ComparisonSeries[];
  /** Reference first, then proposed, then any further candidate. */
  series: readonly ComparisonSeries[];
  waitLimitMinutes?: number;
  className?: string;
}

const ROLE_NOTE: Record<ComparisonSeries["role"], string | undefined> = {
  reference: "what you do now",
  proposed: "the change on the table",
  candidate: undefined,
};

function legendEntries(series: readonly ComparisonSeries[]): LegendEntry[] {
  return series.map((entry) => ({
    key: entry.scenarioId,
    label: entry.name,
    fill: entry.style.fill,
    dash: entry.style.dash,
    note: ROLE_NOTE[entry.role],
  }));
}

/**
 * The four pictures, sharing one legend and one set of hatch patterns.
 *
 * Every fill, stroke, grid line and tick colour is set explicitly: Recharts
 * falls back to its own blue/green/purple ramp for anything left unstated, and
 * this palette has no hue in it but marigold.
 */
export function ComparisonCharts({
  reference,
  candidates,
  series,
  waitLimitMinutes,
  className = "",
}: ComparisonChartsProps) {
  return (
    <Card
      as="section"
      eyebrow="Side by side"
      title="Four ways of looking at the same week"
      className={className}
    >
      <ChartDefs series={series} />

      <div className="flex flex-col gap-6">
        <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
          <ChartLegend entries={legendEntries(series)} />
          <span className="flex items-center gap-2 text-[12px] leading-tight text-char">
            <Swatch fill={hatchFill(reference.seriesIndex)} />
            hatched = customers lost
          </span>
        </div>

        <ProfitAndLossChart series={series} />
        <CustomersChart series={series} />
        <WaitByCellChart series={series} waitLimitMinutes={waitLimitMinutes} />
        <WasteChart series={series} reference={reference} candidates={candidates} />
      </div>
    </Card>
  );
}
