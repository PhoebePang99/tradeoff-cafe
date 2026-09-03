"use client";

import { useEffect, useState } from "react";

import { ComparisonPanel } from "@/components/compare";
import { AppShell, SectionHeader, TopNav } from "@/components/layout";
import { Button, Card } from "@/components/ui";
import { formatAud } from "@/lib/format";
import { hydrateAppStore, useAppStore } from "@/store/appStore";
import { useCompareIds, useScenarios } from "@/store/selectors";

/**
 * Review route for the comparison area — not part of the product flow.
 *
 * It hydrates the store exactly the way the Stage 4 shell will and then drives
 * the panel through store actions only, so the reviewer can see the empty state,
 * the two-scenario state and the many-candidate state without any local copy of
 * domain state existing anywhere on the page.
 */
export default function ComparePreviewPage() {
  const [saveCount, setSaveCount] = useState(0);

  const setParameters = useAppStore((state) => state.setParameters);
  const loadScenarioIntoDraft = useAppStore((state) => state.loadScenarioIntoDraft);
  const saveScenario = useAppStore((state) => state.saveScenario);
  const toggleCompare = useAppStore((state) => state.toggleCompare);
  const hydrated = useAppStore((state) => state.hydrated);

  const coffeePrice = useAppStore((state) => state.draft.params.prices.coffee);
  const saturdayLunchBaristas = useAppStore(
    (state) => state.draft.params.roster.saturday.lunch.barista,
  );
  const sundayOpen = useAppStore((state) => state.draft.params.hours.sunday.open);

  const scenarios = useScenarios();
  const compareIds = useCompareIds();

  useEffect(() => {
    void hydrateAppStore();
  }, []);

  return (
    <AppShell
      nav={
        <TopNav
          tagline="Preview · comparison area"
          center={
            <span className="tag tag-soft">
              /preview/compare — review route, not the product flow
            </span>
          }
        />
      }
      above={
        <Card as="section" variant="warm" eyebrow="Preview controls" title="Make something to compare">
          <p className="text-[14px] text-char" style={{ margin: "0 0 16px" }}>
            Every button here goes through a store action, exactly as the real levers will. Start
            with the draft identical to the baseline to see the empty state.
          </p>
          <div className="flex flex-wrap items-center gap-3">
            <Button
              variant="secondary"
              size="sm"
              disabled={!hydrated}
              onClick={() =>
                setParameters({ patch: { prices: { coffee: coffeePrice + 0.5 } } })
              }
            >
              Coffee +50c (now {formatAud(coffeePrice, { decimals: 2 })})
            </Button>
            <Button
              variant="secondary"
              size="sm"
              disabled={!hydrated}
              onClick={() =>
                setParameters({
                  patch: {
                    roster: { saturday: { lunch: { barista: saturdayLunchBaristas + 1 } } },
                  },
                })
              }
            >
              Saturday lunch +1 barista (now {saturdayLunchBaristas})
            </Button>
            <Button
              variant="secondary"
              size="sm"
              disabled={!hydrated}
              onClick={() => setParameters({ patch: { hours: { sunday: { open: !sundayOpen } } } })}
            >
              {sundayOpen ? "Close Sunday" : "Open Sunday"}
            </Button>
            <Button
              variant="secondary"
              size="sm"
              disabled={!hydrated}
              onClick={() => loadScenarioIntoDraft("baseline")}
            >
              Reset draft to baseline
            </Button>
            <Button
              variant="primary"
              size="sm"
              disabled={!hydrated}
              onClick={() => {
                const next = saveCount + 1;
                setSaveCount(next);
                saveScenario({ name: `Candidate ${next}` });
              }}
            >
              Save draft as a scenario
            </Button>
          </div>

          {scenarios.length > 0 ? (
            <div className="mt-5">
              <p className="caption" style={{ margin: "0 0 8px" }}>
                Put a saved scenario beside the baseline
              </p>
              <div className="flex flex-wrap gap-2">
                {scenarios.map((scenario) => (
                  <Button
                    key={scenario.id}
                    variant={compareIds.includes(scenario.id) ? "ink" : "secondary"}
                    size="sm"
                    aria-pressed={compareIds.includes(scenario.id)}
                    onClick={() => toggleCompare(scenario.id)}
                  >
                    {scenario.name}
                  </Button>
                ))}
              </div>
            </div>
          ) : null}
        </Card>
      }
      left={
        <SectionHeader
          level={3}
          eyebrow="Left pane"
          title="Levers live here"
          description="In the shell this column holds prices, hours, roster, prep, locks and the owner's non-negotiables. It is empty on this route."
        />
      }
      right={<ComparisonPanel />}
      footer="Preview route for the comparison area. Figures come from the seeded simulation of one representative week and are decision support, not financial advice."
    />
  );
}
