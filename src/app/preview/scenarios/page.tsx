"use client";

import { useEffect } from "react";

import { AppShell, SectionHeader, TopNav } from "@/components/layout";
import { AssumptionsSheet, CafeIntro, Disclaimer } from "@/components/assumptions";
import { ActivityLog, ScenarioBarActions, ScenarioIdentity, ScenarioLibrary } from "@/components/scenarios";
import { Card } from "@/components/ui";
import { hydrateAppStore } from "@/store/appStore";

/**
 * Review route for the scenarios area. It hydrates the store exactly as the
 * shell will and drops the area's components into the slots they are built for.
 * Not part of the product flow.
 */
export default function ScenariosPreviewPage() {
  useEffect(() => {
    void hydrateAppStore();
  }, []);

  return (
    <AppShell
      nav={
        <TopNav
          tagline="Preview · scenarios"
          center={<ScenarioIdentity />}
          actions={<ScenarioBarActions />}
        />
      }
      above={<CafeIntro />}
      left={
        <Card eyebrow="Slot" title="Levers live here">
          <p className="text-[14px] text-char">
            Another agent owns this pane. Move a lever there and the scenario bar above shows the
            change count, the dirty dot and an enabled reset.
          </p>
        </Card>
      }
      right={
        <>
          <SectionHeader
            level={3}
            eyebrow="Preview"
            title="Activity ledger"
            description="Everything that changed state, newest first, tagged by whether a person or a tool did it."
          />
          <ActivityLog />
        </>
      }
      below={<ScenarioLibrary />}
      footer={
        <div className="flex flex-col gap-3">
          <Disclaimer />
          <div>
            <AssumptionsSheet />
          </div>
        </div>
      }
    />
  );
}
