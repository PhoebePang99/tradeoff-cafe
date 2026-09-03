/**
 * Scenario management and the visible activity ledger.
 *
 * Every component here is a Client Component. State is read only through
 * `useAppStore(selector)` and the selectors in `src/store/selectors.ts`, and
 * changed only through store actions; local state is the uncommitted form text,
 * an open sheet or a rename in progress. The only derived number is the count of
 * *levers* the draft has moved, which is a parameter diff (`paramDiff.ts`) built
 * from the model's own path registry — never a domain metric.
 *
 * | Export | Props | Store slices read | Store actions called |
 * |---|---|---|---|
 * | `ScenarioBar` | `{ className?: string }` — `ScenarioIdentity` + `ScenarioBarActions` on one row; drop into `TopNav`'s `center` slot | `hydrated`, `draft.dirty`, `draft.params`, `draft.sourceScenarioId`, `baseline`, `scenarios` | `loadScenarioIntoDraft`, `saveScenario` (via the form) |
 * | `ScenarioIdentity` | `{ className?: string }` — provenance line, dirty dot, change tooltip, switcher; for `TopNav`'s `center` slot | `hydrated`, `draft.dirty`, `draft.params`, `draft.sourceScenarioId`, `baseline`, `scenarios` | `loadScenarioIntoDraft` (switcher) |
 * | `ScenarioBarActions` | `{ className?: string }` — "Reset to baseline levers" + the one marigold "Save scenario"; for `TopNav`'s `actions` slot | `hydrated`, `baseline.params`, `draft.params` | `loadScenarioIntoDraft`, `saveScenario` (via the form) |
 * | `ScenarioSwitcher` | `{ className?: string }` — pill dropdown listing the baseline and every saved scenario | `hydrated`, `baseline`, `scenarios`, `draft.sourceScenarioId` | `loadScenarioIntoDraft` |
 * | `SaveScenarioForm` | `{ onClose: () => void; fromScenarioId?: string; onSaved?: (scenario) => void }` — renders its own `Sheet`; **mount it only while open** so the fields start fresh | `draft.params`, `draft.sourceScenarioId`, `baseline`, `scenarios` | `saveScenario` |
 * | `ScenarioLibrary` | `{ className?: string }` — bottom section: baseline + candidate cards, export/import, reset | `hydrated`, `baseline`, `scenarios`, `results[id]`, `compareIds`, `draft.sourceScenarioId` | `readMetrics` (to fill each card), `loadScenarioIntoDraft`, `toggleCompare`, `renameScenario`, `deleteScenario`, `saveScenario` (set as baseline), `resetToSample` |
 * | `ScenarioTransfer` | `{ onClose: () => void }` — export/import JSON sheet; mount only while open | `baseline`, `scenarios`, `draft.dirty` | `setParameters` (writes an import through the draft), `saveScenario` |
 * | `ActivityLog` | `{ previewCount?: number; defaultOpen?: boolean; className?: string }` | `hydrated`, `activity` | none |
 * | `diffParameters`, `describeChange`, `formatParameterValue` | pure helpers, no React | — | — |
 */

export { ActivityLog } from "./ActivityLog";
export type { ActivityLogProps } from "./ActivityLog";

export { ScenarioBar, ScenarioBarActions, ScenarioIdentity } from "./ScenarioBar";
export type { ScenarioBarProps } from "./ScenarioBar";

export { ScenarioLibrary } from "./ScenarioLibrary";
export type { ScenarioLibraryProps } from "./ScenarioLibrary";

export { ScenarioSwitcher } from "./ScenarioSwitcher";
export type { ScenarioSwitcherProps } from "./ScenarioSwitcher";

export { ScenarioTransfer } from "./ScenarioTransfer";
export type { ScenarioTransferProps } from "./ScenarioTransfer";

export { SaveScenarioForm } from "./SaveScenarioForm";
export type { SaveScenarioFormProps } from "./SaveScenarioForm";

export { describeChange, diffParameters, formatParameterValue } from "./paramDiff";
export type { ParameterChange } from "./paramDiff";
