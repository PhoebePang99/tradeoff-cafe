import type { ReactNode } from "react";

export type LeverNoteTone = "refused" | "quiet";

export interface LeverNoteProps {
  tone?: LeverNoteTone;
  children: ReactNode;
  className?: string;
}

/**
 * A one-line explanation under a lever: why a change was refused, or why a
 * control is greyed out.
 *
 * "Refused" is carried by a dashed rule and a hatched ground, never by red —
 * the palette has no alarm colour, so the form has to do the work.
 */
export function LeverNote({ tone = "quiet", children, className = "" }: LeverNoteProps) {
  const refused = tone === "refused";
  return (
    <p
      role={refused ? "status" : undefined}
      className={`text-[12px] leading-snug ${className}`.trim()}
      style={{
        margin: 0,
        padding: refused ? "6px 10px" : 0,
        color: refused ? "var(--ink)" : "var(--char)",
        borderLeft: refused ? "2px dashed var(--ink)" : undefined,
        background: refused
          ? "repeating-linear-gradient(135deg, transparent 0 6px, rgba(0,0,0,0.05) 6px 7px)"
          : undefined,
        borderRadius: refused ? 4 : undefined,
      }}
    >
      {children}
    </p>
  );
}
