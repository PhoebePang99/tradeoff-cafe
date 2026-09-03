"use client";

import { Card, NumberField } from "@/components/ui";
import { formatAud } from "@/lib/format";
import { PARAMETER_BOUNDS, PRODUCT_GROUPS, PRODUCT_GROUP_LABELS, isPathLocked } from "@/lib/model";
import type { ProductGroup } from "@/lib/model";
import { useAppStore } from "@/store/appStore";

import { LeverNote } from "./LeverNote";
import { LockButton } from "./LockButton";
import { lockStateFor, pricePatch, pricePath, toggleLock } from "./leverPatches";
import { useParameterPatch } from "./useParameterPatch";

/** Drops the lock pill level with the input box, under the field's label line. */
const LOCK_OFFSET = 27;

const PRICE_HINT: Record<ProductGroup, string> = {
  coffee: "flat whites, lattes, long blacks",
  otherDrinks: "chai, juice, iced drinks",
  food: "toasties, salads, cakes",
};

function PriceRow({ group }: { group: ProductGroup }) {
  const value = useAppStore((state) => state.draft.params.prices[group]);
  const baseline = useAppStore((state) => state.baseline.params.prices[group]);
  const locks = useAppStore((state) => state.locks);
  const setLocks = useAppStore((state) => state.setLocks);
  const { rejections, apply } = useParameterPatch();

  const path = pricePath(group);
  const locked = isPathLocked(path, locks);
  const bounds = PARAMETER_BOUNDS.prices[group];
  const label = PRODUCT_GROUP_LABELS[group];
  const rejection = rejections[path];

  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-start gap-3">
        <NumberField
          className="min-w-0 flex-1"
          label={label}
          value={value}
          onChange={(next) => apply(pricePatch(group, next), [path])}
          min={bounds.min}
          max={bounds.max}
          step={bounds.step}
          decimals={2}
          prefix="$"
          baselineValue={baseline}
          baselineHint={`now ${formatAud(baseline, { decimals: 2 })} · ${PRICE_HINT[group]}`}
          onReset={() => apply(pricePatch(group, baseline), [path])}
          disabled={locked}
          error={rejection?.reason}
        />
        <div style={{ marginTop: LOCK_OFFSET }}>
          <LockButton
            state={lockStateFor(path, locks)}
            target={`the ${label.toLowerCase()} price`}
            onToggle={() => setLocks(toggleLock(path, locks))}
          />
        </div>
      </div>
      {locked && !rejection ? (
        <LeverNote>Locked, so neither you nor an agent can move it until you unlock it.</LeverNote>
      ) : null}
    </div>
  );
}

export interface PricesEditorProps {
  className?: string;
}

export function PricesEditor({ className }: PricesEditorProps) {
  return (
    <Card eyebrow="Prices" title="What you charge" className={className}>
      <p className="text-[13px] leading-snug text-char" style={{ margin: "0 0 20px" }}>
        Average price per item, including GST. Lifting a price puts more in the till on every sale
        and thins the crowd a little — the run below prices that trade for you.
      </p>
      <div className="flex flex-col gap-6">
        {PRODUCT_GROUPS.map((group) => (
          <PriceRow key={group} group={group} />
        ))}
      </div>
    </Card>
  );
}
