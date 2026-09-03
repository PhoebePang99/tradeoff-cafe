"use client";

import { useRef, type KeyboardEvent } from "react";

export interface TabItem {
  id: string;
  label: string;
  disabled?: boolean;
  /** id of the panel this tab controls, when the caller renders panels. */
  panelId?: string;
}

export interface TabsProps {
  items: TabItem[];
  value: string;
  onChange: (id: string) => void;
  /** Required: a tablist without a name is unusable on a screen reader. */
  ariaLabel: string;
  size?: "sm" | "md";
  /** Stretch the tabs to fill the row (segmented control look). */
  stretch?: boolean;
  className?: string;
}

/** Segmented pill tabs with roving focus and arrow-key selection. */
export function Tabs({
  items,
  value,
  onChange,
  ariaLabel,
  size = "md",
  stretch = false,
  className = "",
}: TabsProps) {
  const listRef = useRef<HTMLDivElement>(null);

  const move = (fromIndex: number, step: number) => {
    const count = items.length;
    for (let offset = 1; offset <= count; offset += 1) {
      const index = (((fromIndex + step * offset) % count) + count) % count;
      const candidate = items[index];
      if (!candidate.disabled) {
        onChange(candidate.id);
        listRef.current?.querySelectorAll<HTMLButtonElement>("[role='tab']")[index]?.focus();
        return;
      }
    }
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    if (event.key === "ArrowRight" || event.key === "ArrowDown") {
      event.preventDefault();
      move(index, 1);
    } else if (event.key === "ArrowLeft" || event.key === "ArrowUp") {
      event.preventDefault();
      move(index, -1);
    } else if (event.key === "Home") {
      event.preventDefault();
      move(-1, 1);
    } else if (event.key === "End") {
      event.preventDefault();
      move(items.length, -1);
    }
  };

  return (
    <div
      ref={listRef}
      role="tablist"
      aria-label={ariaLabel}
      className={`inline-flex items-center gap-1 rounded-pill border border-ink p-1 ${stretch ? "w-full" : ""} ${className}`.trim()}
      style={{ background: "var(--bone)" }}
    >
      {items.map((item, index) => {
        const selected = item.id === value;
        return (
          <button
            key={item.id}
            type="button"
            role="tab"
            id={`tab-${item.id}`}
            aria-selected={selected}
            aria-controls={item.panelId}
            tabIndex={selected ? 0 : -1}
            disabled={item.disabled}
            onClick={() => onChange(item.id)}
            onKeyDown={(event) => handleKeyDown(event, index)}
            className={`rounded-pill whitespace-nowrap transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink disabled:cursor-not-allowed disabled:opacity-40 ${
              stretch ? "flex-1" : ""
            } ${selected ? "" : "hover:bg-black/5"}`}
            style={{
              padding: size === "sm" ? "5px 12px" : "8px 18px",
              fontSize: size === "sm" ? 13 : 15,
              fontWeight: selected ? 700 : 500,
              // The selected tab is an ink chip; marigold stays reserved for the CTA.
              background: selected ? "var(--ink)" : "transparent",
              color: selected ? "var(--bone)" : "var(--ink)",
            }}
          >
            {item.label}
          </button>
        );
      })}
    </div>
  );
}
