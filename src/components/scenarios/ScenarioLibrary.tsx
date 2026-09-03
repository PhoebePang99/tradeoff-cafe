"use client";

import { useEffect, useMemo, useRef, useState } from "react";

import { EM_DASH, formatMetric } from "@/lib/format";
import { METRIC_LABELS } from "@/lib/model/types";
import type { MetricKey, MetricsSummary, Scenario } from "@/lib/model/types";
import { BASELINE_ID, MAX_COMPARE_SCENARIOS, MAX_SCENARIO_NAME_LENGTH } from "@/lib/operations";
import { useAppStore, useHydrated } from "@/store/appStore";
import { useCompareIds, useScenarios } from "@/store/selectors";
import { SectionHeader } from "@/components/layout";
import { Button, Card, EmptyState, InlineConfirm, Skeleton } from "@/components/ui";
import { formatIsoDate } from "@/components/assumptions/formatAssumption";
import { resetCafeIntroDismissal } from "@/components/assumptions/CafeIntro";
import { ScenarioTransfer } from "./ScenarioTransfer";
import { useEnsureResults, useScenarioResult } from "./scenarioHooks";

/** The three figures an owner sorts candidates by, in the order they ask for them. */
const HEADLINE: readonly MetricKey[] = ["operatingProfit", "avgWaitMinutes", "customersLostPercent"];

/**
 * A ratio metric is stored as 0 when its denominator is 0 — a placeholder, not a
 * measurement — so a week nobody walked into shows an em dash rather than a
 * flawless "0.0% lost".
 */
function metricText(summary: MetricsSummary | undefined, key: MetricKey): string {
  if (!summary) return EM_DASH;
  if (key === "customersLostPercent" && summary.customersArrived === 0) return EM_DASH;
  if (key === "avgWaitMinutes" && summary.customersServed === 0) return EM_DASH;
  return formatMetric(summary[key], METRIC_LABELS[key]);
}

export interface ScenarioLibraryProps {
  className?: string;
}

/**
 * Everything that has been saved, side by side.
 *
 * The baseline always leads: it is the thing every other card is a proposal
 * against, and hiding it would make the library look like a list of equals.
 */
export function ScenarioLibrary({ className = "" }: ScenarioLibraryProps) {
  const hydrated = useHydrated();
  const baseline = useAppStore((state) => state.baseline);
  const scenarios = useScenarios();
  const compareIds = useCompareIds();
  const resetToSample = useAppStore((state) => state.resetToSample);
  const [transferring, setTransferring] = useState(false);

  const ids = useMemo(
    () => [BASELINE_ID, ...scenarios.map((scenario) => scenario.id)],
    [scenarios],
  );
  useEnsureResults(ids);

  return (
    <section className={`flex flex-col gap-6 ${className}`.trim()}>
      <SectionHeader
        rule
        eyebrow="Scenario library"
        title="Saved scenarios"
        description="Your baseline and every candidate you have kept, with the week each one produces. Load one back into the draft to keep working on it, or put two side by side in the comparison."
      />

      {/* Their own wrapping row rather than the header's action slot: two long
          labels side by side would push a phone into sideways scrolling. */}
      <div className="flex flex-wrap items-center gap-3">
        <Button variant="secondary" size="sm" onClick={() => setTransferring(true)}>
          Export / import JSON
        </Button>
        <InlineConfirm
          label="Reset everything to the sample café"
          question="Discard every scenario, lock and setting?"
          confirmLabel="Reset everything"
          cancelLabel="Keep"
          onConfirm={() => {
            resetToSample();
            resetCafeIntroDismissal();
          }}
        />
      </div>

      {!hydrated ? (
        <div aria-busy="true" className="grid gap-6 md:grid-cols-2 xl:grid-cols-3">
          {[0, 1, 2].map((index) => (
            <Card key={index} padding="md">
              <div className="flex flex-col gap-4">
                <Skeleton width="55%" height={22} />
                <Skeleton width="80%" height={12} />
                <div className="flex gap-6">
                  <Skeleton width={90} height={34} />
                  <Skeleton width={70} height={34} />
                </div>
                <Skeleton width="100%" height={30} radius="pill" />
              </div>
            </Card>
          ))}
        </div>
      ) : (
        <div className="grid gap-6 md:grid-cols-2 xl:grid-cols-3">
          <ScenarioCard scenario={baseline} isBaseline />
          {scenarios.map((scenario) => (
            <ScenarioCard key={scenario.id} scenario={scenario} isBaseline={false} />
          ))}
          {scenarios.length === 0 ? (
            <div className="md:col-span-1 xl:col-span-2">
              <EmptyState
                mark="▤"
                title="No candidates yet"
                description="Move a lever, watch the week change, then use Save scenario in the top bar to keep the version worth arguing about."
              />
            </div>
          ) : null}
        </div>
      )}

      {compareIds.length >= MAX_COMPARE_SCENARIOS ? (
        <p role="status" className="text-[13px] text-char" style={{ margin: 0 }}>
          The comparison already holds {MAX_COMPARE_SCENARIOS} scenarios — take one out to add
          another.
        </p>
      ) : null}

      {transferring ? <ScenarioTransfer onClose={() => setTransferring(false)} /> : null}
    </section>
  );
}

