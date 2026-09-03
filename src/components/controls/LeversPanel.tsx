"use client";

import { useMemo } from "react";

import { SectionHeader } from "@/components/layout";
import { Card, InlineConfirm, Skeleton, SkeletonText } from "@/components/ui";
import { useAppStore, useHydrated } from "@/store/appStore";

import { HoursEditor } from "./HoursEditor";
import { LeverNote } from "./LeverNote";
import { NonNegotiablesEditor } from "./NonNegotiablesEditor";
import { PrepEditor } from "./PrepEditor";
import { PricesEditor } from "./PricesEditor";
import { RosterEditor } from "./RosterEditor";
import { changedLeverPaths, lockedGroupLabels, lockedSummary, patchForPaths } from "./leverPatches";
import { useParameterPatch } from "./useParameterPatch";

function LoadingPanel() {
  return (
    <div className="flex flex-col gap-6" aria-busy="true" aria-label="Loading the levers">
      <SectionHeader
        eyebrow="Levers"
        title="What you can change"
        description="Reading your saved café…"
      />
      {[0, 1, 2].map((index) => (
        <Card key={index}>
          <div className="flex flex-col gap-4">
            <Skeleton width={120} height={10} radius="pill" />
            <Skeleton width="70%" height={22} />
            <SkeletonText lines={2} />
            <Skeleton height={44} />
            <Skeleton height={44} />
          </div>
        </Card>
      ))}
    </div>
  );
}

export interface LeversPanelProps {
  className?: string;
}

/**
 * The left pane: everything the owner is allowed to move, in the order they
 * think about it — what they charge, when they open, who is on, how much they
 * make ahead — with their own limits folded away at the bottom.
 *
 * Every edit goes through `setParameters`, so a change made here and a change
 * made by an agent are the same event, land in the same activity log and are
 * refused for the same reasons.
 */
export function LeversPanel({ className }: LeversPanelProps) {
  const hydrated = useHydrated();
  const draftParams = useAppStore((state) => state.draft.params);
  const baselineParams = useAppStore((state) => state.baseline.params);
  const locks = useAppStore((state) => state.locks);
  const status = useAppStore((state) => state.status);
  const { rejections, apply } = useParameterPatch();

  const changed = useMemo(
    () => changedLeverPaths(draftParams, baselineParams),
    [draftParams, baselineParams],
  );
  // Named, not counted: the footer says what carries a padlock in the pane, so
  // an owner can find every one of them.
  const lockedLabels = useMemo(() => lockedGroupLabels(locks), [locks]);

  const blocked = changed.filter((info) => rejections[info.path] !== undefined);

  const resetAll = () => {
    const paths = changed.map((info) => info.path);
    apply(patchForPaths(paths, baselineParams), paths);
  };

  if (!hydrated) return <LoadingPanel />;

  const changedLabel =
    changed.length === 0
      ? "Every lever matches the baseline"
      : `${changed.length} lever${changed.length === 1 ? "" : "s"} changed`;

  return (
    <div className={`flex flex-col gap-6 ${className ?? ""}`.trim()}>
      <SectionHeader
        eyebrow="Levers"
        title="What you can change"
        description="Move anything here and the week is re-simulated against your current operation. Nothing is saved until you save a scenario."
      />

      <PricesEditor />
      <HoursEditor />
      <RosterEditor />
      <PrepEditor />
      <NonNegotiablesEditor />

      <div className="sticky bottom-0 z-10 pt-2 pb-2" style={{ background: "var(--canvas)" }}>
        <div className="card" style={{ padding: "14px 18px" }}>
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
            <div className="min-w-0">
              <p className="text-[14px] font-medium" role="status" style={{ margin: 0 }}>
                <span
                  aria-hidden="true"
                  className="mr-2 inline-block align-middle"
                  style={{
                    width: 8,
                    height: 8,
                    borderRadius: "50%",
                    background: changed.length === 0 ? "var(--oat)" : "var(--marigold)",
                    border: "1px solid var(--ink)",
                  }}
                />
                {changedLabel}
              </p>
              <p
                className="caption"
                style={{ margin: "2px 0 0" }}
                title={lockedLabels.length > 0 ? `Locked: ${lockedLabels.join(", ")}` : undefined}
              >
                {lockedSummary(locks)}
                {status === "running" ? " · re-running the week" : " · results follow every edit"}
              </p>
            </div>

            {/* Keyed on what it guards: when the last change goes (here, from
                the scenario bar, or in a full reset) the confirm is remounted
                disarmed rather than asking about changes that no longer exist. */}
            <InlineConfirm
              key={changed.length === 0 ? "reset-clean" : "reset-armable"}
              label="Reset all levers to baseline"
              question="Discard every change?"
              confirmLabel="Reset"
              cancelLabel="Keep"
              size="sm"
              disabled={changed.length === 0}
              autoCancelMs={6000}
              onConfirm={resetAll}
            />
          </div>

          {blocked.length > 0 ? (
            <LeverNote tone="refused" className="mt-3">
              {`${blocked.length} lever${blocked.length === 1 ? " was" : "s were"} left as ${
                blocked.length === 1 ? "it is" : "they are"
              }: ${rejections[blocked[0].path]?.reason ?? ""}`}
            </LeverNote>
          ) : null}
        </div>
      </div>
    </div>
  );
}
