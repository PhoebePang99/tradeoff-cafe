"use client";

/**
 * What this week breaks.
 *
 * Two very different animals live here and are never mixed: a *hard* violation
 * means the week could not be run as written (the doors close before they open,
 * nobody is rostered while the shop is open), and a *soft* one means the week
 * ran but crossed a line — either one the owner drew, or one the award draws for
 * them. Provenance comes from the engine's `violationSource`, because an
 * employment rule must never be described as the owner's preference.
 *
 * The panel is titled "Your limits and the rules" and counts the two classes
 * separately, because the comparison calls a scenario with an award warning and
 * no owner breach "the pick". Folding both under one word made the two panels
 * contradict each other on the same screen: one flag here, a clean bill of
 * health there.
 *
 * No colour: hard is a solid ink border and a ✕, soft is a dashed border and a
 * hatched ground, clear is a ✓.
 */

import { useMemo } from "react";

import { Card, EmptyState, Skeleton } from "@/components/ui";
import { violationSource } from "@/lib/engine";
import { formatMetric } from "@/lib/format";
import { METRIC_LABELS } from "@/lib/model";
import type { ConstraintViolation } from "@/lib/model";
import { useHydrated } from "@/store/appStore";
import { useComparisonPair, useViolations } from "@/store/selectors";

const HATCH = "repeating-linear-gradient(135deg, transparent 0 7px, rgba(0,0,0,0.05) 7px 8px)";

const SOURCE_LABEL = {
  owner: "Your limit",
  award: "Employment rule",
  structural: "Cannot run",
} as const;

export interface ViolationsListProps {
  className?: string;
}

export function ViolationsList({ className = "" }: ViolationsListProps) {
  const hydrated = useHydrated();
  const { proposed } = useComparisonPair();
  const violations = useViolations();

  // Three buckets, not two: an award minimum is the law's rule about how a shift
  // is written, and an owner told "1 non-negotiable to look at" would reasonably
  // go looking for the limit they set.
  const { hard, ownerSoft, awardSoft } = useMemo(() => {
    const soft = violations.filter((violation) => violation.severity === "soft");
    return {
      hard: violations.filter((violation) => violation.severity === "hard"),
      ownerSoft: soft.filter((violation) => violationSource(violation) !== "award"),
      awardSoft: soft.filter((violation) => violationSource(violation) === "award"),
    };
  }, [violations]);

  if (!hydrated) {
    return (
      <Card className={className} eyebrow="Checks" title="Your limits and the rules" aria-busy="true">
        <div className="flex flex-col gap-3">
          <Skeleton height={56} radius="input" />
          <Skeleton height={56} radius="input" />
        </div>
      </Card>
    );
  }

  if (!proposed) {
    return (
      <Card className={className} eyebrow="Checks" title="Your limits and the rules">
        <EmptyState
          compact
          mark="○"
          title="Nothing checked yet"
          description="Your limits and the employment rules are tested against every week the moment it is simulated."
        />
      </Card>
    );
  }

  const clear = hard.length === 0 && ownerSoft.length === 0 && awardSoft.length === 0;
  const counts = [
    hard.length > 0 ? `${hard.length} cannot run` : null,
    ownerSoft.length > 0 ? `${ownerSoft.length} limit${ownerSoft.length === 1 ? "" : "s"}` : null,
    awardSoft.length > 0
      ? `${awardSoft.length} employment rule${awardSoft.length === 1 ? "" : "s"}`
      : null,
  ].filter((part): part is string => part !== null);

  return (
    <Card
      className={className}
      eyebrow="Checks"
      title="Your limits and the rules"
      actions={
        clear ? null : (
          <span className="tag">
            <span aria-hidden="true">{hard.length > 0 ? "✕" : "!"}</span>
            {counts.join(" · ")}
          </span>
        )
      }
    >
      {clear ? (
        <div
          className="flex items-center gap-4 rounded-card"
          style={{ border: "1px solid var(--ink)", padding: "18px 20px" }}
        >
          <Glyph mark="✓" solid />
          <div>
            <p className="text-[16px] font-medium" style={{ margin: 0 }}>
              Clears every limit and every rule
            </p>
            <p className="text-[13px] text-char" style={{ margin: "4px 0 0" }}>
              This week runs as written, stays inside every limit you set, and breaks no
              employment rule the model checks.
            </p>
          </div>
        </div>
      ) : (
        <div className="flex flex-col gap-6">
          {hard.length > 0 ? (
            <section className="flex flex-col gap-3">
              <p className="caption" style={{ margin: 0 }}>
                This week cannot run as written
              </p>
              <ul className="flex list-none flex-col gap-3" style={{ margin: 0, padding: 0 }}>
                {hard.map((violation, index) => (
                  <ViolationItem key={`${violation.code}-${index}`} violation={violation} severity="hard" />
                ))}
              </ul>
            </section>
          ) : null}

          {ownerSoft.length > 0 ? (
            <SoftSection heading="Runs, but crosses a limit you set" violations={ownerSoft} />
          ) : (
            <p className="text-[13px] text-char" style={{ margin: 0 }}>
              <span aria-hidden="true">✓ </span>
              Nothing crosses a limit you set.
            </p>
          )}

          {awardSoft.length > 0 ? (
            <SoftSection
              heading="Runs, but breaks an employment rule"
              violations={awardSoft}
              note="Not a preference you set: this is the award's own minimum, and the roster has to answer it."
            />
          ) : null}
        </div>
      )}
    </Card>
  );
}