interface ScenarioCardProps {
  scenario: Scenario;
  isBaseline: boolean;
}

function ScenarioCard({ scenario, isBaseline }: ScenarioCardProps) {
  const result = useScenarioResult(scenario.id);
  const compareIds = useCompareIds();
  const draftSourceId = useAppStore((state) => state.draft.sourceScenarioId);
  const loadScenarioIntoDraft = useAppStore((state) => state.loadScenarioIntoDraft);
  const toggleCompare = useAppStore((state) => state.toggleCompare);
  const renameScenario = useAppStore((state) => state.renameScenario);
  const deleteScenario = useAppStore((state) => state.deleteScenario);
  const saveScenario = useAppStore((state) => state.saveScenario);

  const [renaming, setRenaming] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const comparing = compareIds.includes(scenario.id);
  const compareFull = !comparing && compareIds.length >= MAX_COMPARE_SCENARIOS;
  const loaded = draftSourceId === scenario.id;
  const summary = result?.summary;

  const commitRename = (name: string) => {
    const outcome = renameScenario(scenario.id, name);
    if (!outcome.ok) {
      setError(outcome.error.message);
      return;
    }
    setError(null);
    setRenaming(false);
  };

  // The scenario's own notes go up with it — passing "" rather than nothing when
  // it has none, so the promoted baseline cannot keep describing the café the
  // old baseline used to be.
  const promoteToBaseline = () => {
    const outcome = saveScenario({
      name: scenario.name,
      notes: scenario.notes ?? "",
      fromScenarioId: scenario.id,
      setAsBaseline: true,
    });
    if (!outcome.ok) setError(outcome.error.message);
  };

  return (
    <Card padding="md" as="article" className="flex flex-col gap-4">
      <header className="flex flex-col gap-2">
        <div className="flex flex-wrap items-center gap-2">
          {isBaseline ? <span className="tag tag-ink">Baseline</span> : null}
          {loaded ? <span className="tag tag-soft">In the draft</span> : null}
          {comparing ? (
            <span className="tag">
              <span aria-hidden="true">▣</span> Comparing
            </span>
          ) : null}
        </div>

        {renaming ? (
          <RenameField
            initialName={scenario.name}
            onCancel={() => {
              setRenaming(false);
              setError(null);
            }}
            onCommit={commitRename}
          />
        ) : (
          <h3 style={{ margin: 0, fontSize: 22, lineHeight: 1.15 }}>{scenario.name}</h3>
        )}

        <p className="caption" style={{ margin: 0 }}>
          {isBaseline ? "How the café trades now · saved " : "Saved "}
          {formatIsoDate(scenario.createdAt)}
          {scenario.updatedAt.slice(0, 10) !== scenario.createdAt.slice(0, 10)
            ? ` · updated ${formatIsoDate(scenario.updatedAt)}`
            : ""}
        </p>
      </header>

      <p className="text-[14px] text-char" style={{ margin: 0 }}>
        {scenario.notes && scenario.notes.length > 0 ? scenario.notes : "No notes on this one."}
      </p>

      {/* A ledger, not a tile grid: three figures in a narrow card read better
          stacked and right-aligned than as three slab callouts side by side. */}
      <dl className="hairline-soft flex flex-col pt-2" aria-busy={summary ? undefined : true}>
        {HEADLINE.map((key) => (
          <div
            key={key}
            className="flex items-baseline justify-between gap-3 py-2"
            style={{ borderBottom: "1px solid var(--oat)" }}
          >
            <dt className="text-[13px] text-char">{METRIC_LABELS[key].label}</dt>
            <dd className="num shrink-0 text-[18px]" style={{ margin: 0 }}>
              {metricText(summary, key)}
            </dd>
          </div>
        ))}
      </dl>

      <p className="caption" style={{ margin: 0 }}>
        {result
          ? `Mean of ${result.runs} seeded weeks from seed ${result.seed}`
          : "Simulating this week…"}
      </p>

      {error ? (
        <p
          role="alert"
          className="rounded-input px-3 py-2 text-[13px] font-medium"
          style={{ border: "1.5px dashed var(--ink)" }}
        >
          {error}
        </p>
      ) : null}

      <div className="hairline-soft mt-auto flex flex-wrap items-center gap-2 pt-4">
        <Button variant="secondary" size="sm" onClick={() => loadScenarioIntoDraft(scenario.id)}>
          Load into draft
        </Button>
        <Button
          variant={comparing ? "ink" : "secondary"}
          size="sm"
          aria-pressed={comparing}
          disabled={compareFull}
          title={
            compareFull
              ? `The comparison holds ${MAX_COMPARE_SCENARIOS} scenarios; remove one first.`
              : undefined
          }
          onClick={() => toggleCompare(scenario.id)}
        >
          {comparing ? "In comparison" : "Compare"}
        </Button>
        {!renaming ? (
          <Button variant="ghost" size="sm" onClick={() => setRenaming(true)}>
            Rename
          </Button>
        ) : null}
        {!isBaseline ? (
          <>
            <InlineConfirm
              label="Set as baseline"
              question="Make this how the café trades? Today's baseline is kept as a candidate."
              confirmLabel="Set baseline"
              cancelLabel="Keep current"
              variant="ghost"
              onConfirm={promoteToBaseline}
            />
            <InlineConfirm
              label="Delete"
              question="Delete this scenario?"
              confirmLabel="Delete"
              cancelLabel="Keep"
              variant="ghost"
              onConfirm={() => deleteScenario(scenario.id)}
            />
          </>
        ) : null}
      </div>
    </Card>
  );
}

