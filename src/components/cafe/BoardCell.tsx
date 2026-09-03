"use client";

import { useId, useState } from "react";

import { DAYPART_LABELS, DAY_TYPE_LABELS, STAFF_ROLES } from "@/lib/model/types";
import type { DayType, Daypart } from "@/lib/model/types";
import { formatCount, formatMinutes } from "@/lib/format";
import type { BoardScales, CellView } from "./board-data";
import { CellPopover } from "./CellPopover";
import { CustomersBar } from "./CustomersBar";
import { QueueTrace } from "./QueueTrace";
import { StaffDots } from "./StaffDots";
import { WasteBars } from "./WasteBars";
import { CHAR, CREAM_DEEP } from "./marks";

export interface BoardCellProps {
  dayType: DayType;
  daypart: Daypart;
  /** Missing or `open: false` renders the closed block. */
  cell?: CellView;
  ghost?: CellView;
  scales: BoardScales;
  toleranceMinutes: number;
  /** Where the popover hangs, so it never runs off the board. */
  side: "above" | "below";
  align: "left" | "right";
}

/** What a screen reader hears instead of four drawings. */
function spokenSummary(cell: CellView): string {
  const staff = STAFF_ROLES.reduce((sum, role) => sum + cell.staffing[role], 0);
  if (cell.arrivals < 0.5) {
    return `Open, but nobody comes in. ${formatCount(staff)} staff on shift.`;
  }
  return [
    `${formatCount(cell.arrivals)} customers arrive`,
    `${formatCount(cell.served)} served`,
    `${formatCount(cell.lost)} lost`,
    `average wait ${formatMinutes(cell.avgWaitMinutes)}`,
    `${formatCount(staff)} staff on shift`,
    `${formatCount(cell.itemsWastedTotal)} items wasted`,
  ].join(", ");
}

/** The shut block: cream, quiet, and unmistakably not a zero. */
function ClosedCell({ dayType, daypart }: { dayType: DayType; daypart: Daypart }) {
  return (
    <div
      className="flex min-h-[120px] items-center justify-center px-3 py-6"
      role="img"
      aria-label={`${DAY_TYPE_LABELS[dayType]} ${DAYPART_LABELS[daypart].toLowerCase()}: closed.`}
      style={{
        background: CREAM_DEEP,
        backgroundImage:
          "repeating-linear-gradient(135deg, transparent 0 10px, rgba(0,0,0,0.035) 10px 11px)",
      }}
    >
      <span className="caption" style={{ fontSize: 10 }}>
        Closed
      </span>
    </div>
  );
}

/**
 * One square of the week: who came, how long they queued, who was on, and what
 * was thrown out — four readings that sit in the same place in every square, so
 * the board can be scanned down a column or across a row without re-reading a
 * single label.
 */
export function BoardCell({
  dayType,
  daypart,
  cell,
  ghost,
  scales,
  toleranceMinutes,
  side,
  align,
}: BoardCellProps) {
  const popoverId = useId();
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const [pinned, setPinned] = useState(false);

  if (!cell || !cell.open) {
    return <ClosedCell dayType={dayType} daypart={daypart} />;
  }

  const showPopover = hovered || focused || pinned;
  const ghostCell = ghost && ghost.open ? ghost : undefined;

  return (
    <div className="relative" style={{ background: "var(--bone)" }}>
      {/*
        A square is a figure, not an action, so it is a focusable image rather
        than a button: it carries `tabindex` and a spoken label, reveals its
        detail on hover and on focus, and accepts a tap so the popover is
        reachable on a phone. A <button> cannot legally hold the block content
        the drawing needs.
      */}
      <div
        role="img"
        tabIndex={0}
        aria-label={`${DAY_TYPE_LABELS[dayType]} ${DAYPART_LABELS[daypart].toLowerCase()}. ${spokenSummary(cell)}`}
        aria-describedby={showPopover ? popoverId : undefined}
        onMouseEnter={() => setHovered(true)}
        onMouseLeave={() => setHovered(false)}
        onFocus={() => setFocused(true)}
        onBlur={() => {
          setFocused(false);
          setPinned(false);
        }}
        onClick={() => setPinned((value) => !value)}
        onKeyDown={(event) => {
          if (event.key === "Escape") {
            event.stopPropagation();
            setPinned(false);
            return;
          }
          if (event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            setPinned((value) => !value);
          }
        }}
        className="block w-full text-left transition-colors focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ink"
        style={{
          padding: "10px 12px 12px",
          background: showPopover ? "var(--cream)" : "transparent",
        }}
      >
        {/* Stacked layout only: the column headers carry this on the wide board. */}
        <span className="caption mb-2 block md:hidden" style={{ fontSize: 9.5 }}>
          {DAYPART_LABELS[daypart]}
        </span>

        <div className="flex flex-col gap-2.5">
          <CustomersBar cell={cell} ghost={ghostCell} scale={scales.arrivalsPerDay} />
          <QueueTrace
            cell={cell}
            ghost={ghostCell}
            queueScale={scales.queue}
            waitScale={scales.waitMinutes}
            toleranceMinutes={toleranceMinutes}
          />
          <StaffDots cell={cell} ghost={ghostCell} />
          <WasteBars cell={cell} ghost={ghostCell} scale={scales.itemsPerDay} />
        </div>

        {cell.hoursOpen < cell.windowHours - 0.01 ? (
          <span className="num mt-2 block" style={{ fontSize: 9.5, color: CHAR }}>
            open part of the session
          </span>
        ) : null}
      </div>

      {showPopover ? (
        <CellPopover
          id={popoverId}
          cell={cell}
          ghost={ghostCell}
          toleranceMinutes={toleranceMinutes}
          side={side}
          align={align}
        />
      ) : null}
    </div>
  );
}
