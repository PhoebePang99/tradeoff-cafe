"use client";

/**
 * How hard each role is working, proposed against the owner's current week.
 *
 * Drawn as plain elements rather than a chart library: three bars do not need a
 * cartesian plane, and the dotted ceiling has to sit exactly on the owner's own
 * number. Marigold is the proposed series, oat the baseline ghost — the same
 * pairing the comparison charts use.
 */

import { Card, Delta, EmptyState, Skeleton } from "@/components/ui";
import { formatFractionAsPercent, formatHours } from "@/lib/format";
import {
  STAFF_HOURS_METRIC_BY_ROLE,
  STAFF_ROLES,
  STAFF_ROLE_LABELS,
  UTILISATION_GUIDANCE as UTILISATION_GUIDANCE_BAND,
  UTILISATION_METRIC_BY_ROLE,
} from "@/lib/model";
import type { MetricDelta, MetricsSummary, StaffRole } from "@/lib/model";
import { useAppStore, useHydrated } from "@/store/appStore";
import { useComparisonPair } from "@/store/selectors";

import { displayDelta, isMeasured, isSameAsBaseline, useMetricDeltas } from "./metrics";

/**
 * Guidance copy, not a modelled figure. `METRIC_LABELS` marks utilisation as
 * `betterWhen: "neutral"` on purpose — busy is neither good nor bad on its own —
 * so the healthy band has to be said in words somewhere, and this is that place.
 */
export const UTILISATION_GUIDANCE =
  `Around ${Math.round(UTILISATION_GUIDANCE_BAND.healthyMin * 100)}–${Math.round(
    UTILISATION_GUIDANCE_BAND.healthyMax * 100,
  )}% busy is comfortable. Much below that and you are paying for people to stand still; much above it and there is no slack left for a rush, a break or somebody calling in sick.`;

const HATCH = "repeating-linear-gradient(135deg, transparent 0 5px, rgba(0,0,0,0.09) 5px 6px)";

export interface StaffUtilisationProps {
  className?: string;
}

function clampFraction(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(1, Math.max(0, value));
}

export function StaffUtilisation({ className = "" }: StaffUtilisationProps) {
  const hydrated = useHydrated();
  const ceiling = useAppStore((state) => state.ownerConstraints.maxStaffUtilisation);
  const { baseline, proposed, proposedScenarioId } = useComparisonPair();
  const deltas = useMetricDeltas(baseline, proposed);
  const sameAsBaseline = isSameAsBaseline(baseline, proposed, proposedScenarioId);

  if (!hydrated) {
    return (
      <Card className={className} eyebrow="Roster pressure" title="How busy each role is" aria-busy="true">
        <div className="flex flex-col gap-5">
          {STAFF_ROLES.map((role) => (
            <Skeleton key={role} height={46} radius="input" />
          ))}
        </div>
      </Card>
    );
  }

  if (!proposed) {
    return (
      <Card className={className} eyebrow="Roster pressure" title="How busy each role is">
        <EmptyState
          compact
          mark="○"
          title="No roster simulated yet"
          description="Once the week runs, each role's share of busy time appears here against your current week."
        />
      </Card>
    );
  }

  const showCeiling = ceiling !== undefined && Number.isFinite(ceiling);

  return (
    <Card
      className={className}
      eyebrow="Roster pressure"
      title="How busy each role is"
      actions={
        sameAsBaseline ? <span className="tag tag-soft">This is your current week</span> : null
      }
    >
      <div className="flex flex-col gap-6">
        <div className="flex flex-col gap-5">
          {STAFF_ROLES.map((role) => (
            <RoleBar
              key={role}
              role={role}
              summary={proposed.summary}
              baselineSummary={sameAsBaseline ? undefined : baseline?.summary}
              delta={
                sameAsBaseline || !deltas
                  ? undefined
                  : deltas.byMetric[UTILISATION_METRIC_BY_ROLE[role]]
              }
              ceiling={showCeiling ? ceiling : undefined}
            />
          ))}
        </div>

        <div
          className="flex flex-wrap items-center gap-x-5 gap-y-2 text-[12px] text-char"
          style={{ borderTop: "1px solid var(--oat)", paddingTop: 14 }}
        >
          <LegendKey label="Proposed" swatch="proposed" />
          {sameAsBaseline ? null : <LegendKey label="Your current week" swatch="baseline" />}
          {showCeiling ? (
            <LegendKey
              label={`Your ceiling, ${formatFractionAsPercent(ceiling)}`}
              swatch="ceiling"
            />
          ) : null}
        </div>

        <p className="max-w-[64ch] text-[13px] leading-relaxed text-char" style={{ margin: 0 }}>
          {UTILISATION_GUIDANCE}
        </p>
      </div>
    </Card>
  );
}

