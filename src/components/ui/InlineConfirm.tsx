"use client";

import { useEffect, useRef, useState } from "react";

import { Button, type ButtonSize, type ButtonVariant } from "./Button";

export interface InlineConfirmProps {
  /** Resting label, e.g. "Delete scenario". */
  label: string;
  onConfirm: () => void;
  /** Replaces the label once armed. */
  question?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  variant?: ButtonVariant;
  size?: ButtonSize;
  disabled?: boolean;
  /** Milliseconds before the armed state disarms itself; 0 disables the timer. */
  autoCancelMs?: number;
  className?: string;
}

/**
 * Two-step confirmation for consequential actions. Replaces `window.confirm`,
 * which steals focus, cannot be styled and is invisible to an agent driving the
 * page.
 */
export function InlineConfirm({
  label,
  onConfirm,
  question = "Sure?",
  confirmLabel = "Yes",
  cancelLabel = "No",
  variant = "secondary",
  size = "sm",
  disabled = false,
  autoCancelMs = 0,
  className = "",
}: InlineConfirmProps) {
  const [armed, setArmed] = useState(false);
  const confirmRef = useRef<HTMLButtonElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!armed) return;
    confirmRef.current?.focus();
    if (autoCancelMs <= 0) return;
    const timer = window.setTimeout(() => setArmed(false), autoCancelMs);
    return () => window.clearTimeout(timer);
  }, [armed, autoCancelMs]);

  const disarm = () => {
    setArmed(false);
    triggerRef.current?.focus();
  };

  if (!armed) {
    return (
      <Button
        ref={triggerRef}
        variant={variant}
        size={size}
        disabled={disabled}
        onClick={() => setArmed(true)}
        className={className}
      >
        {label}
      </Button>
    );
  }

  return (
    <span
      className={`inline-flex items-center gap-2 ${className}`.trim()}
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.stopPropagation();
          disarm();
        }
      }}
    >
      <span className="text-[13px] font-medium" role="status">
        {`${question} ${label}`}
      </span>
      <Button
        ref={confirmRef}
        variant="ink"
        size={size}
        onClick={() => {
          setArmed(false);
          onConfirm();
        }}
      >
        {confirmLabel}
      </Button>
      <Button variant="ghost" size={size} onClick={disarm}>
        {cancelLabel}
      </Button>
    </span>
  );
}
