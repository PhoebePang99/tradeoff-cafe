"use client";

export interface ResetLinkProps {
  /** What returns to the baseline, e.g. "Saturday hours". Named for screen readers. */
  target: string;
  onClick: () => void;
  label?: string;
  /** Overrides the spoken name when the action is not a reset to baseline. */
  ariaLabel?: string;
  disabled?: boolean;
  className?: string;
}

/**
 * The same underlined "Reset" the NumberField carries, for the levers that are
 * not a single number: a whole day's hours, a day's roster, the panel.
 */
export function ResetLink({
  target,
  onClick,
  label = "Reset",
  ariaLabel,
  disabled = false,
  className = "",
}: ResetLinkProps) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-label={ariaLabel ?? `Reset ${target} to the baseline`}
      className={`text-[12px] underline underline-offset-2 hover:opacity-60 disabled:cursor-not-allowed disabled:opacity-40 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink ${className}`.trim()}
    >
      {label}
    </button>
  );
}
