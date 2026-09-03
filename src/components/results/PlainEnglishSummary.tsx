"use client";

/**
 * The week in sentences.
 *
 * Every sentence is produced by `explain.describeSummary` and
 * `explain.tradeoffSentences` — the same prose an agent gets back from
 * `compare_scenarios`, so the screen and the tool response can never tell the
 * owner two different stories.
 */

import { useMemo, useState } from "react";

import { Card, EmptyState, SkeletonText } from "@/components/ui";
import { describeSummary } from "@/lib/engine";
import { useAppStore, useHydrated } from "@/store/appStore";
import { useComparisonPair, useViolations } from "@/store/selectors";

import { isSameAsBaseline, useMetricDeltas, useTradeoffs } from "./metrics";

/** How many sentences read as a paragraph rather than a report. */
const LEAD_SENTENCES = 5;

export interface PlainEnglishSummaryProps {
  className?: string;
}

export function PlainEnglishSummary({ className = "" }: PlainEnglishSummaryProps) {
  const hydrated = useHydrated();
  const running = useAppStore((state) => state.status === "running");
  const { baseline, proposed, proposedScenarioId } = useComparisonPair();
  const violations = useViolations();
  const deltas = useMetricDeltas(baseline, proposed);
  const sameAsBaseline = isSameAsBaseline(baseline, proposed, proposedScenarioId);
  const tradeoffs = useTradeoffs(sameAsBaseline ? null : deltas, violations);

  // Local UI state only: whether the tail of the description is unfolded.
  const [expanded, setExpanded] = useState(false);

  const sentences = useMemo(
    () => (proposed ? describeSummary(proposed.summary) : []),
    [proposed],
  );

  if (!hydrated) {
    return (
      <Card className={className} variant="warm" eyebrow="In plain English" title="What this week looks like" aria-busy="true">
        <SkeletonText lines={4} />
      </Card>
    );
  }

  if (!proposed) {
    return (
      <Card className={className} variant="warm" eyebrow="In plain English" title="What this week looks like">
        <EmptyState
          compact
          mark="○"
          title="Nothing to describe yet"
          description="Once a week has been simulated, the numbers are written out here in sentences you could read to your accountant."
        />
      </Card>
    );
  }

  const lead = sentences.slice(0, LEAD_SENTENCES);
  const rest = sentences.slice(LEAD_SENTENCES);

  return (
    <Card
      className={className}
      variant="warm"
      eyebrow="In plain English"
      title="What this week looks like"
      aria-busy={running || undefined}
    >
      <div className="flex flex-col gap-4">
        <p className="max-w-[68ch] text-[15px] leading-[1.6]" style={{ margin: 0 }}>
          {lead.join(" ")}
        </p>

        {rest.length > 0 ? (
          <div className="flex flex-col gap-3">
            {expanded ? (
              <p className="max-w-[68ch] text-[15px] leading-[1.6]" style={{ margin: 0 }}>
                {rest.join(" ")}
              </p>
            ) : null}
            <button
              type="button"
              onClick={() => setExpanded((open) => !open)}
              aria-expanded={expanded}
              className="self-start text-[13px] underline underline-offset-4 hover:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-3 focus-visible:outline-ink"
            >
              {expanded ? "Show less" : `Read the rest (${rest.length} more)`}
            </button>
          </div>
        ) : null}

        {sameAsBaseline ? (
          <p
            className="text-[14px] leading-[1.6] text-char"
            style={{ margin: 0, borderTop: "1px solid var(--oat)", paddingTop: 16 }}
          >
            This is your current week, so there is nothing to trade off yet. Change a price, an
            opening time, a shift or a prep level and the comparison appears here.
          </p>
        ) : tradeoffs.length > 0 ? (
          <div
            className="flex flex-col gap-2"
            style={{ borderTop: "1px solid var(--ink)", paddingTop: 16 }}
          >
            <p className="caption" style={{ margin: 0 }}>
              What it costs you
            </p>
            {tradeoffs.map((sentence, index) => (
              <p
                key={`${index}-${sentence}`}
                className="max-w-[68ch] text-[15px] leading-[1.6]"
                style={{ margin: 0, fontWeight: index === 0 ? 500 : 400 }}
              >
                {sentence}
              </p>
            ))}
          </div>
        ) : (
          <p
            className="text-[14px] leading-[1.6] text-char"
            style={{ margin: 0, borderTop: "1px solid var(--oat)", paddingTop: 16 }}
          >
            Your current week is still being simulated, so there is no comparison to draw yet.
          </p>
        )}
      </div>
    </Card>
  );
}
