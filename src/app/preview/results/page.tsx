"use client";

/**
 * Visual review route for the results pane — http://localhost:3001/preview/results
 *
 * It hydrates the store exactly the way the Stage 4 shell will (one call to
 * `hydrateAppStore()` in an effect) and renders the five results components in
 * the right-hand column of the real two-pane layout, so the widths and the 24px
 * gaps are the ones they will ship with.
 *
 * The left pane is a throwaway harness, not a component anyone should reuse: it
 * pokes the draft through the ordinary `setParameters` action so a reviewer can
 * see the delta, trade-off and violation states without the levers pane, which
 * belongs to another agent. Not part of the product flow.
 */

import { useEffect } from "react";

import { AppShell, SectionHeader, TopNav } from "@/components/layout";
import {
  HeadlineMetrics,
  PlainEnglishSummary,
  RunControls,
  StaffUtilisation,
  ViolationsList,
} from "@/components/results";
import { Button, Card } from "@/components/ui";
import { formatAud } from "@/lib/format";
import { BASELINE_ID } from "@/lib/operations";
import { hydrateAppStore, useAppStore } from "@/store/appStore";

export default function ResultsPreviewPage() {
  useEffect(() => {
    void hydrateAppStore();
  }, []);

  const setParameters = useAppStore((state) => state.setParameters);
  const loadScenarioIntoDraft = useAppStore((state) => state.loadScenarioIntoDraft);
  const coffeePrice = useAppStore((state) => state.draft.params.prices.coffee);
  const saturdayLunchBaristas = useAppStore(
    (state) => state.draft.params.roster.saturday.lunch.barista,
  );

  return (
    <AppShell
      nav={
        <TopNav
          tagline="Preview · results pane"
          center={
            <span className="tag tag-soft">
              Review route — the levers pane and the rest of the shell are other agents’ work
            </span>
          }
        />
      }
      above={
        <SectionHeader
          eyebrow="Stage 3"
          title="Results pane"
          description="Headline metrics with baseline deltas, the week in plain English, the run bar, your non-negotiables and roster pressure. Every figure is read from the shared store and formatted by src/lib/format.ts."
        />
      }
      left={
        <Card variant="warm" eyebrow="Preview harness" title="Move the draft">
          <p className="text-[14px] leading-relaxed text-char" style={{ margin: "0 0 16px" }}>
            The real levers are built by the controls agent. These four shortcuts change the draft
            through the ordinary <span className="num">setParameters</span> action so every state of
            the results pane can be reviewed: unchanged, improved, worsened, and unrunnable.
          </p>

          <div className="flex flex-col gap-3">
            <Button
              variant="secondary"
              size="sm"
              onClick={() =>
                setParameters({ patch: { prices: { coffee: coffeePrice + 0.5 } } })
              }
            >
              {`Coffee +$0.50 (now ${formatAud(coffeePrice, { decimals: 2 })})`}
            </Button>

            <Button
              variant="secondary"
              size="sm"
              onClick={() =>
                setParameters({
                  patch: { roster: { saturday: { lunch: { barista: saturdayLunchBaristas + 1 } } } },
                })
              }
            >
              {`Add a Saturday lunch barista (now ${saturdayLunchBaristas})`}
            </Button>

            <Button
              variant="secondary"
              size="sm"
              onClick={() =>
                setParameters({
                  patch: {
                    roster: {
                      saturday: { morning: { barista: 0, frontOfHouse: 0, kitchen: 0 } },
                    },
                  },
                })
              }
            >
              Empty the Saturday morning roster
            </Button>

            <Button
              variant="secondary"
              size="sm"
              onClick={() => loadScenarioIntoDraft(BASELINE_ID)}
            >
              Back to your current week
            </Button>
          </div>
        </Card>
      }
      right={
        <>
          <RunControls />
          <HeadlineMetrics />
          <PlainEnglishSummary />
          <ViolationsList />
          <StaffUtilisation />
        </>
      }
      footer="Decision support, not financial, tax, legal or employment advice. Every Australian assumption behind these figures is dated and listed in the assumptions sheet."
    />
  );
}
