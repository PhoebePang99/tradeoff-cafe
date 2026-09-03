/**
 * The café visualisation — `src/components/cafe`.
 *
 * ── Exported components ────────────────────────────────────────────────────
 *
 * <WeekBoard>                                            (top-level; "use client")
 *   props  { scenarioKey?: "draft" | "baseline" | string; className?: string }
 *          `scenarioKey` omitted → whatever the interface calls "proposed"
 *          (`selectProposedResult`: the selected scenario, else the draft).
 *   reads  useHydrated()                             → loading state
 *          selectStatus                              → "running" before a first result
 *          selectProposedResult / state.results[key] → the drawn SimulationResult
 *          selectBaselineResult                      → the ghost overlay
 *          state.cafe.demand.waitToleranceMinutes    → the "people give up here" mark
 *          state.selectedScenarioId, state.baseline.name, state.scenarios
 *                                                    → the caption's scenario name
 *          result.params.hours                       → trading hours in the row labels
 *   calls  no store actions at all. The board is read-only; the levers own the
 *          writes, and the draft re-simulates itself. Its one control ("Show
 *          baseline") is UI-local `useState`.
 *
 * <BoardLegend>   props { toleranceMinutes: number; showBaseline: boolean }
 *   Plain-words key to the four encodings. No store access.
 *
 * <BoardCell>     props { dayType, daypart, cell?, ghost?, scales,
 *                         toleranceMinutes, side, align }   ("use client")
 *   One square, plus its hover/focus popover. Pure props; no store access.
 *
 * The four encodings — <CustomersBar>, <QueueTrace>, <StaffDots>, <WasteBars> —
 * and <CellPopover> / <GhostBar> take plain numbers and draw them. None of them
 * touches the store, and none of them computes a domain figure: `board-data.ts`
 * turns `CellMetrics` into a `CellView` by dividing the weekly counting fields
 * by the documented `CellMetrics.days`, and by taking the max() a shared drawing
 * scale needs. Everything else is rendered exactly as the engine reported it and
 * formatted through `src/lib/format.ts`.
 */

export { WeekBoard } from "./WeekBoard";
export type { WeekBoardProps } from "./WeekBoard";

export { BoardLegend } from "./BoardLegend";
export type { BoardLegendProps } from "./BoardLegend";

export { BoardCell } from "./BoardCell";
export type { BoardCellProps } from "./BoardCell";

export { CellPopover } from "./CellPopover";
export type { CellPopoverProps } from "./CellPopover";

export { CustomersBar } from "./CustomersBar";
export type { CustomersBarProps } from "./CustomersBar";
export { QueueTrace } from "./QueueTrace";
export type { QueueTraceProps } from "./QueueTrace";
export { StaffDots } from "./StaffDots";
export type { StaffDotsProps } from "./StaffDots";
export { WasteBars } from "./WasteBars";
export type { WasteBarsProps } from "./WasteBars";
export { GhostBar } from "./GhostBar";
export type { GhostBarProps } from "./GhostBar";

export { cellKey, computeScales, indexCells, share } from "./board-data";
export type { BoardScales, CellView, GroupTotals } from "./board-data";
