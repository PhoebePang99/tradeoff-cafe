"use client";

import type { CSSProperties } from "react";

import { violationSource } from "@/lib/engine/explain";
import type { ConstraintViolation } from "@/lib/model/types";
import { Card } from "@/components/ui";
import { Swatch } from "./chartParts";
import type { ComparisonSeries } from "./useComparison";

export interface TradeoffsListProps {
  reference: ComparisonSeries;
  candidates: readonly ComparisonSeries[];
  /** The sentence `compareScenarios` returns; rendered verbatim. */
  recommendation?: string;
  className?: string;
}

/* ------------------------------------------------------------------ *
 * Violations
 * ------------------------------------------------------------------ */

interface ViolationGroup {
  key: string;
  heading: string;
  items: ConstraintViolation[];
  /** A blocking breach gets a solid edge; a warning gets a dashed one. */
  blocking: boolean;
}

/**
 * An award minimum engagement is the law's rule about how a shift is written,
 * not the owner's answer to "what would I accept?". They are never spoken of as
 * one thing, or an owner will simply switch the legal one off.
 */
function groupViolations(violations: readonly ConstraintViolation[]): ViolationGroup[] {
  const hard = violations.filter((violation) => violation.severity === "hard");
  const soft = violations.filter((violation) => violation.severity !== "hard");
  const award = soft.filter((violation) => violationSource(violation) === "award");
  const owner = soft.filter((violation) => violationSource(violation) !== "award");

  return [
    { key: "hard", heading: "Cannot run as written", items: hard, blocking: true },
    { key: "owner", heading: "Crosses a limit the owner set", items: owner, blocking: true },
    { key: "award", heading: "Breaks an employment rule", items: award, blocking: false },
  ].filter((group) => group.items.length > 0);
}

const VIOLATION_STYLE = (blocking: boolean): CSSProperties => ({
  border: blocking ? "1.5px solid var(--ink)" : "1.5px dashed var(--ink)",
  borderRadius: "var(--radius-input)",
  padding: "10px 14px",
  background: blocking
    ? "var(--bone)"
    : "repeating-linear-gradient(135deg, transparent 0 6px, rgba(0,0,0,0.05) 6px 7px)",
});

function Violations({ violations }: { violations: readonly ConstraintViolation[] }) {
  const groups = groupViolations(violations);

  if (groups.length === 0) {
    return (
      <p className="text-[13px] text-char" style={{ margin: 0 }}>
        Nothing broken: this scenario clears every limit the owner set and every employment rule
        the model checks.
      </p>
    );
  }

  return (
    <div className="flex flex-col gap-3">
      {groups.map((group) => (
        <div key={group.key} style={VIOLATION_STYLE(group.blocking)}>
          <p className="caption" style={{ margin: 0 }}>
            <span aria-hidden="true">{group.blocking ? "▲ " : "▼ "}</span>
            {group.heading}
            {group.items.length > 1 ? ` · ${group.items.length}` : ""}
          </p>
          <ul className="mt-1.5 flex flex-col gap-1" style={{ margin: 0, padding: 0, listStyle: "none" }}>
            {group.items.map((violation) => (
              <li key={`${violation.code}-${violation.path ?? violation.metric ?? ""}`} className="text-[13px] leading-snug">
                {violation.message}
              </li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  );
}

/* ------------------------------------------------------------------ *
 * The ledger
 * ------------------------------------------------------------------ */

/**
 * The chip and the checks panel have to agree. `satisfiesConstraints` is silent
 * about award warnings — they do not block — so a scenario with a rostering
 * breach used to be chipped "clears the non-negotiables" while the checks panel,
 * three inches away and under the same word, flagged it. The chip now says which
 * class it clears, and carries the employment rules it does not.
 */
function statusChip(candidate: ComparisonSeries): string {
  const hard = candidate.violations.filter((violation) => violation.severity === "hard");
  if (hard.length > 0) return "cannot run as written";

  const award = candidate.violations.filter(
    (violation) => violation.severity !== "hard" && violationSource(violation) === "award",
  );
  if (!candidate.satisfiesConstraints) {
    return award.length > 0
      ? `breaks a limit you set · ${award.length} employment rule${award.length === 1 ? "" : "s"}`
      : "breaks a limit you set";
  }
  return award.length > 0
    ? `clears your limits · ${award.length} employment rule${award.length === 1 ? "" : "s"}`
    : "clears your limits and the rules";
}

function CandidateLedger({ candidate }: { candidate: ComparisonSeries }) {
  return (
    <section className="flex flex-col gap-3">
      <header className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <Swatch fill={candidate.style.fill} dash={candidate.style.dash} size={14} />
        <h4 className="display" style={{ margin: 0, fontSize: 18, fontWeight: 800 }}>
          {candidate.name}
        </h4>
        <span className={candidate.satisfiesConstraints ? "tag tag-soft" : "tag"}>
          {statusChip(candidate)}
        </span>
      </header>

      <ol className="flex flex-col" style={{ margin: 0, padding: 0, listStyle: "none" }}>
        {candidate.tradeoffs.map((sentence, index) => (
          <li
            key={sentence}
            className="flex gap-3 py-2.5"
            style={{ borderTop: index === 0 ? "1px solid var(--ink)" : "1px solid var(--oat)" }}
          >
            <span className="num shrink-0 text-[13px] text-char" style={{ width: "1.6em" }}>
              {index + 1}.
            </span>
            <span className="text-[14px] leading-snug">{sentence}</span>
          </li>
        ))}
      </ol>

      <Violations violations={candidate.violations} />
    </section>
  );
}

/**
 * What the change buys and what it costs, in the operation's own words.
 *
 * Every sentence here comes from `explain.tradeoffSentences` by way of
 * `compareScenarios`, and the recommendation is printed verbatim — the interface
 * and an agent reading the same tool response say exactly the same thing.
 */
export function TradeoffsList({
  reference,
  candidates,
  recommendation,
  className = "",
}: TradeoffsListProps) {
  return (
    <Card
      as="section"
      variant="warm"
      eyebrow={`Measured against ${reference.name}`}
      title="What you gain, and what it costs"
      className={className}
    >
      <div className="flex flex-col gap-6">
        {recommendation ? (
          <div
            className="card-ink"
            style={{ padding: "18px 20px", borderRadius: "var(--radius-input)" }}
          >
            <p className="caption" style={{ margin: 0, color: "var(--oat)" }}>
              The pick
            </p>
            <p className="text-[15px] leading-snug" style={{ margin: "6px 0 0" }}>
              {recommendation}
            </p>
          </div>
        ) : null}

        {candidates.map((candidate) => (
          <CandidateLedger key={candidate.scenarioId} candidate={candidate} />
        ))}
      </div>
    </Card>
  );
}
