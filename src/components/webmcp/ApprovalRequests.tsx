"use client";

/**
 * The owner's veto, drawn where they cannot miss it.
 *
 * An agent may save a hundred candidates, but the week the café is *measured
 * against* is the owner's own. `save_scenario` with `setAsBaseline` therefore
 * saves the candidate and queues the promotion here; nothing about the baseline
 * moves until somebody presses Approve.
 *
 * The card names the levers the promotion would move, not just the scenario, so
 * the owner is answering about a week rather than a label. Those figures come
 * off the request itself — `PendingApproval.params`, frozen when the agent
 * asked — and it is that same frozen week `approveRequest` promotes, so an agent
 * cannot rewrite its candidate after the question is on screen and have the
 * owner's yes apply to something else.
 *
 * Dashed border and hatching rather than a colour, because this palette says
 * "attend to me" with form: there is no red in this product.
 */

import { Button, Card, InlineConfirm } from "@/components/ui";
import { describeChange, diffParameters } from "@/components/scenarios/paramDiff";
import { formatIsoDate } from "@/lib/format";
import { MAX_PENDING_APPROVALS } from "@/lib/operations";
import { useAppStore } from "@/store/appStore";
import { usePendingApprovals } from "@/store/selectors";

/** Enough to recognise the week; the rest is a count, and the library has it all. */
const SHOWN_CHANGES = 4;

export function ApprovalRequests({ className = "" }: { className?: string }) {
  const queued = usePendingApprovals();
  // The store already retires anything older than the newest few; drawing the
  // same ceiling here means no future caller can stack a wall of dashed cards
  // above the owner's headline numbers.
  const approvals = queued.slice(-MAX_PENDING_APPROVALS);
  const baselineParams = useAppStore((state) => state.baseline.params);
  const approveRequest = useAppStore((state) => state.approveRequest);
  const declineRequest = useAppStore((state) => state.declineRequest);

  if (approvals.length === 0) return null;

  return (
    <Card
      as="section"
      padding="md"
      variant="warm"
      eyebrow="Waiting for you"
      title={approvals.length === 1 ? "An agent is asking" : `${approvals.length} agent requests`}
      className={className}
      data-testid="approval-requests"
      style={{
        border: "1.5px dashed var(--ink)",
        background:
          "repeating-linear-gradient(135deg, transparent 0 7px, rgba(0,0,0,0.04) 7px 8px)",
      }}
    >
      <ul className="flex flex-col gap-4" style={{ margin: 0, padding: 0, listStyle: "none" }}>
        {approvals.map((approval) => {
          const changes = diffParameters(baselineParams, approval.params);
          return (
            <li key={approval.id} className="flex flex-col gap-3">
              <div>
                <p className="text-[15px] leading-snug" style={{ margin: 0 }}>
                  An agent asks to make <strong>“{approval.scenarioName}”</strong> your baseline —
                  the week every other number on this page is measured against.
                </p>

                {changes.length === 0 ? (
                  <p className="caption mt-1" style={{ margin: "6px 0 0" }}>
                    It trades exactly the way your baseline does today, so approving would change
                    no lever.
                  </p>
                ) : (
                  <div className="mt-2" data-testid="approval-changes">
                    <p className="caption" style={{ margin: "0 0 4px" }}>
                      {`What it would change, against your baseline (${changes.length} lever${changes.length === 1 ? "" : "s"}):`}
                    </p>
                    <ul
                      className="flex flex-col gap-0.5"
                      style={{ margin: 0, padding: 0, listStyle: "none" }}
                    >
                      {changes.slice(0, SHOWN_CHANGES).map((change) => (
                        <li key={change.path} className="num text-[13px] leading-snug">
                          {describeChange(change)}
                        </li>
                      ))}
                      {changes.length > SHOWN_CHANGES ? (
                        <li className="caption">
                          {`and ${changes.length - SHOWN_CHANGES} more`}
                        </li>
                      ) : null}
                    </ul>
                  </div>
                )}

                <p className="caption mt-1" style={{ margin: "6px 0 0" }}>
                  {`Requested ${formatIsoDate(approval.requestedAt)}. These are the figures your answer applies to: if the agent edits that candidate afterwards, approving still promotes the week shown here. Nothing changes until you approve.`}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <InlineConfirm
                  label="Approve"
                  question="Make this your baseline?"
                  confirmLabel="Yes, make it my baseline"
                  cancelLabel="Not yet"
                  variant="ink"
                  size="sm"
                  onConfirm={() => approveRequest(approval.id)}
                />
                <Button variant="ghost" size="sm" onClick={() => declineRequest(approval.id)}>
                  Decline
                </Button>
              </div>
            </li>
          );
        })}
      </ul>
    </Card>
  );
}
