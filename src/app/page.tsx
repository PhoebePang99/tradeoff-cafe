"use client";

/**
 * Tradeoff Café — the product.
 *
 * This file is composition and nothing else. Every panel below reads the shared
 * store for itself and writes back through the store's actions, so the page owns
 * no state, holds no copy of a café number and passes almost no props: what it
 * decides is *where things sit* and *what the owner meets first*.
 *
 * Three jobs:
 *
 * 1. Hydrate the store once. `hydrateAppStore()` reads localStorage and then
 *    simulates the baseline and the draft, so the sample café is on the screen
 *    with real numbers immediately rather than after a click. It is idempotent,
 *    which matters because React's development double-effect calls it twice.
 * 2. Lay the workspace out: levers on the left, consequences on the right, the
 *    library and the ledger underneath, the disclaimer last.
 * 3. Stay out of the way. Each panel designs its own loading, empty and invalid
 *    states, so there is no page-level spinner to fight with them.
 */

import { useEffect } from "react";

import { CafeIntro, Disclaimer } from "@/components/assumptions";
import { WeekBoard } from "@/components/cafe";
import { ComparisonPanel } from "@/components/compare";
import { LeversPanel } from "@/components/controls";
import { AppShell, TopNav } from "@/components/layout";
import {
  HeadlineMetrics,
  PlainEnglishSummary,
  RunControls,
  StaffUtilisation,
  ViolationsList,
  WorkingLedger,
} from "@/components/results";
import { ActivityLog, ScenarioBarActions, ScenarioIdentity, ScenarioLibrary } from "@/components/scenarios";
import { AgentToolsChip, AgentToolsPanel, ApprovalRequests, WebMcpBridge } from "@/components/webmcp";
import { hydrateAppStore } from "@/store/appStore";

export default function Home() {
  useEffect(() => {
    void hydrateAppStore();
  }, []);

  return (
    <AppShell
      nav={
        <TopNav
          tagline="One trading week, simulated"
          center={
            <>
              <ScenarioIdentity />
              <AgentToolsChip />
            </>
          }
          actions={<ScenarioBarActions />}
        />
      }
      above={<CafeIntro />}
      /**
       * The levers keep their place while the results scroll past them: on a
       * wide screen the column sticks under the nav and takes its own scrollbar
       * when it is taller than the viewport. Below 1024px it is simply the first
       * thing on the page, because an owner edits before they read.
       */
      left={
        <div className="w-full lg:sticky lg:top-[92px] lg:max-h-[calc(100vh-116px)] lg:overflow-y-auto lg:overflow-x-hidden lg:pr-1">
          <LeversPanel />
        </div>
      }
      right={
        <>
          {/* Above the numbers, because a request an agent has made about the
              owner's baseline outranks any figure on the page. */}
          <ApprovalRequests />
          <HeadlineMetrics />
          {/* Directly under the headline, because the first question an owner
              asks a number they did not expect is where it came from. */}
          <WorkingLedger />
          <PlainEnglishSummary />
          <RunControls />
          <WeekBoard />
          {/* Two short cards side by side on a wide screen; stacked when there
              is not room for both to stay readable. */}
          <div className="grid grid-cols-1 items-start gap-6 xl:grid-cols-2">
            <ViolationsList />
            <StaffUtilisation />
          </div>
          <ComparisonPanel />
        </>
      }
      below={
        <div className="flex flex-col gap-20">
          <ScenarioLibrary />
          <ActivityLog />
        </div>
      }
      // `Disclaimer` carries the assumptions-sheet trigger itself, so the footer
      // has one route into the sheet rather than two competing ones.
      footer={<Disclaimer className="max-w-[80ch]" />}
    >
      {/* Registers the six WebMCP tools against this same store, once, after
          hydration; the panel is the way to inspect and run them by hand. */}
      <WebMcpBridge />
      <AgentToolsPanel />
    </AppShell>
  );
}
