"use client";

import { useState } from "react";

import { BASELINE_ID } from "@/lib/operations";
import { useAppStore, useHydrated } from "@/store/appStore";
import { Button, InlineConfirm, Skeleton, Tooltip } from "@/components/ui";
import { describeChange } from "./paramDiff";
import { SaveScenarioForm } from "./SaveScenarioForm";
import { ScenarioSwitcher } from "./ScenarioSwitcher";
import { useChangesFromBaseline, useDraftChanges, useDraftSource } from "./scenarioHooks";

/** How many moved levers the tooltip spells out before it says "and n more". */
const TOOLTIP_CHANGES = 6;

export interface ScenarioBarProps {
  className?: string;
}

/**
 * What is being edited, and the two things you can do about it.
 *
 * Sized for the top bar: `ScenarioIdentity` belongs in `TopNav`'s centre slot and
 * `ScenarioBarActions` in its right slot, or drop `ScenarioBar` into either one
 * and it lays both out on a single row.
 */
export function ScenarioBar({ className = "" }: ScenarioBarProps) {
  return (
    <div className={`flex w-full flex-wrap items-center gap-x-4 gap-y-3 ${className}`.trim()}>
      <ScenarioIdentity />
      <div className="ml-auto flex items-center gap-2">
        <ScenarioBarActions />
      </div>
    </div>
  );
}

/** Dirty dot, one sentence of provenance, and the scenario switcher. */
export function ScenarioIdentity({ className = "" }: ScenarioBarProps) {
  const hydrated = useHydrated();
  const dirty = useAppStore((state) => state.draft.dirty);
  const { scenario: source, hasSource } = useDraftSource();
  const changes = useDraftChanges();

  if (!hydrated) {
    return (
      <div className={`flex items-center gap-3 ${className}`.trim()} aria-busy="true">
        <Skeleton width={150} height={14} radius="pill" />
        <Skeleton width={180} height={34} radius="pill" />
      </div>
    );
  }

  const moved = changes.length;
  // The baseline is spoken about by role, saved candidates by name: "from your
  // baseline" is what an owner would say, and the switcher next to it carries
  // the actual names.
  const sourceLabel = source.isBaseline ? "your baseline" : `“${source.name}”`;
  const provenance = hasSource ? `from ${sourceLabel}` : "not based on a saved scenario";

  return (
    <div className={`flex min-w-0 flex-wrap items-center gap-x-3 gap-y-2 ${className}`.trim()}>
      <span className="flex min-w-0 items-center gap-2">
        {/* Unsaved work is a filled dot, a saved-and-matching draft a hollow ring:
            state by form, never by colour. */}
        <span
          aria-hidden="true"
          className="inline-block shrink-0 rounded-pill"
          style={{
            width: 9,
            height: 9,
            border: "1.5px solid var(--ink)",
            background: dirty ? "var(--ink)" : "transparent",
          }}
        />
        <span className="truncate text-[14px]">
          <span className="font-medium">Draft</span>
          <span className="text-char"> · {provenance}</span>
        </span>
        <span className="sr-only">
          {dirty ? "The draft has unsaved changes." : "The draft matches its saved scenario."}
        </span>
      </span>

      {moved > 0 ? (
        <Tooltip
          content={
            <span className="flex flex-col gap-1">
              {changes.slice(0, TOOLTIP_CHANGES).map((change) => (
                <span key={change.path} className="num text-[12px]">
                  {describeChange(change)}
                </span>
              ))}
              {moved > TOOLTIP_CHANGES ? (
                <span className="text-[12px] text-char">and {moved - TOOLTIP_CHANGES} more</span>
              ) : null}
            </span>
          }
          placement="bottom"
        >
          <button
            type="button"
            className="tag focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
            aria-label={`${moved} lever${moved === 1 ? "" : "s"} changed from ${source.name}. Details on focus.`}
          >
            <span className="num">{moved}</span>
            {moved === 1 ? "change" : "changes"}
          </button>
        </Tooltip>
      ) : (
        <span className="tag tag-soft">matches {sourceLabel}</span>
      )}

      <ScenarioSwitcher />
    </div>
  );
}

/** The secondary reset and the one marigold action on the bar. */
export function ScenarioBarActions({ className = "" }: ScenarioBarProps) {
  const hydrated = useHydrated();
  const loadScenarioIntoDraft = useAppStore((state) => state.loadScenarioIntoDraft);
  const changesFromBaseline = useChangesFromBaseline();
  const [saving, setSaving] = useState(false);

  if (!hydrated) {
    return (
      <div className={`flex items-center gap-2 ${className}`.trim()} aria-busy="true">
        <Skeleton width={150} height={40} radius="pill" />
        <Skeleton width={140} height={48} radius="pill" />
      </div>
    );
  }

  // "Discard changes?" must not be left hanging over a draft that no longer has
  // any — a reset from the levers panel, or a reset of the whole café, answers
  // the question on the owner's behalf. The key changes with the condition the
  // confirm guards, so React remounts it disarmed instead of an effect writing
  // state during render.
  const resettable = changesFromBaseline.length > 0;

  return (
    <div className={`flex flex-wrap items-center gap-2 ${className}`.trim()}>
      <InlineConfirm
        key={resettable ? "reset-armable" : "reset-clean"}
        label="Reset to baseline levers"
        question="Discard changes?"
        confirmLabel="Reset"
        cancelLabel="Keep"
        size="md"
        variant="secondary"
        disabled={!resettable}
        onConfirm={() => loadScenarioIntoDraft(BASELINE_ID)}
      />
      <Button variant="primary" size="md" onClick={() => setSaving(true)}>
        Save scenario
      </Button>

      {saving ? <SaveScenarioForm onClose={() => setSaving(false)} /> : null}
    </div>
  );
}