function RoleBar({
  role,
  summary,
  baselineSummary,
  delta,
  ceiling,
}: {
  role: StaffRole;
  summary: MetricsSummary;
  baselineSummary?: MetricsSummary;
  delta?: MetricDelta;
  ceiling?: number;
}) {
  const metric = UTILISATION_METRIC_BY_ROLE[role];
  const hoursMetric = STAFF_HOURS_METRIC_BY_ROLE[role];
  const rostered = isMeasured(summary, metric);
  const value = clampFraction(summary[metric]);
  const baselineValue =
    baselineSummary && isMeasured(baselineSummary, metric)
      ? clampFraction(baselineSummary[metric])
      : null;
  const label = STAFF_ROLE_LABELS[role];

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <span className="text-[15px] font-medium">{label}</span>
        <span className="flex items-center gap-3">
          <span className="num text-[18px]">
            {rostered ? formatFractionAsPercent(summary[metric]) : "—"}
          </span>
          {delta ? <Delta size="sm" {...displayDelta(delta)} /> : null}
        </span>
      </div>

      <div
        className="relative"
        style={{ height: baselineValue === null ? 16 : 26 }}
        role="img"
        aria-label={
          rostered
            ? `${label} is busy ${formatFractionAsPercent(summary[metric])} of ${formatHours(
                summary[hoursMetric],
              )} rostered${
                baselineValue === null
                  ? ""
                  : `, against ${formatFractionAsPercent(baselineValue)} in your current week`
              }${ceiling === undefined ? "" : `, ceiling ${formatFractionAsPercent(ceiling)}`}.`
            : `${label} has nobody rostered this week.`
        }
      >
        {/* Track */}
        <span
          aria-hidden="true"
          className="absolute inset-0 rounded-pill"
          style={{ border: "1px solid var(--oat)", background: "var(--cream-deep)" }}
        />

        {/* Proposed */}
        <span
          aria-hidden="true"
          className="absolute left-0 rounded-pill"
          style={{
            top: 0,
            height: baselineValue === null ? 16 : 15,
            width: `${value * 100}%`,
            minWidth: rostered && value > 0 ? 4 : 0,
            background: rostered ? "var(--marigold)" : "transparent",
            border: rostered && value > 0 ? "1px solid var(--ink)" : "none",
          }}
        />

        {/* Baseline ghost */}
        {baselineValue === null ? null : (
          <span
            aria-hidden="true"
            className="absolute left-0 rounded-pill"
            style={{
              bottom: 0,
              height: 9,
              width: `${baselineValue * 100}%`,
              minWidth: baselineValue > 0 ? 4 : 0,
              background: HATCH,
              border: "1px solid var(--char)",
            }}
          />
        )}

        {/* The owner's ceiling, dotted so it reads as a rule rather than data. */}
        {ceiling === undefined ? null : (
          <span
            aria-hidden="true"
            className="absolute"
            style={{
              left: `${clampFraction(ceiling) * 100}%`,
              top: -3,
              bottom: -3,
              borderLeft: "2px dotted var(--ink)",
            }}
          />
        )}
      </div>

      <p className="num text-[12px] text-char" style={{ margin: 0 }}>
        {rostered
          ? `${formatHours(summary[hoursMetric])} rostered${
              baselineValue === null ? "" : ` · now ${formatFractionAsPercent(baselineValue)}`
            }`
          : "nobody rostered"}
      </p>
    </div>
  );
}

function LegendKey({ label, swatch }: { label: string; swatch: "proposed" | "baseline" | "ceiling" }) {
  const style =
    swatch === "proposed"
      ? { background: "var(--marigold)", border: "1px solid var(--ink)", height: 10, width: 22 }
      : swatch === "baseline"
        ? { background: HATCH, border: "1px solid var(--char)", height: 8, width: 22 }
        : { borderLeft: "2px dotted var(--ink)", height: 14, width: 2 };

  return (
    <span className="flex items-center gap-2">
      <span aria-hidden="true" className="inline-block rounded-pill" style={style} />
      {label}
    </span>
  );
}
