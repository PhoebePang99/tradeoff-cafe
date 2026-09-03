"use client";

import { useSyncExternalStore } from "react";

import { useAppStore } from "@/store/appStore";

/** UI-only preference. Not domain state, so it is deliberately not in the store. */
const DISMISSED_KEY = "tradeoff-cafe:ui:intro-dismissed:v1";

const listeners = new Set<() => void>();

function readDismissed(): boolean {
  try {
    return window.localStorage.getItem(DISMISSED_KEY) === "1";
  } catch {
    // Private windows and blocked site data throw on access; an orientation card
    // the owner sees twice is a smaller problem than a page that will not render.
    return false;
  }
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  window.addEventListener("storage", listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", listener);
  };
}

/** Server and first client render agree on "not dismissed", then re-render. */
function serverSnapshot(): boolean {
  return false;
}

function write(value: boolean): void {
  try {
    if (value) window.localStorage.setItem(DISMISSED_KEY, "1");
    else window.localStorage.removeItem(DISMISSED_KEY);
  } catch {
    // Nothing to do: the card simply comes back next time.
  }
  for (const listener of listeners) listener();
}

/** Brings the orientation card back — used when the café is reset to the sample. */
export function resetCafeIntroDismissal(): void {
  if (typeof window === "undefined") return;
  write(false);
}

const STEPS: readonly { title: string; body: string }[] = [
  {
    title: "Adjust the levers",
    body: "Prices, trading hours, who is on and how much you prep ahead. Lock anything that is not up for discussion.",
  },
  {
    title: "Watch the week",
    body: "Every change re-simulates a representative week — profit, queues, waste and the customers you lose.",
  },
  {
    title: "Save and compare",
    body: "Keep the versions worth arguing about and put them side by side against how you trade today.",
  },
];

export interface CafeIntroProps {
  className?: string;
}

/**
 * The first thing an owner reads. Dismissible, and the dismissal is a browser
 * preference rather than domain state — it belongs to this device, not to the
 * café.
 */
export function CafeIntro({ className = "" }: CafeIntroProps) {
  const cafe = useAppStore((state) => state.cafe);
  const dismissed = useSyncExternalStore(subscribe, readDismissed, serverSnapshot);

  if (dismissed) return null;

  return (
    <section
      className={`card-warm relative ${className}`.trim()}
      style={{ borderColor: "var(--ink)", padding: 24 }}
      aria-labelledby="cafe-intro-title"
    >
      <button
        type="button"
        aria-label="Dismiss the introduction"
        onClick={() => write(true)}
        className="absolute right-4 top-4 flex h-8 w-8 items-center justify-center rounded-pill border border-ink text-[15px] leading-none hover:bg-black/5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
      >
        <span aria-hidden="true">✕</span>
      </button>

      <p className="caption" style={{ margin: 0 }}>
        Your café · sample
      </p>
      <h2 id="cafe-intro-title" style={{ margin: "6px 0 0", fontSize: 30, lineHeight: 1.1 }}>
        {cafe.name}
      </h2>

      <div className="mt-3 flex flex-wrap items-center gap-2">
        <span className="tag tag-soft">
          {cafe.suburb}, {cafe.state}
        </span>
        <span className="tag tag-soft">{cafe.sizeLabel}</span>
      </div>

      <p className="mt-4 max-w-[70ch] text-[15px]" style={{ margin: "16px 0 0" }}>
        {cafe.description}
      </p>

      <ol className="mt-6 grid gap-6 md:grid-cols-3">
        {STEPS.map((step, index) => (
          <li key={step.title} className="flex gap-3">
            <span
              aria-hidden="true"
              className="display shrink-0"
              style={{ fontSize: 26, fontWeight: 800, lineHeight: 1, width: 24 }}
            >
              {index + 1}
            </span>
            <span>
              <span className="block text-[15px] font-medium">{step.title}</span>
              <span className="mt-1 block text-[13px] text-char">{step.body}</span>
            </span>
          </li>
        ))}
      </ol>
    </section>
  );
}
