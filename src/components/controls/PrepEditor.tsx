"use client";

import { useEffect, useRef, useState } from "react";

import { Card } from "@/components/ui";
import { PARAMETER_BOUNDS, PRODUCT_GROUPS, PRODUCT_GROUP_LABELS, isPathLocked } from "@/lib/model";
import type { ProductGroup } from "@/lib/model";
import { useAppStore } from "@/store/appStore";

import { LeverNote } from "./LeverNote";
import { LockButton } from "./LockButton";
import { ResetLink } from "./ResetLink";
import { formatMultiplier, lockStateFor, prepPatch, prepPath, toggleLock } from "./leverPatches";
import { useParameterPatch } from "./useParameterPatch";

/**
 * A dragged slider fires a change every few pixels. The store already debounces
 * the simulation, but each commit also rewrites the whole parameter tree and
 * writes the activity log, so the drag is held here for a beat and committed on
 * the pause — or immediately when the thumb is released.
 */
const COMMIT_DELAY_MS = 90;

const PREP_HINT: Record<ProductGroup, string> = {
  coffee: "Made to order, so this is really the milk and beans on hand.",
  otherDrinks: "Batched ahead; some of what is left over keeps until tomorrow.",
  food: "Baked before the rush. What does not sell is written off at the end of the day.",
};

function snapToStep(raw: number, min: number, step: number): number {
  return Number((min + Math.round((raw - min) / step) * step).toFixed(2));
}

function PrepRow({ group }: { group: ProductGroup }) {
  const value = useAppStore((state) => state.draft.params.prep[group]);
  const baseline = useAppStore((state) => state.baseline.params.prep[group]);
  const locks = useAppStore((state) => state.locks);
  const setLocks = useAppStore((state) => state.setLocks);
  const { rejections, apply } = useParameterPatch();

  const [dragValue, setDragValue] = useState<number | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Only a cleanup: nothing here sets state during an effect.
  useEffect(() => {
    return () => {
      if (timer.current !== null) clearTimeout(timer.current);
    };
  }, []);

  const path = prepPath(group);
  const locked = isPathLocked(path, locks);
  const bounds = PARAMETER_BOUNDS.prep[group];
  const label = PRODUCT_GROUP_LABELS[group];
  const rejection = rejections[path];
  const display = dragValue ?? value;
  const inputId = `prep-${group}`;

  const commit = (next: number) => {
    if (timer.current !== null) {
      clearTimeout(timer.current);
      timer.current = null;
    }
    setDragValue(null);
    if (next !== value) apply(prepPatch(group, next), [path]);
  };

  const handleDrag = (raw: number) => {
    const next = snapToStep(raw, bounds.min, bounds.step);
    setDragValue(next);
    if (timer.current !== null) clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      timer.current = null;
      commit(next);
    }, COMMIT_DELAY_MS);
  };

  const settle = () => {
    if (dragValue !== null) commit(dragValue);
  };

  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-baseline justify-between gap-3">
        <label htmlFor={inputId} className="text-[14px] font-medium">
          {label}
        </label>
        <span
          className="num text-[17px]"
          style={{
            // A moved lever carries the same marigold rule the headline stat uses.
            boxShadow: display === baseline ? undefined : "inset 0 -0.16em 0 0 var(--marigold)",
          }}
        >
          {formatMultiplier(display)}
        </span>
      </div>

      <div className="relative">
        <input
          id={inputId}
          type="range"
          min={bounds.min}
          max={bounds.max}
          step={bounds.step}
          value={display}
          disabled={locked}
          aria-label={`${label} preparation level`}
          aria-valuetext={`${formatMultiplier(display)} of forecast demand`}
          onChange={(event) => handleDrag(Number(event.target.value))}
          onPointerUp={settle}
          onKeyUp={settle}
          onBlur={settle}
          style={{ opacity: locked ? 0.5 : 1 }}
        />
        {/* The 1.00× tick. Offset by half the 22px thumb so it lines up with it. */}
        <span
          aria-hidden="true"
          className="pointer-events-none absolute"
          style={{
            left: `calc(11px + ${(1 - bounds.min) / (bounds.max - bounds.min)} * (100% - 22px))`,
            top: 17,
            width: 1,
            height: 7,
            background: "var(--char)",
          }}
        />
      </div>

      <div className="flex items-baseline justify-between gap-2">
        <span className="caption num" style={{ margin: 0 }}>
          {formatMultiplier(bounds.min)}
        </span>
        <span className="caption" style={{ margin: 0 }}>
          <span className="num">1.00×</span> = exactly the forecast
        </span>
        <span className="caption num" style={{ margin: 0 }}>
          {formatMultiplier(bounds.max)}
        </span>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
        <span className="caption" style={{ margin: 0 }}>
          <span className="num">now {formatMultiplier(baseline)}</span> · {PREP_HINT[group]}
        </span>
        <span className="flex shrink-0 items-center gap-3">
          {value === baseline ? null : (
            <ResetLink
              target={`${label.toLowerCase()} preparation`}
              onClick={() => commit(baseline)}
              disabled={locked}
            />
          )}
          <LockButton
            state={lockStateFor(path, locks)}
            target={`${label.toLowerCase()} preparation`}
            onToggle={() => setLocks(toggleLock(path, locks))}
          />
        </span>
      </div>

      {rejection ? <LeverNote tone="refused">{rejection.reason}</LeverNote> : null}
    </div>
  );
}

export interface PrepEditorProps {
  className?: string;
}

export function PrepEditor({ className }: PrepEditorProps) {
  return (
    <Card eyebrow="Preparation" title="How much you make ahead" className={className}>
      <p className="text-[13px] leading-snug text-char" style={{ margin: "0 0 20px" }}>
        How much of each day&apos;s forecast you prepare before the rush, as a multiple of what the
        model expects to sell. Prepare too little and you turn buyers away with an empty tray;
        prepare too much and the difference goes in the bin as waste.
      </p>
      <div className="flex flex-col gap-7">
        {PRODUCT_GROUPS.map((group) => (
          <PrepRow key={group} group={group} />
        ))}
      </div>
    </Card>
  );
}
