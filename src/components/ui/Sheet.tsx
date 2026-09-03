"use client";

import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";

export interface SheetProps {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  /** Sticky footer for the sheet's actions. */
  footer?: ReactNode;
  width?: number;
  children: ReactNode;
}

/** No-op subscription: the "store" here is simply whether we are past hydration. */
const neverChanges = () => () => undefined;
const onClient = () => true;
const onServer = () => false;

const FOCUSABLE =
  "a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex='-1'])";

/** `useLayoutEffect` warns when it runs on the server, and there is no layout there anyway. */
const useCommitEffect = typeof document === "undefined" ? useEffect : useLayoutEffect;

/**
 * Right-side drawer.
 *
 * Focus moves into the panel in the same commit that mounts it — a
 * `requestAnimationFrame` was too late and too easily lost, which left the trap
 * and the Escape key attached to a dialog nobody was standing in. Everything
 * else on the page is marked `inert` while the sheet is open, so Tab cannot
 * walk out behind the scrim, and Escape is also watched at the document so the
 * sheet still closes when focus has fallen to `<body>` (a button that disables
 * itself mid-run does exactly that).
 */
export function Sheet({ open, onClose, title, description, footer, width = 460, children }: SheetProps) {
  const id = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const returnFocusTo = useRef<HTMLElement | null>(null);
  const [entered, setEntered] = useState(false);
  // createPortal needs a real document, so the panel only exists after hydration.
  const mounted = useSyncExternalStore(neverChanges, onClient, onServer);

  // Latest onClose without making the open effect depend on it: a parent that
  // re-creates the callback must not tear down and rebuild the focus trap.
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  const focusInsidePanel = useCallback(() => {
    const panel = panelRef.current;
    if (!panel) return;
    if (panel.contains(document.activeElement)) return;
    const first = panel.querySelector<HTMLElement>(FOCUSABLE);
    (first ?? panel).focus();
  }, []);

  useCommitEffect(() => {
    if (!open || !mounted) return;
    const panel = panelRef.current;
    const root = rootRef.current;
    if (!panel) return;

    returnFocusTo.current = document.activeElement as HTMLElement | null;

    // Synchronous, before paint: the frame callback below is a second chance,
    // never the only one.
    focusInsidePanel();
    const frame = requestAnimationFrame(() => {
      setEntered(true);
      focusInsidePanel();
    });

    // Nothing behind the scrim may be tabbed to, clicked or read out.
    const inerted: HTMLElement[] = [];
    for (const sibling of Array.from(document.body.children)) {
      if (sibling === root || !(sibling instanceof HTMLElement)) continue;
      if (sibling.hasAttribute("inert")) continue;
      sibling.setAttribute("inert", "");
      inerted.push(sibling);
    }

    // A last resort for Escape: focus inside the panel is handled on the panel
    // itself, so an armed inline confirm can still swallow its own Escape.
    const onDocumentKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key !== "Escape" && event.key !== "Tab") return;
      if (panel.contains(document.activeElement)) return;
      if (event.key === "Escape") {
        event.preventDefault();
        onCloseRef.current();
        return;
      }
      // Focus has slipped out (a control disabled itself); pull it back rather
      // than letting Tab start again at the top of the inert page.
      event.preventDefault();
      focusInsidePanel();
    };
    document.addEventListener("keydown", onDocumentKeyDown);

    const { overflow } = document.body.style;
    document.body.style.overflow = "hidden";

    return () => {
      cancelAnimationFrame(frame);
      document.removeEventListener("keydown", onDocumentKeyDown);
      for (const sibling of inerted) sibling.removeAttribute("inert");
      setEntered(false);
      document.body.style.overflow = overflow;
      returnFocusTo.current?.focus();
    };
  }, [open, mounted, focusInsidePanel]);

  const handleKeyDown = useCallback(
    (event: KeyboardEvent<HTMLDivElement>) => {
      if (event.key === "Escape") {
        event.stopPropagation();
        onClose();
        return;
      }
      if (event.key !== "Tab") return;

      const nodes = panelRef.current?.querySelectorAll<HTMLElement>(FOCUSABLE);
      if (!nodes || nodes.length === 0) return;
      const first = nodes[0];
      const last = nodes[nodes.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    },
    [onClose],
  );

  if (!mounted || !open) return null;

  return createPortal(
    <div ref={rootRef} className="fixed inset-0 z-50 flex justify-end">
      {/* Warm scrim, not pure black: the palette stays cream even when dimmed.
          Mouse-only: keyboard users close with Escape or the ✕, so it stays out
          of the tab order and out of the accessibility tree. */}
      <button
        type="button"
        aria-hidden="true"
        tabIndex={-1}
        onClick={onClose}
        className="absolute inset-0 cursor-default"
        style={{
          background: "rgba(40, 33, 0, 0.35)",
          opacity: entered ? 1 : 0,
          transition: "opacity 160ms ease",
        }}
      />

      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={`${id}-title`}
        aria-describedby={description ? `${id}-desc` : undefined}
        tabIndex={-1}
        onKeyDown={handleKeyDown}
        className="relative flex h-full w-full flex-col outline-none"
        style={{
          maxWidth: width,
          background: "var(--bone)",
          borderLeft: "1px solid var(--ink)",
          transform: entered ? "translateX(0)" : "translateX(16px)",
          opacity: entered ? 1 : 0,
          transition: "transform 180ms ease, opacity 180ms ease",
        }}
      >
        <header className="flex items-start justify-between gap-4 px-6 pt-6 pb-4">
          <div className="min-w-0">
            <h2 id={`${id}-title`} style={{ margin: 0, fontSize: 26, lineHeight: 1.15 }}>
              {title}
            </h2>
            {description ? (
              <p id={`${id}-desc`} className="mt-1 text-[14px] text-char">
                {description}
              </p>
            ) : null}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={`Close ${title}`}
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-pill border border-ink text-[15px] leading-none hover:bg-black/5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
          >
            <span aria-hidden="true">✕</span>
          </button>
        </header>

        <div className="hairline-soft flex-1 overflow-y-auto px-6 py-5">{children}</div>

        {footer ? (
          <footer className="hairline-soft flex items-center justify-end gap-2 px-6 py-4">
            {footer}
          </footer>
        ) : null}
      </div>
    </div>,
    document.body,
  );
}
