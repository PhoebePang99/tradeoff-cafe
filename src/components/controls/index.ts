/**
 * The lever pane — `src/components/controls`.
 *
 * Everything here is a Client Component. State is read only through
 * `useAppStore(selector)`; every change to the café goes out through the store's
 * `setParameters` action as a dot-path patch (`{ prices: { coffee: 5.6 } }`), so
 * a lever moved by a person is literally the same operation an agent will call.
 * No component computes a domain figure: hours-open per daypart and staff hours
 * come from the model and from the last `SimulationResult`.
 *
 * ──────────────────────────────────────────────────────────────────────────────
 * <LeversPanel className?: string />                              (top level)
 *   Composes the five editors, the loading skeleton and the sticky footer
 *   (dirty count, lock count, "Reset all levers to baseline" behind an inline
 *   confirmation).
 *   reads   draft.params · baseline.params · locks · status · hydrated
 *   calls   setParameters
 *
 * <PricesEditor className?: string />
 *   One NumberField per product group in AUD incl GST, with a lock pill beside
 *   each and the refusal reason shown under the field.
 *   reads   draft.params.prices.<group> · baseline.params.prices.<group> · locks
 *   calls   setParameters · setLocks
 *
 * <HoursEditor className?: string />
 *   Per day type: an open/closed Toggle, 15-minute open/close selects, the hours
 *   the day reaches in each daypart as three tags, baseline hint, reset, lock.
 *   reads   draft.params.hours.<day> · baseline.params.hours.<day> ·
 *           baseline.params · locks · ownerConstraints.mustOpen
 *   calls   setParameters · setLocks
 *
 * <RosterEditor className?: string />
 *   Tabs by day type over a 3×3 grid (roles × dayparts) of Steppers, with the
 *   baseline headcount as a ghost, closed dayparts disabled, staff hours read
 *   from the draft result, a day reset, a lock and "copy the weekday roster".
 *   reads   draft.params.roster.<day>.<daypart>.<role> · the same on baseline ·
 *           draft.params.hours.<day> · draft.params.roster.weekday ·
 *           baseline.params · locks · results.draft
 *   calls   setParameters · setLocks
 *
 * <PrepEditor className?: string />
 *   A range slider plus numeric readout per product group for the preparation
 *   multiplier, committed on the pause in a drag (90 ms) or on release.
 *   reads   draft.params.prep.<group> · baseline.params.prep.<group> · locks
 *   calls   setParameters · setLocks
 *
 * <NonNegotiablesEditor defaultOpen?: boolean, className?: string />
 *   Collapsed disclosure over the OwnerConstraints fields (each can be switched
 *   off entirely) and the must-open days; collapsed it shows the live limits as
 *   tags.
 *   reads   ownerConstraints
 *   calls   setOwnerConstraints
 *
 * Supporting parts: <LockButton>, <ResetLink>, <LeverNote>, the
 * `useParameterPatch()` hook (holds each leaf's refusal reason in UI state) and
 * `leverPatches.ts` (patch builders, lock toggling, changed-lever bookkeeping).
 * ──────────────────────────────────────────────────────────────────────────────
 */

export { LeversPanel } from "./LeversPanel";
export type { LeversPanelProps } from "./LeversPanel";

export { PricesEditor } from "./PricesEditor";
export type { PricesEditorProps } from "./PricesEditor";

export { HoursEditor } from "./HoursEditor";
export type { HoursEditorProps } from "./HoursEditor";

export { RosterEditor } from "./RosterEditor";
export type { RosterEditorProps } from "./RosterEditor";

export { PrepEditor } from "./PrepEditor";
export type { PrepEditorProps } from "./PrepEditor";

export { NonNegotiablesEditor } from "./NonNegotiablesEditor";
export type { NonNegotiablesEditorProps } from "./NonNegotiablesEditor";

export { LockButton } from "./LockButton";
export type { LockButtonProps } from "./LockButton";

export { ResetLink } from "./ResetLink";
export type { ResetLinkProps } from "./ResetLink";

export { LeverNote } from "./LeverNote";
export type { LeverNoteProps, LeverNoteTone } from "./LeverNote";

export { useParameterPatch } from "./useParameterPatch";
export type { LeverRejection, ParameterPatchApi, RejectionMap } from "./useParameterPatch";

export type { LockState } from "./leverPatches";
export {
  changedLeverPaths,
  compactTime,
  formatMultiplier,
  hoursPatch,
  hoursPath,
  hoursPathsForDay,
  leverInfos,
  lockStateFor,
  lockedLeafCount,
  patchForPaths,
  prepPatch,
  prepPath,
  pricePatch,
  pricePath,
  rosterCellPath,
  rosterDayPatch,
  rosterDayPath,
  rosterPatch,
  rosterPathsForDay,
  toggleLock,
} from "./leverPatches";
