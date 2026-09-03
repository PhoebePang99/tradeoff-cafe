import type { CSSProperties } from "react";

export interface SkeletonProps {
  width?: number | string;
  height?: number | string;
  /** `pill` for chips and buttons, `card` for whole panels. */
  radius?: "pill" | "input" | "card" | "none";
  className?: string;
}

const RADIUS: Record<NonNullable<SkeletonProps["radius"]>, string> = {
  pill: "var(--radius-pill)",
  input: "var(--radius-input)",
  card: "var(--radius-card)",
  none: "0",
};

const SURFACE: CSSProperties = { background: "var(--cream-deep)" };

/**
 * Decorative only: it is `aria-hidden`, and the region that swaps it for real
 * content is what carries `aria-busy`.
 */
export function Skeleton({ width = "100%", height = 16, radius = "input", className = "" }: SkeletonProps) {
  return (
    <span
      aria-hidden="true"
      className={`block animate-pulse ${className}`.trim()}
      style={{ ...SURFACE, width, height, borderRadius: RADIUS[radius] }}
    />
  );
}

export interface SkeletonTextProps {
  lines?: number;
  className?: string;
}

/** Ragged last line so a loading paragraph reads as text, not as a block. */
export function SkeletonText({ lines = 3, className = "" }: SkeletonTextProps) {
  return (
    <span className={`flex flex-col gap-2 ${className}`.trim()}>
      {Array.from({ length: lines }, (_, index) => (
        <Skeleton key={index} height={12} width={index === lines - 1 ? "62%" : "100%"} />
      ))}
    </span>
  );
}

export interface SkeletonStatProps {
  className?: string;
}

/** Matches the <Stat> footprint so a metrics grid does not jump on load. */
export function SkeletonStat({ className = "" }: SkeletonStatProps) {
  return (
    <span className={`flex flex-col gap-2 ${className}`.trim()}>
      <Skeleton width={90} height={10} radius="pill" />
      <Skeleton width={160} height={36} />
      <Skeleton width={110} height={20} radius="pill" />
    </span>
  );
}
