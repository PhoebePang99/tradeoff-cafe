"use client";

import { useEffect, useRef, useState } from "react";

import { formatTime } from "@/lib/format";
import type { ActivityEntry } from "@/lib/operations";
import { useHydrated } from "@/store/appStore";
import { useActivity } from "@/store/selectors";
import { Button, Card, EmptyState, SkeletonText } from "@/components/ui";

export interface ActivityLogProps {
  /** Rows shown before "Show all"; the store keeps the last 50. */
  previewCount?: number;
  /** Starts collapsed when false. */
  defaultOpen?: boolean;
  className?: string;
}

/**
 * `setParameters` → `set_parameters`: the log names each change the way the tool
 * registry will, so the day WebMCP is wired up the owner recognises the line an
 * agent just wrote as the same line their own click writes today.
 */
function toolName(operation: ActivityEntry["operation"]): string {
  return operation.replace(/([a-z0-9])([A-Z])/g, "$1_$2").toLowerCase();
}

/** Wall clock in the reader's own timezone, via the shared time formatter. */
function clock(iso: string): string {
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return "";
  return formatTime(at.getHours() + at.getMinutes() / 60);
}

/**
 * The visible ledger of everything that changed state, person or agent.
 *
 * It exists so an agent's work is never invisible: a WebMCP tool call and a
 * click land in the same list, tagged by source, in the order they happened.
 */
export function ActivityLog({
  previewCount = 6,
  defaultOpen = true,
  className = "",
}: ActivityLogProps) {
  const hydrated = useHydrated();
  const activity = useActivity();
  const [open, setOpen] = useState(defaultOpen);
  const [showAll, setShowAll] = useState(false);

  // An agent's work has to be visible without anyone going looking for it: when
  // a tool entry lands the ledger opens itself, even if the owner had collapsed
  // it. Their own clicks do not force it back open — those they can see happen.
  const newestToolEntryId = activity.find((entry) => entry.source === "tool")?.id ?? null;
  const lastAnnounced = useRef<string | null>(newestToolEntryId);
  useEffect(() => {
    if (newestToolEntryId === null || newestToolEntryId === lastAnnounced.current) return;
    lastAnnounced.current = newestToolEntryId;
    setOpen(true);
  }, [newestToolEntryId]);

  const visible = showAll ? activity : activity.slice(0, previewCount);

  return (
    <Card
      as="section"
      padding="md"
      eyebrow="Ledger"
      title="Activity"
      className={className}
      actions={
        <Button
          variant="ghost"
          size="sm"
          aria-expanded={open}
          onClick={() => setOpen((value) => !value)}
        >
          {open ? "Hide" : `Show (${activity.length})`}
        </Button>
      }
    >
      {open ? (
        !hydrated ? (
          <div aria-busy="true">
            <SkeletonText lines={4} />
          </div>
        ) : activity.length === 0 ? (
          <EmptyState
            compact
            mark="—"
            title="Nothing has happened yet"
            description="Every change you or an agent makes is recorded here, newest first, with the tool that made it."
          />
        ) : (
          <>
            <ol className="flex flex-col">
              {visible.map((entry, index) => (
                <li
                  key={entry.id}
                  className="flex flex-wrap items-baseline gap-x-3 gap-y-1 py-2.5"
                  // `.hairline-soft` is unlayered CSS and cannot be turned off by a
                  // `first:` utility, so the rule between rows is drawn from here.
                  style={{ borderTop: index === 0 ? "none" : "1px solid var(--oat)" }}
                >
                  <span className="num shrink-0 text-[12px] text-char">{clock(entry.at)}</span>
                  <span
                    className={entry.source === "tool" ? "tag tag-ink" : "tag tag-soft"}
                    style={{ fontSize: 11, padding: "2px 8px" }}
                  >
                    {entry.source === "tool" ? "Tool" : "UI"}
                  </span>
                  <span className="num shrink-0 text-[12px]">{toolName(entry.operation)}</span>
                  <div className="min-w-0 flex-1">
                    <p className="text-[13px]" style={{ margin: 0 }}>
                      {entry.summary}
                    </p>
                    {entry.details && entry.details.length > 0 ? (
                      <ul className="mt-1 flex flex-wrap gap-x-3 gap-y-1" style={{ margin: "4px 0 0", padding: 0, listStyle: "none" }}>
                        {entry.details.map((detail) => (
                          <li key={detail} className="num text-[12px] text-char">
                            {detail}
                          </li>
                        ))}
                      </ul>
                    ) : null}
                  </div>
                </li>
              ))}
            </ol>

            {activity.length > previewCount ? (
              <div className="mt-4">
                <Button variant="ghost" size="sm" onClick={() => setShowAll((value) => !value)}>
                  {showAll ? "Show fewer" : `Show all ${activity.length}`}
                </Button>
              </div>
            ) : null}
          </>
        )
      ) : null}
    </Card>
  );
}
