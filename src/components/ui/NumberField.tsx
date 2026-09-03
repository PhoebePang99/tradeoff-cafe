"use client";

import { useId, useRef, useState, type KeyboardEvent } from "react";

export interface NumberFieldProps {
  label: string;
  /** Controlled committed value. The draft the user is typing lives here only. */
  value: number;
  onChange: (next: number) => void;
  min: number;
  max: number;
  step: number;
  /** Display precision; defaults to the precision implied by `step`. */
  decimals?: number;
  /** Symbol inside the field before the number, e.g. "$". */
  prefix?: string;
  /** Symbol inside the field after the number, e.g. "×" or "/hr". */
  suffix?: string;
  /** Pre-formatted baseline reminder, e.g. "now $5.20". */
  baselineHint?: string;
  /** Baseline value; when it differs from `value` the reset control appears. */
  baselineValue?: number;
  onReset?: () => void;
  disabled?: boolean;
  /** Shown instead of the baseline hint when the value is rejected upstream. */
  error?: string;
  className?: string;
  id?: string;
}

function decimalsForStep(step: number): number {
  const text = String(step);
  const dot = text.indexOf(".");
  return dot === -1 ? 0 : text.length - dot - 1;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/** Snaps to the step grid measured from `min`, so 0.05 steps never drift. */
function snap(value: number, min: number, step: number, decimals: number): number {
  const steps = Math.round((value - min) / step);
  return Number((min + steps * step).toFixed(decimals));
}

export function NumberField({
  label,
  value,
  onChange,
  min,
  max,
  step,
  decimals,
  prefix,
  suffix,
  baselineHint,
  baselineValue,
  onReset,
  disabled = false,
  error,
  className = "",
  id,
}: NumberFieldProps) {
  const generatedId = useId();
  const fieldId = id ?? generatedId;
  const hintId = `${fieldId}-hint`;
  const places = decimals ?? decimalsForStep(step);

  // `null` means "no uncommitted edit", so the field always re-derives from the
  // committed value. Mirroring the prop into state would fight the store when it
  // clamps or rejects a change.
  const [draft, setDraft] = useState<string | null>(null);
  const [focused, setFocused] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const display = draft ?? value.toFixed(places);

  const commit = (raw: string) => {
    const parsed = Number.parseFloat(raw.replace(/[^0-9.-]/g, ""));
    setDraft(null);
    if (!Number.isFinite(parsed)) return;
    const next = snap(clamp(parsed, min, max), min, step, places);
    if (next !== value) onChange(next);
  };

  const nudge = (multiplier: number) => {
    const next = snap(clamp(value + step * multiplier, min, max), min, step, places);
    setDraft(null);
    if (next !== value) onChange(next);
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "ArrowUp") {
      event.preventDefault();
      nudge(event.shiftKey ? 10 : 1);
    } else if (event.key === "ArrowDown") {
      event.preventDefault();
      nudge(event.shiftKey ? -10 : -1);
    } else if (event.key === "Enter") {
      event.preventDefault();
      commit(display);
    } else if (event.key === "Escape") {
      event.preventDefault();
      setDraft(null);
      inputRef.current?.blur();
    }
  };

  const dirty = baselineValue !== undefined && baselineValue !== value;
  const canReset = Boolean(onReset) && dirty && !disabled;

  return (
    <div className={`flex flex-col gap-1.5 ${className}`.trim()}>
      <div className="flex items-baseline justify-between gap-3">
        <label htmlFor={fieldId} className="text-[14px] font-medium">
          {label}
        </label>
        {canReset ? (
          <button
            type="button"
            onClick={onReset}
            className="text-[12px] underline underline-offset-2 hover:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
          >
            Reset
          </button>
        ) : null}
      </div>

      <div
        className="input flex items-center gap-2"
        style={{
          // `.input` is unlayered CSS; its border wins over any focus-within
          // utility, so the focus edge is driven from React state instead.
          borderColor: error ? "var(--ink)" : focused ? "var(--ink)" : "var(--oat)",
          borderStyle: error ? "dashed" : "solid",
          padding: "6px 8px 6px 14px",
          opacity: disabled ? 0.55 : 1,
        }}
      >
        {prefix ? (
          <span aria-hidden="true" className="num text-[15px] text-char">
            {prefix}
          </span>
        ) : null}

        <input
          ref={inputRef}
          id={fieldId}
          className="num min-w-0 flex-1 bg-transparent text-[17px] outline-none"
          value={display}
          disabled={disabled}
          inputMode="decimal"
          autoComplete="off"
          role="spinbutton"
          aria-valuemin={min}
          aria-valuemax={max}
          aria-valuenow={value}
          aria-describedby={baselineHint || error ? hintId : undefined}
          aria-invalid={error ? true : undefined}
          onChange={(event) => setDraft(event.target.value)}
          onFocus={(event) => {
            setFocused(true);
            event.target.select();
          }}
          onBlur={() => {
            setFocused(false);
            commit(display);
          }}
          onKeyDown={handleKeyDown}
        />

        {suffix ? (
          <span aria-hidden="true" className="num text-[15px] text-char">
            {suffix}
          </span>
        ) : null}

        <span className="flex shrink-0 items-center gap-1">
          <StepButton
            label={`Decrease ${label}`}
            glyph="−"
            disabled={disabled || value <= min}
            onClick={() => nudge(-1)}
          />
          <StepButton
            label={`Increase ${label}`}
            glyph="+"
            disabled={disabled || value >= max}
            onClick={() => nudge(1)}
          />
        </span>
      </div>

      {error ? (
        <p id={hintId} className="text-[12px] font-medium" style={{ margin: 0 }}>
          {error}
        </p>
      ) : baselineHint ? (
        <p id={hintId} className="caption" style={{ margin: 0 }}>
          <span className="num">{baselineHint}</span>
        </p>
      ) : null}
    </div>
  );
}

function StepButton({
  label,
  glyph,
  onClick,
  disabled,
}: {
  label: string;
  glyph: string;
  onClick: () => void;
  disabled: boolean;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      onClick={onClick}
      disabled={disabled}
      className="flex h-7 w-7 items-center justify-center rounded-pill border border-ink text-[15px] leading-none hover:bg-black/5 disabled:cursor-not-allowed disabled:opacity-30 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
    >
      <span aria-hidden="true">{glyph}</span>
    </button>
  );
}
