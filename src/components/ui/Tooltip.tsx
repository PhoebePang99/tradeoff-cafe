"use client";

import {
  cloneElement,
  useId,
  useState,
  type KeyboardEvent,
  type ReactElement,
  type ReactNode,
} from "react";

export interface TooltipProps {
  content: ReactNode;
  placement?: "top" | "bottom";
  /** A single focusable element; it receives `aria-describedby`. */
  children: ReactElement<{ "aria-describedby"?: string }>;
  className?: string;
}

/**
 * Hover *and* focus triggered, so the assumption notes behind every figure are
 * reachable from the keyboard. Escape dismisses without moving focus.
 */
export function Tooltip({ content, placement = "top", children, className = "" }: TooltipProps) {
  const id = useId();
  const [open, setOpen] = useState(false);

  const offset =
    placement === "top" ? { bottom: "calc(100% + 8px)" } : { top: "calc(100% + 8px)" };

  const handleKeyDown = (event: KeyboardEvent<HTMLSpanElement>) => {
    if (event.key === "Escape" && open) {
      event.stopPropagation();
      setOpen(false);
    }
  };

  return (
    <span
      className={`relative inline-flex ${className}`.trim()}
      onMouseEnter={() => setOpen(true)}
      onMouseLeave={() => setOpen(false)}
      onFocusCapture={() => setOpen(true)}
      onBlurCapture={() => setOpen(false)}
      onKeyDown={handleKeyDown}
    >
      {cloneElement(children, { "aria-describedby": open ? id : undefined })}
      <span
        role="tooltip"
        id={id}
        hidden={!open}
        className="pointer-events-none absolute left-1/2 z-40 w-max max-w-[260px] rounded-input border border-ink px-3 py-2 text-[13px] leading-snug"
        style={{
          background: "var(--bone)",
          // The only place a shadow is allowed: floating UI.
          boxShadow: "var(--shadow-float)",
          transform: "translateX(-50%)",
          whiteSpace: "normal",
          ...offset,
        }}
      >
        {content}
      </span>
    </span>
  );
}
