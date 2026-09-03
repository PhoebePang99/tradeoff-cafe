import type { ReactNode } from "react";

export interface EmptyStateProps {
  title: string;
  description?: ReactNode;
  /** Usually one Button; keep it to a single next step. */
  action?: ReactNode;
  /** Small mark above the title — a glyph or inline SVG, never an emoji. */
  mark?: ReactNode;
  compact?: boolean;
  className?: string;
}

/** A ruled-off blank in the ledger: dashed edge, hatched ground, no illustration. */
export function EmptyState({
  title,
  description,
  action,
  mark,
  compact = false,
  className = "",
}: EmptyStateProps) {
  return (
    <div
      className={`flex flex-col items-center justify-center rounded-card text-center ${className}`.trim()}
      style={{
        border: "1px dashed var(--oat)",
        padding: compact ? "24px 20px" : "40px 28px",
        background:
          "repeating-linear-gradient(135deg, transparent 0 9px, rgba(0,0,0,0.025) 9px 10px)",
      }}
    >
      {mark ? (
        <span aria-hidden="true" className="mb-3 text-[20px] text-char">
          {mark}
        </span>
      ) : null}
      <p className="display" style={{ margin: 0, fontSize: compact ? 18 : 22, fontWeight: 800 }}>
        {title}
      </p>
      {description ? (
        <p className="mx-auto max-w-[42ch] text-[14px] text-char" style={{ margin: "8px auto 0" }}>
          {description}
        </p>
      ) : null}
      {action ? <div className="mt-4">{action}</div> : null}
    </div>
  );
}
