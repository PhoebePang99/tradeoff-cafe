"use client";

import { useEffect, useRef, useState, type KeyboardEvent } from "react";

import { BASELINE_ID } from "@/lib/operations";
import { useAppStore, useHydrated } from "@/store/appStore";
import { useScenarios } from "@/store/selectors";
import { Skeleton } from "@/components/ui";
import { useDraftSource } from "./scenarioHooks";

export interface ScenarioSwitcherProps {
  className?: string;
}

/**
 * Which scenario the draft is a view of.
 *
 * A pill dropdown rather than tabs: the list grows with every save, and tabs
 * that wrap onto a second row inside the top bar stop looking like navigation.
 * Choosing an entry loads it into the working draft — the draft stays what the
 * levers edit and what the results describe, so "selected" and "editable" can
 * never drift apart.
 */
export function ScenarioSwitcher({ className = "" }: ScenarioSwitcherProps) {
  const hydrated = useHydrated();
  const scenarios = useScenarios();
  const baseline = useAppStore((state) => state.baseline);
  const loadScenarioIntoDraft = useAppStore((state) => state.loadScenarioIntoDraft);
  const { scenario: source, hasSource } = useDraftSource();

  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  const options = [
    { id: BASELINE_ID, name: baseline.name, hint: "Baseline — how the café trades now" },
    ...scenarios.map((scenario) => ({
      id: scenario.id,
      name: scenario.name,
      hint: "Saved candidate",
    })),
  ];
  const currentId = hasSource ? source.id : null;

  useEffect(() => {
    if (!open) return;

    // Focus the option that is already in force, so Enter is a no-op rather than
    // a surprise.
    const items = listRef.current?.querySelectorAll<HTMLButtonElement>("[role='menuitemradio']");
    const checked = listRef.current?.querySelector<HTMLButtonElement>("[aria-checked='true']");
    (checked ?? items?.[0])?.focus();

    const closeOnOutside = (event: MouseEvent) => {
      const target = event.target as Node;
      if (listRef.current?.contains(target) || triggerRef.current?.contains(target)) return;
      setOpen(false);
    };
    document.addEventListener("mousedown", closeOnOutside);
    return () => document.removeEventListener("mousedown", closeOnOutside);
  }, [open]);

  const close = (returnFocus = true) => {
    setOpen(false);
    if (returnFocus) triggerRef.current?.focus();
  };

  const choose = (scenarioId: string) => {
    loadScenarioIntoDraft(scenarioId);
    close();
  };

  const handleListKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === "Escape") {
      event.stopPropagation();
      close();
      return;
    }
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp" && event.key !== "Tab") return;

    const items = Array.from(
      listRef.current?.querySelectorAll<HTMLButtonElement>("[role='menuitemradio']") ?? [],
    );
    if (items.length === 0) return;

    if (event.key === "Tab") {
      close(false);
      return;
    }

    event.preventDefault();
    const index = items.indexOf(document.activeElement as HTMLButtonElement);
    const step = event.key === "ArrowDown" ? 1 : -1;
    const next = (((index === -1 ? 0 : index + step) % items.length) + items.length) % items.length;
    items[next]?.focus();
  };

  if (!hydrated) return <Skeleton width={180} height={34} radius="pill" className={className} />;

  return (
    <div className={`relative ${className}`.trim()}>
      <button
        ref={triggerRef}
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`Working from ${currentId === null ? "no saved scenario" : source.name}. Choose a scenario to load.`}
        onClick={() => setOpen((value) => !value)}
        onKeyDown={(event) => {
          if (event.key === "ArrowDown") {
            event.preventDefault();
            setOpen(true);
          }
        }}
        className="btn btn-sm max-w-[260px] focus-visible:outline-2 focus-visible:outline-offset-3 focus-visible:outline-ink"
        style={{ padding: "6px 14px", fontSize: 14, borderWidth: 1 }}
      >
        <span className="truncate">{currentId === null ? "Unsaved draft" : source.name}</span>
        <span aria-hidden="true" style={{ fontSize: 10, opacity: 0.7 }}>
          ▼
        </span>
      </button>

      {open ? (
        <div
          ref={listRef}
          role="menu"
          aria-label="Scenarios"
          onKeyDown={handleListKeyDown}
          className="absolute left-0 z-40 mt-2 max-h-[320px] w-[300px] overflow-y-auto rounded-card border border-ink p-1.5"
          style={{ background: "var(--bone)", boxShadow: "var(--shadow-float)" }}
        >
          {options.map((option) => {
            const checked = option.id === currentId;
            return (
              <button
                key={option.id}
                type="button"
                role="menuitemradio"
                aria-checked={checked}
                onClick={() => choose(option.id)}
                className="flex w-full items-center gap-3 rounded-input px-3 py-2 text-left hover:bg-black/5 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ink"
              >
                <span
                  aria-hidden="true"
                  className="num shrink-0 text-[12px]"
                  style={{ width: 14, opacity: checked ? 1 : 0.25 }}
                >
                  {checked ? "●" : "○"}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[14px] font-medium">{option.name}</span>
                  <span className="block text-[12px] text-char">{option.hint}</span>
                </span>
              </button>
            );
          })}

          {scenarios.length === 0 ? (
            <p className="px-3 py-2 text-[13px] text-char">
              No saved scenarios yet — save the draft to add one here.
            </p>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
