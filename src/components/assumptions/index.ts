/**
 * Assumptions, disclaimer and first-run orientation.
 *
 * Every component here is a Client Component: they read the store for the café
 * profile and they own local open/closed state. None of them computes a domain
 * number — figures come from the assumptions registry and the `CafeProfile`, and
 * are printed through `src/lib/format.ts`.
 *
 * | Export | Props | Store slices read | Store actions called |
 * |---|---|---|---|
 * | `AssumptionsSheet` | `{ triggerLabel?: string; triggerStyle?: "button" \| "link"; className?: string }` — renders its own trigger and owns its open state | `cafe` (weekly overheads) | none |
 * | `Disclaimer` | `{ className?: string }` — sized for `AppShell`'s `footer` slot | none (reads the assumptions registry directly); embeds an `AssumptionsSheet` | none |
 * | `CafeIntro` | `{ className?: string }` — dismissible, returns `null` once dismissed | `cafe` | none |
 * | `resetCafeIntroDismissal()` | — | — | clears the UI-only localStorage key `tradeoff-cafe:ui:intro-dismissed:v1` so the card returns |
 * | `formatAssumptionValue`, `formatIsoDate` | pure helpers, no React | — | — |
 */

export { AssumptionsSheet } from "./AssumptionsSheet";
export type { AssumptionsSheetProps } from "./AssumptionsSheet";

export { CafeIntro, resetCafeIntroDismissal } from "./CafeIntro";
export type { CafeIntroProps } from "./CafeIntro";

export { Disclaimer } from "./Disclaimer";
export type { DisclaimerProps } from "./Disclaimer";

export { formatAssumptionValue, formatIsoDate } from "./formatAssumption";
export type { FormattedAssumption } from "./formatAssumption";