function SoftSection({
  heading,
  violations,
  note,
}: {
  heading: string;
  violations: readonly ConstraintViolation[];
  note?: string;
}) {
  return (
    <section className="flex flex-col gap-3">
      <p className="caption" style={{ margin: 0 }}>
        {heading}
      </p>
      {note ? (
        <p className="text-[13px] text-char" style={{ margin: 0 }}>
          {note}
        </p>
      ) : null}
      <ul className="flex list-none flex-col gap-3" style={{ margin: 0, padding: 0 }}>
        {violations.map((violation, index) => (
          <ViolationItem
            key={`${violation.code}-${index}`}
            violation={violation}
            severity="soft"
          />
        ))}
      </ul>
    </section>
  );
}

function ViolationItem({
  violation,
  severity,
}: {
  violation: ConstraintViolation;
  severity: "hard" | "soft";
}) {
  const source = violationSource(violation);
  const label = SOURCE_LABEL[severity === "hard" ? "structural" : source];
  const metric = violation.metric === undefined ? undefined : METRIC_LABELS[violation.metric];
  const { actual, limit } = violation;
  // Narrowed by construction so the figures never need a cast.
  const pair =
    metric !== undefined && actual !== undefined && limit !== undefined
      ? { metric, actual, limit }
      : null;
  // An award minimum is not something the owner chose, and saying otherwise
  // invites them to switch it off.
  const limitPhrase = source === "award" ? "against the award minimum of" : "against your limit of";

  return (
    <li
      className="flex items-start gap-4 rounded-card"
      style={{
        border: severity === "hard" ? "1.5px solid var(--ink)" : "1.5px dashed var(--ink)",
        padding: "16px 18px",
        background: severity === "hard" ? "var(--bone)" : HATCH,
      }}
    >
      <Glyph mark={severity === "hard" ? "✕" : "!"} solid={severity === "hard"} />

      <div className="min-w-0 flex-1">
        <div className="mb-1 flex flex-wrap items-center gap-2">
          <span className={severity === "hard" ? "tag tag-ink" : "tag tag-soft"}>{label}</span>
          {violation.path ? (
            <span className="num text-[12px] text-char">{violation.path}</span>
          ) : null}
        </div>

        <p
          className="text-[15px] leading-snug"
          style={{ margin: 0, fontWeight: severity === "hard" ? 500 : 400 }}
        >
          {violation.message}
        </p>

        {pair ? (
          <p className="flex flex-wrap items-baseline gap-2 text-[13px]" style={{ margin: "8px 0 0" }}>
            <span className="num" style={{ fontWeight: 500 }}>
              {formatMetric(pair.actual, pair.metric)}
            </span>
            <span className="text-char">{limitPhrase}</span>
            <span className="num">{formatMetric(pair.limit, pair.metric)}</span>
          </p>
        ) : null}
      </div>
    </li>
  );
}

/** Square ink glyph — the ledger's tick box, filled when the rule is absolute. */
function Glyph({ mark, solid }: { mark: string; solid: boolean }) {
  return (
    <span
      aria-hidden="true"
      className="flex shrink-0 items-center justify-center"
      style={{
        width: 26,
        height: 26,
        borderRadius: 8,
        border: solid ? "1.5px solid var(--ink)" : "1.5px dashed var(--ink)",
        background: solid ? "var(--ink)" : "transparent",
        color: solid ? "var(--bone)" : "var(--ink)",
        fontSize: 14,
        lineHeight: 1,
      }}
    >
      {mark}
    </span>
  );
}
