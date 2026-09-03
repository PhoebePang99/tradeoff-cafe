import { formatMinutes } from "@/lib/format";
import { share } from "./board-data";
import type { CellView } from "./board-data";
import { CHAR, DOTTED_RULE, INK, OAT, TRACK } from "./marks";

const CHART_HEIGHT = 26;
const FLOOR = CHART_HEIGHT - 2;
const CEILING = 3;

/** Series → "x,y" pairs on a 0–100 × 0–26 canvas that is stretched to the cell. */
function toPoints(series: readonly number[], scale: number): string {
  if (series.length === 0) return "";
  const y = (value: number) => FLOOR - (share(value, scale) / 100) * (FLOOR - CEILING);
  if (series.length === 1) return `0,${y(series[0])} 100,${y(series[0])}`;
  return series
    .map((value, index) => `${(index / (series.length - 1)) * 100},${y(value)}`)
    .join(" ");
}

export interface QueueTraceProps {
  cell: CellView;
  ghost?: CellView;
  /** Tallest queue anywhere on the board. */
  queueScale: number;
  /** Longest wait anywhere on the board, with room kept for the tolerance mark. */
  waitScale: number;
  /** The wait at which half the café's customers give up (`cafe.demand`). */
  toleranceMinutes: number;
}

/**
 * Two readings of the same pressure: the shape of the queue through the
 * session, and how long a person stood in it. The dotted mark on the wait rule
 * is the café's own patience limit — a bar that runs past it is a bar where
 * people start walking out.
 */
export function QueueTrace({ cell, ghost, queueScale, waitScale, toleranceMinutes }: QueueTraceProps) {
  const points = toPoints(cell.queueSeries, queueScale);
  const ghostPoints = ghost ? toPoints(ghost.queueSeries, queueScale) : "";
  const avgPct = share(cell.avgWaitMinutes, waitScale);
  const worstPct = share(cell.maxWaitMinutes, waitScale);
  const tolerancePct = share(toleranceMinutes, waitScale);
  const ghostAvgPct = ghost ? share(ghost.avgWaitMinutes, waitScale) : 0;

  return (
    <div>
      <div className="flex items-baseline justify-between gap-2">
        <span className="caption" style={{ fontSize: 9.5 }}>
          Queue
        </span>
        <span className="num" style={{ fontSize: 11, lineHeight: 1.2 }}>
          {formatMinutes(cell.avgWaitMinutes)}
        </span>
      </div>

      <svg
        className="mt-1 block w-full"
        height={CHART_HEIGHT}
        viewBox={`0 0 100 ${CHART_HEIGHT}`}
        preserveAspectRatio="none"
        aria-hidden="true"
        focusable="false"
      >
        <line x1="0" y1={FLOOR + 1} x2="100" y2={FLOOR + 1} stroke={OAT} strokeWidth="1" vectorEffect="non-scaling-stroke" />
        {points ? (
          <>
            <polygon points={`0,${FLOOR} ${points} 100,${FLOOR}`} fill="rgba(0,0,0,0.07)" />
            <polyline
              points={points}
              fill="none"
              stroke={INK}
              strokeWidth="1.4"
              strokeLinejoin="round"
              strokeLinecap="round"
              vectorEffect="non-scaling-stroke"
            />
          </>
        ) : null}
        {ghostPoints ? (
          <polyline
            points={ghostPoints}
            fill="none"
            stroke={CHAR}
            strokeWidth="1"
            strokeDasharray="3 2.5"
            vectorEffect="non-scaling-stroke"
          />
        ) : null}
      </svg>

      {/* Wait rule: filled to the average, notched at the worst, dotted at the limit. */}
      <div className="relative mt-[3px]" style={{ ...TRACK, height: 7, borderRadius: 2 }}>
        <div className="absolute inset-y-0 left-0" style={{ width: `${avgPct}%`, background: INK }} />
        {worstPct > 0 ? (
          <div
            className="absolute"
            style={{
              left: `calc(${worstPct}% - 1px)`,
              top: -2,
              bottom: -2,
              width: 2,
              background: INK,
            }}
          />
        ) : null}
        <div
          className="absolute"
          style={{
            left: `calc(${tolerancePct}% - 0.5px)`,
            top: -3,
            bottom: -3,
            width: 1,
            ...DOTTED_RULE,
          }}
        />
        {ghost ? (
          <div
            className="absolute"
            style={{
              left: `calc(${ghostAvgPct}% - 0.5px)`,
              top: 1,
              bottom: 1,
              width: 1,
              background: CHAR,
            }}
          />
        ) : null}
      </div>
    </div>
  );
}
