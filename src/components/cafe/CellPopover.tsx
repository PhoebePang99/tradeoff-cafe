import type { CSSProperties } from "react";

import {
  DAYPART_LABELS,
  DAYPART_WINDOWS,
  DAY_TYPE_LABELS,
  PRODUCT_GROUP_LABELS,
  STAFF_ROLES,
  STAFF_ROLE_LABELS,
} from "@/lib/model/types";
import {
  formatAud,
  formatCount,
  formatFractionAsPercent,
  formatHours,
  formatMinutes,
  formatTime,
} from "@/lib/format";
import { activeGroups } from "./board-data";
import type { CellView } from "./board-data";
import { CHAR, INK, OAT } from "./marks";

export interface CellPopoverProps {
  id: string;
  cell: CellView;
  /** Same square in the baseline; only present while the overlay is on. */
  ghost?: CellView;
  toleranceMinutes: number;
  /** Which side of the square to hang off, so the board's edges stay clear. */
  side: "above" | "below";
  align: "left" | "right";
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <span style={{ color: CHAR }}>{label}</span>
      <span className="num" style={{ fontSize: 11.5 }}>
        {value}
      </span>
    </div>
  );
}

function Heading({ children }: { children: string }) {
  return (
    <p className="caption" style={{ fontSize: 9.5, margin: "10px 0 4px" }}>
      {children}
    </p>
  );
}

/** "4 give up on the queue, 2 are still waiting at close" — only the real reasons. */
function lossSentence(cell: CellView): string {
  const reasons: string[] = [];
  if (cell.lostToWait >= 0.5) reasons.push(`${formatCount(cell.lostToWait)} give up on the queue`);
  if (cell.lostToCapacity >= 0.5) {
    reasons.push(`${formatCount(cell.lostToCapacity)} are still waiting when the doors shut`);
  }
  if (cell.lostToUnavailable >= 0.5) {
    reasons.push(`${formatCount(cell.lostToUnavailable)} leave because what they came for is not there`);
  }
  if (reasons.length === 0) return "Nobody is turned away.";
  if (reasons.length === 1) return `${reasons[0].charAt(0).toUpperCase()}${reasons[0].slice(1)}.`;
  const last = reasons[reasons.length - 1];
  return `${reasons.slice(0, -1).join(", ")} and ${last}.`;
}

/**
 * The whole square in plain English, for hover and for the keyboard. Every
 * figure comes straight out of the cell the engine produced; the popover's only
 * job is to put them in sentences an owner reads once.
 */
export function CellPopover({ id, cell, ghost, toleranceMinutes, side, align }: CellPopoverProps) {
  const bounds = DAYPART_WINDOWS[cell.daypart];
  const fullyOpen = cell.hoursOpen >= cell.windowHours - 0.01;
  const dayWord = cell.days > 1 ? "a typical weekday" : `a typical ${DAY_TYPE_LABELS[cell.dayType].toLowerCase()}`;
  const groups = activeGroups(cell);
  const roles = STAFF_ROLES.filter((role) => cell.staffing[role] > 0);
  const placement: CSSProperties =
    side === "above" ? { bottom: "calc(100% + 6px)" } : { top: "calc(100% + 6px)" };
  const alignment: CSSProperties = align === "left" ? { left: -6 } : { right: -6 };

  return (
    <div
      role="tooltip"
      id={id}
      className="pointer-events-none absolute z-40"
      style={{
        ...placement,
        ...alignment,
        width: 288,
        maxWidth: "86vw",
        background: "var(--bone)",
        border: `1px solid ${INK}`,
        borderRadius: "var(--radius-input)",
        boxShadow: "var(--shadow-float)",
        padding: 14,
        textAlign: "left",
        fontSize: 12,
        lineHeight: 1.45,
        whiteSpace: "normal",
      }}
    >
      <p className="display" style={{ margin: 0, fontSize: 15, fontWeight: 800 }}>
        {DAY_TYPE_LABELS[cell.dayType]} · {DAYPART_LABELS[cell.daypart]}
      </p>
      <p className="num" style={{ margin: "2px 0 0", fontSize: 10.5, color: CHAR }}>
        {fullyOpen
          ? `Open ${formatTime(bounds.start)} – ${formatTime(bounds.end)}`
          : `Open ${formatHours(cell.hoursOpen)} of the ${formatTime(bounds.start)} – ${formatTime(bounds.end)} window`}
        {cell.days > 1 ? " · five days a week" : ""}
      </p>

      <div style={{ borderTop: `1px solid ${OAT}`, margin: "10px 0 0" }} />

      <Heading>Customers</Heading>
      {cell.arrivals < 0.5 ? (
        <p style={{ margin: 0 }}>Nobody comes in during this session.</p>
      ) : (
        <p style={{ margin: 0 }}>
          About <span className="num">{formatCount(cell.arrivals)}</span> people come in on{" "}
          {dayWord}. <span className="num">{formatCount(cell.served)}</span> are served and{" "}
          <span className="num">{formatCount(cell.lost)}</span> leave. {lossSentence(cell)}
        </p>
      )}

      <Heading>Waiting</Heading>
      <p style={{ margin: 0 }}>
        The average wait is <span className="num">{formatMinutes(cell.avgWaitMinutes)}</span> and the
        worst is <span className="num">{formatMinutes(cell.maxWaitMinutes)}</span>, with up to{" "}
        <span className="num">{formatCount(cell.maxQueue)}</span> people in the line. Most customers
        give up around <span className="num">{formatMinutes(toleranceMinutes)}</span>.
      </p>

      <Heading>Staff on</Heading>
      {roles.length === 0 ? (
        <p style={{ margin: 0 }}>Nobody is rostered in this session.</p>
      ) : (
        <div className="flex flex-col gap-0.5">
          {roles.map((role) => (
            <Row
              key={role}
              label={`${STAFF_ROLE_LABELS[role]} × ${formatCount(cell.staffing[role])}`}
              value={`${formatFractionAsPercent(cell.utilisation[role])} busy`}
            />
          ))}
        </div>
      )}

      <Heading>Prepared, sold, wasted</Heading>
      {groups.length === 0 ? (
        <p style={{ margin: 0 }}>Nothing is prepared for this session.</p>
      ) : (
        <div className="flex flex-col gap-0.5">
          {groups.map((group) => {
            const totals = cell.itemsPerDay[group];
            return (
              <Row
                key={group}
                label={PRODUCT_GROUP_LABELS[group]}
                value={`${formatCount(totals.prepared)} · ${formatCount(totals.sold)} · ${formatCount(totals.wasted)}`}
              />
            );
          })}
        </div>
      )}

      <div style={{ borderTop: `1px solid ${OAT}`, margin: "10px 0 8px" }} />
      <Row label="Takings (incl. GST)" value={formatAud(cell.revenueIncGst)} />
      {cell.days > 1 ? (
        <Row label="Across the five days" value={formatAud(cell.weekRevenueIncGst)} />
      ) : null}

      {ghost ? (
        <p className="num" style={{ margin: "8px 0 0", fontSize: 10.5, color: CHAR }}>
          Baseline: {formatCount(ghost.served)} served · {formatMinutes(ghost.avgWaitMinutes)} wait ·{" "}
          {formatAud(ghost.revenueIncGst)}
        </p>
      ) : null}
    </div>
  );
}
