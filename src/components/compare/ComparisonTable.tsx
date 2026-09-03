"use client";

import type { CSSProperties } from "react";

import { EM_DASH } from "@/lib/format";
import { METRIC_LABELS } from "@/lib/model/types";
import type { MetricKey } from "@/lib/model/types";
import { Card, Delta } from "@/components/ui";
import { Swatch } from "./chartParts";
import { METRIC_GROUPS } from "./theme";
import { deltaUnitFor, hasComparableDelta, metricDeltaValue, metricText } from "./metricCell";
import type { ComparisonSeries } from "./useComparison";

export interface ComparisonTableProps {
  reference: ComparisonSeries;
  candidates: readonly ComparisonSeries[];
  className?: string;
}

const CELL: CSSProperties = {
  padding: "7px 12px",
  fontSize: 13,
  lineHeight: 1.25,
  textAlign: "right",
  whiteSpace: "nowrap",
  borderBottom: "1px solid var(--oat)",
  verticalAlign: "baseline",
};

const HEAD_CELL: CSSProperties = {
  ...CELL,
  position: "sticky",
  top: 0,
  zIndex: 2,
  background: "var(--bone)",
  borderBottom: "1px solid var(--ink)",
  fontWeight: 700,
};

/** The label column stays put while the candidate columns scroll sideways. */
const ROW_HEAD: CSSProperties = {
  ...CELL,
  textAlign: "left",
  whiteSpace: "normal",
  position: "sticky",
  left: 0,
  zIndex: 1,
  background: "var(--bone)",
  fontWeight: 400,
  minWidth: 210,
};

function MetricRow({
  metric,
  reference,
  candidates,
}: {
  metric: MetricKey;
  reference: ComparisonSeries;
  candidates: readonly ComparisonSeries[];
}) {
  const label = METRIC_LABELS[metric];

  return (
    <tr>
      <th scope="row" style={ROW_HEAD}>
        <span>{label.label}</span>
        <span className="num block text-[11px] text-char">{label.unit}</span>
      </th>

      <td className="num" style={CELL}>
        {metricText(reference.summary, metric)}
      </td>

      {candidates.map((candidate) => (
        <td key={candidate.scenarioId} style={CELL}>
          <span className="num block">{metricText(candidate.summary, metric)}</span>
          <span className="mt-1 block">
            {hasComparableDelta(reference.summary, candidate, metric) ? (
              <Delta
                value={metricDeltaValue(candidate, metric)}
                unit={deltaUnitFor(metric)}
                sense={label.betterWhen}
                size="sm"
              />
            ) : (
              <span className="num text-[12px] text-char" aria-label="no comparison available">
                {EM_DASH}
              </span>
            )}
          </span>
        </td>
      ))}
    </tr>
  );
}

/**
 * Every metric the model reports, for every scenario in the comparison.
 *
 * The charts carry the shape of the change; this is where an owner checks the
 * one line they actually care about. Values and deltas both come from
 * `compareScenarios`, so nothing here can disagree with the trade-off sentences.
 */
export function ComparisonTable({ reference, candidates, className = "" }: ComparisonTableProps) {
  const columnCount = 2 + candidates.length;

  return (
    <Card
      as="section"
      eyebrow="Every figure"
      title="The full comparison"
      padding="sm"
      className={className}
    >
      <p className="text-[13px] text-char" style={{ margin: "0 0 12px" }}>
        Weekly figures for one representative trading week. ▲ and ▼ show the direction of the
        change; a dashed, hatched chip means the change is the wrong way for that line.
      </p>

      <div
        style={{
          maxHeight: 520,
          overflow: "auto",
          border: "1px solid var(--oat)",
          borderRadius: "var(--radius-input)",
          background: "var(--bone)",
        }}
        tabIndex={0}
        role="region"
        aria-label="Comparison table, scrollable"
      >
        <table style={{ borderCollapse: "separate", borderSpacing: 0, width: "100%" }}>
          <caption className="sr-only">
            Every weekly metric for {reference.name} and {candidates.length} compared scenario
            {candidates.length === 1 ? "" : "s"}.
          </caption>
          <thead>
            <tr>
              {/* Pinned in both directions: the corner of the ledger. */}
              <th
                scope="col"
                style={{
                  ...HEAD_CELL,
                  textAlign: "left",
                  whiteSpace: "normal",
                  minWidth: 210,
                  left: 0,
                  zIndex: 3,
                }}
              >
                Metric
              </th>
              {/* The swatch ties each column to its bars in the charts above. */}
              <th scope="col" style={HEAD_CELL}>
                <span className="flex items-center justify-end gap-2">
                  <Swatch fill={reference.style.fill} dash={reference.style.dash} size={10} />
                  {reference.name}
                </span>
                <span className="caption block" style={{ margin: 0 }}>
                  baseline
                </span>
              </th>
              {candidates.map((candidate) => (
                <th key={candidate.scenarioId} scope="col" style={HEAD_CELL}>
                  <span className="flex items-center justify-end gap-2">
                    <Swatch fill={candidate.style.fill} dash={candidate.style.dash} size={10} />
                    {candidate.name}
                  </span>
                  <span className="caption block" style={{ margin: 0 }}>
                    {candidate.role === "proposed" ? "proposed" : "candidate"}
                  </span>
                </th>
              ))}
            </tr>
          </thead>

          {METRIC_GROUPS.map((group) => (
            <tbody key={group.title}>
              <tr>
                <th
                  scope="colgroup"
                  colSpan={columnCount}
                  className="caption"
                  style={{
                    ...CELL,
                    textAlign: "left",
                    position: "sticky",
                    left: 0,
                    background: "var(--cream-deep)",
                    borderBottom: "1px solid var(--oat)",
                  }}
                >
                  {group.title}
                </th>
              </tr>
              {group.metrics.map((metric) => (
                <MetricRow
                  key={metric}
                  metric={metric}
                  reference={reference}
                  candidates={candidates}
                />
              ))}
            </tbody>
          ))}
        </table>
      </div>
    </Card>
  );
}