interface RenameFieldProps {
  initialName: string;
  onCommit: (name: string) => void;
  onCancel: () => void;
}

/** Inline rename: the input owns the uncommitted text, the store owns the name. */
function RenameField({ initialName, onCommit, onCancel }: RenameFieldProps) {
  const [value, setValue] = useState(initialName);
  const inputRef = useRef<HTMLInputElement>(null);

  // The rename button was just pressed, so focus belongs in the field. Moving
  // focus is a DOM call, not a state write — nothing here mirrors the store.
  useEffect(() => {
    inputRef.current?.select();
  }, []);

  return (
    <div className="flex items-center gap-2">
      <input
        ref={inputRef}
        className="input"
        value={value}
        maxLength={MAX_SCENARIO_NAME_LENGTH}
        aria-label="Scenario name"
        onChange={(event) => setValue(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter") {
            event.preventDefault();
            onCommit(value);
          } else if (event.key === "Escape") {
            event.preventDefault();
            onCancel();
          }
        }}
        style={{ padding: "8px 12px", fontSize: 16 }}
      />
      <Button variant="ink" size="sm" onClick={() => onCommit(value)}>
        Save
      </Button>
      <Button variant="ghost" size="sm" onClick={onCancel}>
        Cancel
      </Button>
    </div>
  );
}
