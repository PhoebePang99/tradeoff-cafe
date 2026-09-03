import { CHAR } from "./marks";

export interface GhostBarProps {
  /** Length of the whole baseline quantity, 0–100 of the shared scale. */
  totalPct: number;
  /** Optional internal division (served within arrivals, sold within prepared). */
  markPct?: number;
  className?: string;
}

/**
 * The baseline, drawn as an empty outline half the height of the real bar and
 * tucked underneath it. Hollow-versus-solid is the same distinction the whole
 * board uses for "what would have been" against "what happens now" — no second
 * colour is introduced to say it.
 */
export function GhostBar({ totalPct, markPct, className = "" }: GhostBarProps) {
  return (
    <div className={`relative ${className}`.trim()} style={{ height: 6 }} aria-hidden="true">
      <div
        className="absolute inset-y-0 left-0"
        style={{
          width: `${Math.max(totalPct, 0.6)}%`,
          border: `1px solid ${CHAR}`,
          borderRadius: 2,
          background: "transparent",
        }}
      />
      {markPct !== undefined && markPct > 0 ? (
        <div
          className="absolute inset-y-0"
          style={{ left: `calc(${markPct}% - 0.5px)`, width: 1, background: CHAR }}
        />
      ) : null}
    </div>
  );
}
