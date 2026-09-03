"use client";

import { useState } from "react";

import {
  ASSUMPTION_CATEGORY_LABELS,
  ASSUMPTION_CATEGORY_ORDER,
  isModellingAssumption,
  listAssumptionsByCategory,
} from "@/lib/model/assumptions";
import type { AssumptionValue } from "@/lib/model/assumptions";
import { OVERHEAD_KEYS, OVERHEAD_LABELS } from "@/lib/model/types";
import type { Assumption } from "@/lib/model/types";
import { formatAud } from "@/lib/format";
import { useAppStore } from "@/store/appStore";
import { Button, Sheet } from "@/components/ui";
import { formatAssumptionValue, formatIsoDate } from "./formatAssumption";

export interface AssumptionsSheetProps {
  triggerLabel?: string;
  /** `link` renders the trigger as underlined text, for the footer. */
  triggerStyle?: "button" | "link";
  className?: string;
}

/**
 * Every Australian value the model believes, with the date it applies from and
 * where it came from.
 *
 * The registry is the single source: nothing is retyped here, so a rate that
 * changes in `src/lib/model/assumptions.ts` changes on this sheet, in the engine
 * and in the prose at the same moment.
 */
export function AssumptionsSheet({
  triggerLabel = "Assumptions",
  triggerStyle = "button",
  className = "",
}: AssumptionsSheetProps) {
  const [open, setOpen] = useState(false);
  const cafe = useAppStore((state) => state.cafe);

  return (
    <>
      {triggerStyle === "link" ? (
        <button
          type="button"
          onClick={() => setOpen(true)}
          className={`underline underline-offset-2 hover:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink ${className}`.trim()}
        >
          {triggerLabel}
        </button>
      ) : (
        <Button variant="secondary" size="sm" className={className} onClick={() => setOpen(true)}>
          {triggerLabel}
        </Button>
      )}

      {open ? (
        <Sheet
          open
          onClose={() => setOpen(false)}
          title="Assumptions"
          description="Dated, sourced and editable. Nothing in this model is a number somebody remembered."
          width={560}
          footer={
            <Button variant="secondary" onClick={() => setOpen(false)}>
              Close
            </Button>
          }
        >
          <div className="flex flex-col gap-8">
            <div className="flex flex-col gap-3">
              <p className="text-[14px]">
                Every Australian financial, employment and tax value the simulation uses is registered
                with the date it applies from and where it came from. Anything marked{" "}
                <span className="tag tag-soft" style={{ fontSize: 11, padding: "1px 8px" }}>
                  modelled
                </span>{" "}
                is a modelling choice rather than a published figure — it is not supported directly by
                café data.
              </p>
              <p className="text-[13px] text-char">
                To change one, edit <span className="num">src/lib/model/assumptions.ts</span>. The
                engine, these figures and the plain-English explanations all read from that one file.
              </p>
            </div>

            {ASSUMPTION_CATEGORY_ORDER.map((category) => (
              <section key={category} className="flex flex-col">
                <h3 className="hairline pt-4" style={{ margin: 0, fontSize: 20, lineHeight: 1.2 }}>
                  {ASSUMPTION_CATEGORY_LABELS[category]}
                </h3>
                {listAssumptionsByCategory(category).map((assumption) => (
                  <AssumptionRow key={assumption.key} assumption={assumption} />
                ))}
              </section>
            ))}

            <section className="flex flex-col">
              <h3 className="hairline pt-4" style={{ margin: 0, fontSize: 20, lineHeight: 1.2 }}>
                Weekly overheads — {cafe.name}
              </h3>
              <p className="mt-2 text-[13px] text-char">
                The café&apos;s own fixed costs, not assumptions about Australia. They are charged
                every week whether the doors open or not. Card fees are variable and are computed
                from what customers actually tap.
              </p>
              {OVERHEAD_KEYS.map((key) => (
                <div
                  key={key}
                  className="flex items-baseline justify-between gap-4 py-3"
                  style={{ borderTop: "1px solid var(--oat)" }}
                >
                  <span className="text-[14px]">{OVERHEAD_LABELS[key]}</span>
                  <span className="num shrink-0 text-[15px]">
                    {formatAud(cafe.overheads[key])}
                    <span className="text-[12px] text-char"> /week</span>
                  </span>
                </div>
              ))}
            </section>
          </div>
        </Sheet>
      ) : null}
    </>
  );
}

function AssumptionRow({ assumption }: { assumption: Assumption<AssumptionValue> }) {
  const { value, unit } = formatAssumptionValue(assumption);
  const modelled = isModellingAssumption(assumption);

  return (
    <div className="flex flex-col gap-1 py-3" style={{ borderTop: "1px solid var(--oat)" }}>
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <span className="text-[14px] font-medium">{assumption.label}</span>
        <span className="num shrink-0 text-[15px]">
          {value}
          {unit ? <span className="text-[12px] text-char"> {unit}</span> : null}
        </span>
      </div>

      <p className="caption" style={{ margin: 0, textTransform: "none" }}>
        From <span className="num">{formatIsoDate(assumption.effectiveDate)}</span> ·{" "}
        {assumption.source}
      </p>

      {modelled ? (
        <span className="tag tag-soft self-start" style={{ fontSize: 11, padding: "1px 8px" }}>
          modelled
        </span>
      ) : null}

      {assumption.note ? (
        <p className="text-[13px] text-char" style={{ margin: 0 }}>
          {assumption.note}
        </p>
      ) : null}
    </div>
  );
}
