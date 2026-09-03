import type { ReactNode } from "react";

export interface AppShellProps {
  /** <TopNav /> slot. */
  nav?: ReactNode;
  /** Full-width band between the nav and the workspace (orientation, run bar). */
  above?: ReactNode;
  /** Levers: prices, hours, roster, prep, locks, non-negotiables. */
  left: ReactNode;
  /** Results: headline metrics, WeekBoard, comparison, trade-offs, violations. */
  right: ReactNode;
  /** Full-width band under the workspace (scenario library, assumptions). */
  below?: ReactNode;
  /** Disclaimer slot — this prototype is decision support, not advice. */
  footer?: ReactNode;
  /** Overlay slot: sheets and dialogs that portal out of the layout flow. */
  children?: ReactNode;
}

/**
 * Page frame. Two panes at >= 1024px (levers 5/12, results 7/12); below that
 * everything stacks with the levers first, because the owner edits before they
 * read.
 */
export function AppShell({ nav, above, left, right, below, footer, children }: AppShellProps) {
  return (
    <div className="flex min-h-full flex-1 flex-col" style={{ background: "var(--canvas)" }}>
      {nav}

      <main className="mx-auto w-full max-w-[1280px] flex-1 px-5 pb-16 md:px-8">
        {/* `empty:` collapses the band when its content dismisses itself. */}
        {above ? <div className="mb-6 empty:mb-0">{above}</div> : null}

        {/* `items-stretch` on the wide layout is what lets a pane stick: a
            column that stops at its own content has nothing for a sticky child
            to travel through. Each column is a flex column, so its cards keep
            their natural heights either way. */}
        <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-12 lg:items-stretch">
          <div className="flex flex-col gap-6 lg:col-span-5">{left}</div>
          <div className="flex flex-col gap-6 lg:col-span-7">{right}</div>
        </div>

        {/* 80px between major sections, 24px between cards inside one. */}
        {below ? <div className="mt-20">{below}</div> : null}
      </main>

      {footer ? (
        <footer className="mx-auto w-full max-w-[1280px] px-5 pb-10 md:px-8">
          <div className="hairline-soft pt-5 text-[12px] leading-relaxed text-char">{footer}</div>
        </footer>
      ) : null}

      {children}
    </div>
  );
}
