"use client";

import { useId } from "react";

export type ToggleVariant = "switch" | "lock";

export interface ToggleProps {
  label: string;
  checked: boolean;
  onChange: (next: boolean) => void;
  /** `lock` swaps the knob for a padlock and reads as locked/unlocked. */
  variant?: ToggleVariant;
  /** Second line under the label. */
  hint?: string;
  /** Text shown to the right of the track; defaults to On/Off or Locked/Unlocked. */
  stateLabel?: { on: string; off: string };
  disabled?: boolean;
  size?: "sm" | "md";
  className?: string;
}

const DEFAULT_STATE_LABEL: Record<ToggleVariant, { on: string; off: string }> = {
  switch: { on: "Open", off: "Closed" },
  lock: { on: "Locked", off: "Unlocked" },
};

/** Padlock drawn as a stroked path so it inherits ink and needs no icon font. */
function Padlock({ closed }: { closed: boolean }) {
  return (
    <svg viewBox="0 0 16 16" width="11" height="11" aria-hidden="true" focusable="false">
      <path
        d={closed ? "M4.5 7V5a3.5 3.5 0 0 1 7 0v2" : "M4.5 7V5a3.5 3.5 0 0 1 6.8-1.2"}
        fill="none"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
      />
      <rect x="3" y="7" width="10" height="7" rx="1.6" fill="currentColor" />
    </svg>
  );
}

export function Toggle({
  label,
  checked,
  onChange,
  variant = "switch",
  hint,
  stateLabel,
  disabled = false,
  size = "md",
  className = "",
}: ToggleProps) {
  const id = useId();
  const words = stateLabel ?? DEFAULT_STATE_LABEL[variant];
  const trackWidth = size === "sm" ? 40 : 48;
  const knob = size === "sm" ? 16 : 20;
  const pad = 3;

  return (
    <div className={`flex items-start justify-between gap-4 ${className}`.trim()}>
      <div className="min-w-0">
        <label htmlFor={id} className="block text-[14px] font-medium">
          {label}
        </label>
        {hint ? <p className="mt-0.5 text-[12px] text-char">{hint}</p> : null}
      </div>

      <div className="flex shrink-0 items-center gap-2">
        <span className="num text-[12px] text-char" aria-hidden="true">
          {checked ? words.on : words.off}
        </span>
        <button
          id={id}
          type="button"
          role="switch"
          aria-checked={checked}
          aria-label={label}
          disabled={disabled}
          onClick={() => onChange(!checked)}
          className="relative shrink-0 rounded-pill border border-ink transition-colors focus-visible:outline-2 focus-visible:outline-offset-3 focus-visible:outline-ink disabled:cursor-not-allowed disabled:opacity-40"
          style={{
            width: trackWidth,
            height: knob + pad * 2,
            // Marigold is the "engaged" fill: this is a state, not a call to action,
            // so an off switch stays bone with an ink hairline.
            background: checked ? "var(--marigold)" : "var(--bone)",
          }}
        >
          <span
            aria-hidden="true"
            className="absolute flex items-center justify-center rounded-pill border border-ink"
            style={{
              top: pad - 1,
              left: checked ? trackWidth - knob - pad - 1 : pad - 1,
              width: knob,
              height: knob,
              background: checked ? "var(--ink)" : "var(--bone)",
              color: checked ? "var(--bone)" : "var(--ink)",
              transition: "left 120ms ease",
            }}
          >
            {variant === "lock" ? <Padlock closed={checked} /> : null}
          </span>
        </button>
      </div>
    </div>
  );
}
