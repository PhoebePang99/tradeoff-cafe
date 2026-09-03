import type { ReactNode } from "react";

export interface TopNavProps {
  /** Wordmark text; the brand name is the default. */
  wordmark?: string;
  /** Short line under the wordmark, e.g. "Scenario simulator". */
  tagline?: string;
  /** Centre slot: scenario switcher, run status. */
  center?: ReactNode;
  /** Right slot: the single primary action plus its outlined partner. */
  actions?: ReactNode;
  className?: string;
}

/**
 * Cream bar, no border and no shadow — design-inspo puts the divide in the
 * cream-to-card contrast rather than a rule.
 */
export function TopNav({
  wordmark = "Tradeoff Café",
  tagline,
  center,
  actions,
  className = "",
}: TopNavProps) {
  return (
    <header
      className={`sticky top-0 z-30 w-full ${className}`.trim()}
      style={{ background: "var(--canvas)" }}
    >
      <div className="mx-auto flex w-full max-w-[1280px] flex-wrap items-center gap-x-6 gap-y-3 px-5 py-4 md:px-8">
        <div className="mr-auto min-w-0">
          <p
            className="display"
            style={{ margin: 0, fontSize: 24, fontWeight: 800, letterSpacing: "0.01em" }}
          >
            {wordmark}
          </p>
          {tagline ? <p className="caption mt-0.5">{tagline}</p> : null}
        </div>

        {center ? (
          <div className="order-3 flex w-full min-w-0 items-center gap-3 md:order-none md:w-auto">
            {center}
          </div>
        ) : null}

        {actions ? <div className="flex shrink-0 items-center gap-2">{actions}</div> : null}
      </div>
    </header>
  );
}
