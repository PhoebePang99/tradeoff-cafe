"use client";

import { Fragment, useMemo, useState } from "react";

import { Card, EmptyState, Skeleton, Toggle } from "@/components/ui";
import { formatCount, formatTime, formatTimeRange } from "@/lib/format";
import {
  DAYPARTS,
  DAYPART_LABELS,
  DAYPART_WINDOWS,
  DAY_TYPES,
  DAY_TYPE_LABELS,
} from "@/lib/model/types";
import type { DayType } from "@/lib/model/types";
import { BASELINE_ID, DRAFT_ID } from "@/lib/operations";
import { useAppStore, useHydrated } from "@/store/appStore";
import { selectBaselineResult, selectProposedResult, selectStatus } from "@/store/selectors";
import { cellKey, computeScales, indexCells } from "./board-data";
import { BoardCell } from "./BoardCell";
import { BoardLegend } from "./BoardLegend";
import { CHAR, CREAM, INK, OAT } from "./marks";

export interface WeekBoardProps {
  /**
   * Which result to draw. Defaults to whatever the interface is calling
   * "proposed" — the selected scenario, or the working draft.
   */
  scenarioKey?: "draft" | "baseline" | string;
  className?: string;
}

/** The board's own frame: an ink rule around a grid ruled in oat hairlines. */
const GRID_STYLE = {
  background: OAT,
  border: `1px solid ${INK}`,
  borderRadius: 4,
  overflow: "visible" as const,
};

function DaypartHeader({ daypart }: { daypart: (typeof DAYPARTS)[number] }) {
  const bounds = DAYPART_WINDOWS[daypart];
  return (
    <div className="hidden md:block" style={{ background: CREAM, padding: "9px 12px" }}>
      <span className="caption block" style={{ fontSize: 10 }}>
        {DAYPART_LABELS[daypart]}
      </span>
      <span className="num block" style={{ fontSize: 10, color: CHAR }}>
        {formatTime(bounds.start)} – {formatTime(bounds.end)}
      </span>
    </div>
  );
}

function DayLabel({ dayType, hours }: { dayType: DayType; hours: string }) {
  return (
    <div
      className="flex items-baseline justify-between gap-3 md:block"
      style={{ background: CREAM, padding: "10px 12px" }}
    >
      <span className="display block" style={{ fontSize: 14, fontWeight: 800, lineHeight: 1.15 }}>
        {DAY_TYPE_LABELS[dayType]}
      </span>
      <span className="num block md:mt-1" style={{ fontSize: 9.5, color: CHAR }}>
        {dayType === "weekday" ? "×5 days · " : ""}
        {hours}
      </span>
    </div>
  );
}

/**
 * The café week as a ledger page: three rows of trading days, three sessions
 * across, and in every square the same four readings — who came, how long they
 * queued, who was on, what was thrown out.
 *
 * Nothing here is computed. The engine's `meanCells` already hold every figure;
 * the board divides the weekly counting fields by `CellMetrics.days` so a
 * weekday square shows one of the five days rather than all five, which is the
 * only way the three rows can be read against each other.
 */
