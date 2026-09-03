"use client";

import { SectionHeader } from "@/components/layout";
import { Card, EmptyState, Skeleton, SkeletonText } from "@/components/ui";
import { formatCount } from "@/lib/format";
import { useAppStore } from "@/store/appStore";
import { ComparisonCharts } from "./ComparisonCharts";
import { ComparisonTable } from "./ComparisonTable";
import { TradeoffsList } from "./TradeoffsList";
import { useComparison } from "./useComparison";

export interface ComparisonPanelProps {
  className?: string;
}

/** Placeholder that matches the finished panel's footprint, so nothing jumps. */
function ComparisonSkeleton() {
  return (
    <div className="flex flex-col gap-6" aria-busy="true" aria-live="polite">
      <span className="sr-only">Loading the comparison.</span>
      <Card as="section" variant="warm">
        <Skeleton width={180} height={12} radius="pill" />
        <div className="mt-4">
          <SkeletonText lines={3} />
        </div>
      </Card>
      <Card as="section">
        <Skeleton width={220} height={14} radius="pill" />
        <div className="mt-5 flex flex-col gap-5">
          <Skeleton height={200} radius="input" />
          <Skeleton height={160} radius="input" />
        </div>
      </Card>
    </div>
  );
}

/**
 * Baseline against everything being considered.
 *
 * The whole panel is driven by one `compareScenarios` call (see
 * `useComparison`), so the charts, the table and the sentences are three views
 * of a single answer rather than three calculations that might drift apart.
 */
export function ComparisonPanel({ className = "" }: ComparisonPanelProps) {
  const view = useComparison();
  const running = useAppStore((state) => state.status) === "running";

  const runNote =
    view.status === "ready"
      ? `Mean of ${formatCount(view.runs)} simulated week${view.runs === 1 ? "" : "s"} from seed ${view.seed}.`
      : undefined;

  return (
    <div className={`flex flex-col gap-6 ${className}`.trim()}>
      <SectionHeader
        eyebrow="Comparison"
        title="Baseline vs proposed"
        description={
          runNote ??
          "Every scenario is measured against the café as it trades today, over the same representative week and the same seeds."
        }
        actions={
          running ? (
            <span className="tag tag-soft" role="status">
              Re-running
            </span>
          ) : null
        }
      />

      {view.status === "loading" ? <ComparisonSkeleton /> : null}

      {view.status === "empty" ? (
        <EmptyState
          mark="≡"
          title="Nothing to compare yet"
          description="The working draft is still identical to your current operation, so every line would read the same. Move a price, a shift or an opening hour on the left — or put a saved scenario beside the baseline from the scenario library — and this panel fills in."
        />
      ) : null}

      {view.status === "error" ? (
        <EmptyState
          mark="!"
          title="This comparison could not be built"
          description={view.message ?? "The scenarios selected for comparison could not be read."}
        />
      ) : null}

      {view.status === "ready" && view.reference ? (
        <>
          <TradeoffsList
            reference={view.reference}
            candidates={view.candidates}
            recommendation={view.recommendation}
          />
          <ComparisonCharts
            reference={view.reference}
            candidates={view.candidates}
            series={view.series}
            waitLimitMinutes={view.waitLimitMinutes}
          />
          <ComparisonTable reference={view.reference} candidates={view.candidates} />
        </>
      ) : null}
    </div>
  );
}
