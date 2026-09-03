"use client";

import { useEffect } from "react";

import { AppShell, SectionHeader, TopNav } from "@/components/layout";
import { AssumptionsSheet, CafeIntro, Disclaimer } from "@/components/assumptions";
import { Card } from "@/components/ui";
import { hydrateAppStore } from "@/store/appStore";

/**
 * Review route for the assumptions area: the orientation card, the sheet in both
 * of its trigger styles, and the footer disclaimer. Not part of the product flow.
 */
export default function AssumptionsPreviewPage() {
  useEffect(() => {
    void hydrateAppStore();
  }, []);

  return (
    <AppShell
      nav={<TopNav tagline="Preview · assumptions" actions={<AssumptionsSheet />} />}
      above={<CafeIntro />}
      left={
        <Card eyebrow="Trigger" title="Opening the sheet">
          <div className="flex flex-col gap-4">
            <p className="text-[14px] text-char">
              The sheet is self-contained: it renders its own trigger, owns its open state and can be
              opened from anywhere on the page.
            </p>
            <div>
              <AssumptionsSheet triggerLabel="Assumptions and effective dates" />
            </div>
            <p className="text-[14px]">
              As a link inside a sentence:{" "}
              <AssumptionsSheet triggerStyle="link" triggerLabel="see what the model believes" />.
            </p>
          </div>
        </Card>
      }
      right={
        <>
          <SectionHeader
            level={3}
            eyebrow="Preview"
            title="Disclaimer"
            description="Rendered here on a card so it is legible; in the shell it sits in the footer slot at 12px."
          />
          <Card>
            <div className="text-[13px] leading-relaxed text-char">
              <Disclaimer />
            </div>
          </Card>
        </>
      }
      footer={<Disclaimer />}
    />
  );
}