export function WeekBoard({ scenarioKey, className = "" }: WeekBoardProps) {
  const [showBaseline, setShowBaseline] = useState(false);

  const hydrated = useHydrated();
  const status = useAppStore(selectStatus);
  const result = useAppStore((state) =>
    scenarioKey === undefined ? selectProposedResult(state) : state.results[scenarioKey],
  );
  const baselineResult = useAppStore(selectBaselineResult);
  const toleranceMinutes = useAppStore((state) => state.cafe.demand.waitToleranceMinutes);
  const scenarioId = useAppStore(
    (state) => scenarioKey ?? state.selectedScenarioId ?? DRAFT_ID,
  );
  const scenarioName = useAppStore((state) => {
    const id = scenarioKey ?? state.selectedScenarioId ?? DRAFT_ID;
    if (id === DRAFT_ID) return "Working draft";
    if (id === BASELINE_ID) return state.baseline.name;
    return state.scenarios.find((scenario) => scenario.id === id)?.name ?? id;
  });

  const cells = useMemo(() => indexCells(result?.meanCells), [result]);
  const ghostCells = useMemo(() => indexCells(baselineResult?.meanCells), [baselineResult]);
  // Both sets always feed the scale, so switching the overlay on never resizes a
  // single bar — the whole point of the overlay is that lengths are comparable.
  const scales = useMemo(
    () => computeScales([cells, ghostCells], toleranceMinutes),
    [cells, ghostCells, toleranceMinutes],
  );

  const isBaselineView = scenarioId === BASELINE_ID;
  const ghostAvailable = !isBaselineView && ghostCells.size > 0;
  const overlayOn = showBaseline && ghostAvailable;

  if (!hydrated || (status === "running" && !result)) {
    return (
      <Card as="section" eyebrow="Simulated week" title="The week on the floor" className={className}>
        <div aria-busy="true" aria-label="Simulating the week">
          <div className="grid gap-px md:grid-cols-[100px_repeat(3,minmax(0,1fr))]" style={GRID_STYLE}>
            <div className="hidden md:block" style={{ background: CREAM, height: 42 }} />
            {DAYPARTS.map((daypart) => (
              <DaypartHeader key={daypart} daypart={daypart} />
            ))}
            {DAY_TYPES.map((dayType) => (
              <Fragment key={dayType}>
                <DayLabel dayType={dayType} hours="—" />
                {DAYPARTS.map((daypart) => (
                  <div
                    key={daypart}
                    className="flex flex-col gap-3 p-3"
                    style={{ background: "var(--bone)" }}
                  >
                    <Skeleton height={14} radius="input" />
                    <Skeleton height={26} radius="input" />
                    <Skeleton height={13} width="70%" radius="pill" />
                    <Skeleton height={21} radius="input" />
                  </div>
                ))}
              </Fragment>
            ))}
          </div>
        </div>
      </Card>
    );
  }

  if (!result || cells.size === 0) {
    return (
      <Card as="section" eyebrow="Simulated week" title="The week on the floor" className={className}>
        <EmptyState
          mark="▦"
          title="No simulated week yet"
          description="Adjust a lever or run the simulation and the week appears here — nine trading sessions, each showing who came, how long they waited, who was on and what was wasted."
        />
      </Card>
    );
  }

  const hours = result.params.hours;

  return (
    <Card
      as="section"
      eyebrow="Simulated week"
      title="The week on the floor"
      className={className}
      actions={
        <Toggle
          label="Show baseline"
          checked={overlayOn}
          onChange={setShowBaseline}
          disabled={!ghostAvailable}
          size="sm"
          stateLabel={{ on: "Overlaid", off: "Hidden" }}
        />
      }
    >
      <p className="num" style={{ margin: "-4px 0 2px", fontSize: 11.5, color: CHAR }}>
        {scenarioName} · mean of {formatCount(result.runs)} simulated week
        {result.runs === 1 ? "" : "s"} · seed {result.seed}
      </p>
      <p className="text-[12px]" style={{ margin: "0 0 14px", color: CHAR }}>
        Each square is one typical day of that type — a weekday square is one of the five, not all
        five — so the three rows can be read against each other.
      </p>

      <div
        className="grid gap-px md:grid-cols-[100px_repeat(3,minmax(0,1fr))]"
        style={GRID_STYLE}
        role="group"
        aria-label="Café week board: three day types by three sessions"
      >
        <div className="hidden md:block" style={{ background: CREAM }} />
        {DAYPARTS.map((daypart) => (
          <DaypartHeader key={daypart} daypart={daypart} />
        ))}

        {DAY_TYPES.map((dayType, rowIndex) => (
          <Fragment key={dayType}>
            <DayLabel
              dayType={dayType}
              hours={
                hours[dayType].open
                  ? formatTimeRange(hours[dayType].openAt, hours[dayType].closeAt)
                  : "Closed"
              }
            />
            {DAYPARTS.map((daypart, columnIndex) => (
              <BoardCell
                key={daypart}
                dayType={dayType}
                daypart={daypart}
                cell={cells.get(cellKey(dayType, daypart))}
                ghost={overlayOn ? ghostCells.get(cellKey(dayType, daypart)) : undefined}
                scales={scales}
                toleranceMinutes={toleranceMinutes}
                side={rowIndex === 0 ? "below" : "above"}
                align={columnIndex === DAYPARTS.length - 1 ? "right" : "left"}
              />
            ))}
          </Fragment>
        ))}
      </div>

      <div className="mt-5">
        <BoardLegend toleranceMinutes={toleranceMinutes} showBaseline={overlayOn} />
      </div>
    </Card>
  );
}
