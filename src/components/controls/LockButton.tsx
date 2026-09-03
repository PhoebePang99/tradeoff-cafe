"use client";

import type { LockState } from "./leverPatches";

/** Padlock drawn as a path so it inherits ink and needs no icon font. */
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

export interface LockButtonProps {
  state: LockState;
  /** What is being locked, e.g. "the coffee price". Used to name the control aloud. */
  target: string;
  onToggle: () => void;
  className?: string;
}

const WORD: Record<LockState, string> = {
  unlocked: "Lock",
  partial: "Part locked",
  locked: "Locked",
};

function spokenLabel(state: LockState, target: string): string {
  if (state === "locked") return `${target} is locked. Unlock it.`;
  if (state === "partial") return `Part of ${target} is locked. Lock all of it.`;
  return `Lock ${target}`;
}

/**
 * A lock is state, not a call to action, so the engaged pill is ink rather than
 * marigold — the one accent stays with the primary button on the surface.
 *
 * The word sits next to the padlock on purpose: an owner should not have to
 * hover an icon to find out whether a price is frozen. `partial` is the honest
 * answer when an agent has locked one cell of a day: it neither claims the group
 * is free nor greys the rest of it out.
 */
export function LockButton({ state, target, onToggle, className = "" }: LockButtonProps) {
  const closed = state !== "unlocked";
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-pressed={state === "partial" ? "mixed" : state === "locked"}
      aria-label={spokenLabel(state, target)}
      title={spokenLabel(state, target)}
      className={`inline-flex shrink-0 items-center gap-1.5 rounded-pill border leading-none transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink ${className}`.trim()}
      style={{
        padding: "6px 12px",
        fontSize: 12,
        fontWeight: 500,
        borderWidth: 1,
        borderStyle: state === "unlocked" ? "dashed" : "solid",
        borderColor: closed ? "var(--ink)" : "var(--oat)",
        background:
          state === "locked"
            ? "var(--ink)"
            : state === "partial"
              ? "repeating-linear-gradient(135deg, transparent 0 5px, rgba(0,0,0,0.1) 5px 6px)"
              : "transparent",
        color: state === "locked" ? "var(--bone)" : state === "partial" ? "var(--ink)" : "var(--char)",
      }}
    >
      <Padlock closed={closed} />
      <span>{WORD[state]}</span>
    </button>
  );
}
