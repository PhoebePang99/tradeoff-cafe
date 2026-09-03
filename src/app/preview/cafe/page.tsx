"use client";

import { useEffect } from "react";

import { WeekBoard } from "@/components/cafe";
import { SectionHeader } from "@/components/layout";
import { Button } from "@/components/ui";
import { hydrateAppStore, useAppStore } from "@/store/appStore";

/**
 * Review route for the café board — not part of the product flow.
 *
 * It hydrates the store exactly the way the Stage 4 shell will (one call to
 * `hydrateAppStore()`, which rehydrates localStorage and then simulates the
 * draft and the baseline), so what shows here is what the results pane will
 * show.
 */
export default function CafePreviewPage() {
  useEffect(() => {
    void hydrateAppStore();
  }, []);

  const setParameters = useAppStore((state) => state.setParameters);
  const resetToSample = useAppStore((state) => state.resetToSample);

  return (
    <div className="mx-auto w-full max-w-[880px] px-5 py-10 md:px-8">
      <SectionHeader
        eyebrow="Preview · components/cafe"
        title="WeekBoard"
        description="The café visualisation on its own. The buttons below change the draft through the ordinary store actions, so the board can be watched reacting to a lever the way it will in the workspace."
        actions={
          <>
            <Button
              size="sm"
              onClick={() =>
                setParameters({ patch: { roster: { saturday: { lunch: { barista: 3 } } } } })
              }
            >
              +1 Saturday barista
            </Button>
            <Button
              size="sm"
              onClick={() => setParameters({ patch: { prices: { coffee: 6.5 } } })}
            >
              Coffee $6.50
            </Button>
            <Button
              size="sm"
              onClick={() =>
                setParameters({ patch: { hours: { sunday: { open: false } } } })
              }
            >
              Close Sunday
            </Button>
            <Button size="sm" variant="ghost" onClick={() => resetToSample()}>
              Reset
            </Button>
          </>
        }
      />

      <div className="mt-8 flex flex-col gap-6">
        <WeekBoard />
        <WeekBoard scenarioKey="baseline" />
      </div>
    </div>
  );
}
