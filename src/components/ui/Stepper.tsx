"use client";

import { useId, type KeyboardEvent } from "react";

export interface StepperProps {
  /** Read out with the value, e.g. "Baristas, Monday morning". */
  label: string;
  /** Shown above the control; omit to keep the label screen-reader only. */
  showLabel?: boolean;
  value: number;
  onChange: (next: number) => void;
  min?: number;
  max?: number;
  disabled?: boolean;
  /** Baseline headcount; a dot marks the control when the value has moved. */
  baselineValue?: number;
  className?: string;
}

/** Integer headcount picker, sized to sit nine-up in a roster grid. */
export function Stepper({
  label,
  showLabel = false,
  value,
  onChange,
  min = 0,
  max = 9,
  disabled = false,
  baselineValue,
  className = "",
}: StepperProps) {
  const id = useId();
  const clamped = (next: number) => Math.min(max, Math.max(min, next));
  const set = (next: number) => {
    const bounded = clamped(next);
    if (bounded !== value) onChange(bounded);
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === "ArrowUp" || event.key === "ArrowRight") {
      event.preventDefault();
      set(value + 1);
    } else if (event.key === "ArrowDown" || event.key === "ArrowLeft") {
      event.preventDefault();
      set(value - 1);
    } else if (event.key === "Home") {
      event.preventDefault();
      set(min);
    } else if (event.key === "End") {
      event.preventDefault();
      set(max);
    }
  };

  const moved = baselineValue !== undefined && baselineValue !== value;

  return (
    <div className={`flex flex-col gap-1 ${className}`.trim()}>
      {showLabel ? (
        <span id={`${id}-label`} className="caption">
          {label}
        </span>
      ) : null}

      <div
        role="group"
        aria-labelledby={showLabel ? `${id}-label` : undefined}
        aria-label={showLabel ? undefined : label}
        onKeyDown={handleKeyDown}
        className="flex items-center justify-between gap-1 rounded-pill border border-ink px-1 py-1"
        style={{
          background: "var(--bone)",
          opacity: disabled ? 0.5 : 1,
          // A moved value carries a marigold rim: form + the one accent, no hue coding.
          boxShadow: moved ? "inset 0 0 0 2px var(--marigold)" : undefined,
        }}
      >
        <StepperButton
          glyph="−"
          label={`Remove one — ${label}`}
          disabled={disabled || value <= min}
          onClick={() => set(value - 1)}
        />
        <span
          className="num min-w-6 text-center text-[15px] leading-none"
          aria-live="polite"
          aria-atomic="true"
        >
          {value}
          <span className="sr-only">{` ${label}`}</span>
        </span>
        <StepperButton
          glyph="+"
          label={`Add one — ${label}`}
          disabled={disabled || value >= max}
          onClick={() => set(value + 1)}
        />
      </div>
    </div>
  );
}

function StepperButton({
  glyph,
  label,
  onClick,
  disabled,
}: {
  glyph: string;
  label: string;
  onClick: () => void;
  disabled: boolean;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      onClick={onClick}
      disabled={disabled}
      className="flex h-6 w-6 shrink-0 items-center justify-center rounded-pill text-[14px] leading-none hover:bg-black/5 disabled:cursor-not-allowed disabled:opacity-30 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
    >
      <span aria-hidden="true">{glyph}</span>
    </button>
  );
}
