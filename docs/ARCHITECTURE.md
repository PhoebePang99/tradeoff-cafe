# Tradeoff Café — Architecture Contract

This document is the binding contract for everyone (human or agent) working on this
repository. Read it fully before writing code. When the contract and your instinct
disagree, follow the contract and note the disagreement in `docs/DECISIONS.md`.

## 1. What we are building

A locally runnable prototype of **Tradeoff Café**: an Australian small-business café
scenario simulator. An owner adjusts **prices, staffing (roster), opening hours and
preparation levels**, runs seeded multi-run simulations of **one representative
trading week**, and compares a proposed scenario against their **baseline** (current
operation).

The prototype is **decision support**. It is never described as payroll, tax, legal
or financial advice. Every Australian financial, employment and tax value is a
transparent, dated assumption.

Scope fixed by the brief:

- Dayparts: `morning`, `lunch`, `afternoon`
- Product groups: `coffee`, `otherDrinks`, `food`
- Staff roles: `barista`, `frontOfHouse`, `kitchen`
- Day types: `weekday` (×5), `saturday` (×1), `sunday` (×1)

Out of scope (do not add): authentication, payments, databases, AI APIs, server
routes, analytics, i18n, production infra. Persistence is browser `localStorage`.
**WebMCP is now registered** (see section 6 and `docs/WEBMCP.md`), on top of the
five operations, which remain ordinary typed application functions:
`set_parameters`, `run_simulation`, `read_metrics`, `save_scenario`, `compare_scenarios`.

## 2. Stack and commands

- Next.js 16.3 (App Router, `src/` dir, `@/*` alias), React 19, TypeScript strict.
- Tailwind v4 (via `@tailwindcss/postcss`) for layout utilities + the design
  primitives in `src/app/globals.css` (`.card`, `.btn`, `.input`, `.tag`, `.num`, ...).
- `zustand` v5 for the single shared store (with `persist` → localStorage).
- `recharts` v3 for charts.
- `vitest` v4 for tests (`src/**/*.test.ts`, node environment).

Commands: `npm run dev`, `npm run build`, `npm run typecheck`, `npm run lint`,
`npm test`.

**Next 16 warning:** conventions differ from older training data. Before writing
any App Router code, read the relevant guide in `node_modules/next/dist/docs/01-app/`
(especially `01-getting-started/05-server-and-client-components.md` and `11-css.md`).
Anything using hooks, the store, or Recharts is a Client Component (`"use client"`).

## 3. Directory layout and ownership

```
src/
  lib/
    model/                 # STAGE 1 — typed domain model (pure TS, no React)
      types.ts             # all domain types + string-literal unions + const arrays
      assumptions.ts       # dated Australian assumptions registry (AU_ASSUMPTIONS)
      sampleCafe.ts        # SAMPLE_CAFE: CafeProfile + SAMPLE_BASELINE_PARAMETERS
      constraints.ts       # parameter bounds, validation, owner-constraint evaluation
      index.ts             # re-exports
    engine/                # STAGE 2 — framework-independent simulation
      random.ts            # seeded PRNG (mulberry32 or splitmix32) + distributions
      demand.ts            # arrivals & item demand from prices/hours/noise
      service.ts           # minute-step queue simulation for one cell
      costs.ts             # labour (award, penalties, super, on-costs), COGS, overheads
      simulate.ts          # simulateWeek(params, cafe, assumptions, seed) → RunMetrics
      aggregate.ts         # runSimulation(...) N seeds → SimulationResult (mean/p10/p90)
      explain.ts           # plain-English explanations & trade-off sentences
      *.test.ts            # vitest unit + boundary tests
      index.ts
    operations/            # the five future WebMCP tools as pure functions on AppState
      types.ts             # OperationResult<T>, inputs/outputs for all five ops
      setParameters.ts
      runSimulation.ts
      readMetrics.ts
      saveScenario.ts
      compareScenarios.ts
      index.ts
      *.test.ts
    format.ts              # formatAud, formatPercent, formatMinutes, formatDelta, formatTime
  store/
    appStore.ts            # zustand store: AppState + actions that call operations/*
    selectors.ts           # memo-friendly selectors (baseline, draft, comparison pairs)
    persistence.ts         # localStorage key, version, migrate, hydration guard
  components/
    ui/                    # shared primitives (Button, Card, Stat, NumberField, Stepper, Toggle, Tabs, Sheet)
    layout/                # AppShell, TopNav, SectionHeader
    controls/              # STAGE 3 — parameter editors (prices, hours, roster, prep, locks, constraints)
    cafe/                  # STAGE 3 — WeekBoard café visualisation (demand/queue/staffing/waste)
    results/               # STAGE 3 — MetricsSummary, RunControls, ViolationsList
    compare/               # STAGE 3 — ComparisonCharts, ComparisonTable, TradeoffsList
    scenarios/             # STAGE 3 — ScenarioBar, ScenarioLibrary, SaveScenarioForm
    assumptions/           # STAGE 3 — AssumptionsSheet, Disclaimer
  app/
    layout.tsx             # fonts + globals (done)
    page.tsx               # STAGE 4 — composes everything (client shell)
docs/
  ARCHITECTURE.md          # this file
  ASSUMPTIONS.md           # human-readable assumptions table (generated from registry)
  DECISIONS.md             # modelling decisions that cannot be supported directly by café data
```

Rules:

- `src/lib/**` must not import React, Next, zustand or anything from `src/components`
  or `src/store`. It is pure TypeScript and must run under vitest in node.
- `src/store/**` may import `src/lib/**` only.
- Components read state **only** via the store hooks/selectors and mutate **only**
  via store actions. No local copies of domain state; local state is for UI only
  (open/closed, hover, form drafts before commit).
- No `any`. Named exports. Small files. No default exports except Next route files.
- Every number the UI shows comes from `SimulationResult` or the model. Components
  never recompute domain metrics.

## 4. Domain model (`src/lib/model/types.ts`)

Use these names exactly. Add fields if needed; do not rename.

```ts
export type DayType = "weekday" | "saturday" | "sunday";
export type Daypart = "morning" | "lunch" | "afternoon";
export type ProductGroup = "coffee" | "otherDrinks" | "food";
export type StaffRole = "barista" | "frontOfHouse" | "kitchen";

export const DAY_TYPES: readonly DayType[];
export const DAYPARTS: readonly Daypart[];
export const PRODUCT_GROUPS: readonly ProductGroup[];
export const STAFF_ROLES: readonly StaffRole[];
export const DAYS_PER_WEEK: Record<DayType, number>;        // 5 / 1 / 1
export const DAYPART_WINDOWS: Record<Daypart, { start: number; end: number }>; // decimal hours, e.g. morning 6–11, lunch 11–14, afternoon 14–17

export interface TradingHours { open: boolean; openAt: number; closeAt: number } // decimal hours 0–24, 15-min steps
export type HoursByDay = Record<DayType, TradingHours>;
export type Roster = Record<DayType, Record<Daypart, Record<StaffRole, number>>>; // headcount on shift in that daypart
export type Prices = Record<ProductGroup, number>;      // AUD incl. GST, average per item
export type PrepLevels = Record<ProductGroup, number>;  // multiplier of forecast demand prepared ahead (bounds in constraints.ts)

export interface ScenarioParameters { prices: Prices; hours: HoursByDay; roster: Roster; prep: PrepLevels }

/** Parameter paths use dot notation: "prices.coffee", "hours.sunday", "roster.weekday.morning.barista", "prep.food".
 *  A lock on a prefix locks everything under it. */
export type ParameterPath = string;

export interface OwnerConstraints {
  maxAverageWaitMinutes?: number;
  minWeeklyOperatingProfit?: number;         // AUD
  maxLabourPercentOfRevenue?: number;        // 0–100
  maxWastePercentOfCostOfSales?: number;     // 0–100
  maxStaffUtilisation?: number;              // 0–1
  maxCustomersLostPercent?: number;          // 0–100
  mustOpen?: DayType[];
}

export interface Scenario {
  id: string;                 // "baseline" is reserved for the owner's current operation
  name: string;
  notes?: string;
  params: ScenarioParameters;
  createdAt: string;          // ISO
  updatedAt: string;          // ISO
  isBaseline: boolean;
}

export interface CafeProfile { /* see Stage 1 brief; demand model, unit costs, service rates, overheads, staff rates */ }

export interface Assumption<T = number> {
  key: string; label: string; value: T; unit: string;
  effectiveDate: string;      // ISO date the value applies from
  source: string;             // e.g. "Fair Work Ombudsman pay guide" or "Modelling assumption (unsupported by café data)"
  category: "employment" | "tax" | "demand" | "operations" | "costs";
  note?: string;
}
```

Metrics (`RunMetrics`, `CellMetrics`, `SimulationResult`) are defined in Stage 2's
brief and live in `src/lib/model/types.ts` too so the UI depends only on the model.

## 5. Engine contract (Stage 2)

- `simulateWeek(params, cafe, assumptions, seed): RunMetrics` — deterministic for a
  given seed. One representative week = 5 weekday-days + Saturday + Sunday; simulate
  one weekday and multiply by 5 (document this in DECISIONS.md), or simulate five
  distinct weekday draws — either is acceptable if documented and consistent.
- Each (dayType, daypart) is a **cell**. Within a cell run a **minute-step queue
  simulation**: Poisson arrivals from the demand model; service capacity from
  staffing and service rates; customers **balk** (leave) as expected wait grows past
  the café's wait tolerance; leftover demand above capacity at close is **lost**.
  Record queue length at 15-minute resolution for visualisation.
- Preparation: for each group, `prepared = prepLevel × forecastDemand` (forecast =
  expectation without noise). Items sold ≤ min(prepared, demanded-by-served);
  shortfall = lost item sales (customers still buy other groups); unsold = waste ×
  group waste factor (food ≈ full, otherDrinks partial, coffee inputs small spoilage).
- Labour cost = Σ role × hours × base rate × penalty multiplier (weekday/Sat/Sun,
  casual loading) × (1 + superannuation + on-costs). Enforce minimum-engagement hours
  per shift as a constraint warning, not a silent adjustment.
- Revenue is recorded incl. GST and ex-GST; P&L uses ex-GST. Card fees = % of card
  share of revenue. Fixed overheads are weekly.
- Outputs must satisfy invariants tested in vitest: no NaN/Infinity, counts ≥ 0,
  served ≤ arrivals, sold ≤ prepared, waste ≥ 0, utilisation in [0,1], identical
  seeds → identical results, closed day ⇒ zero arrivals & zero labour, price ↑ ⇒
  arrivals ↓ (monotone), staff ↑ ⇒ wait ↓ (weakly), prep ↑ ⇒ waste ↑ (weakly).
- `runSimulation(params, cafe, assumptions, { runs, seed }): SimulationResult` runs
  seeds `seed, seed+1, …` and reports mean plus p10/p90 for headline metrics and the
  mean cell metrics for the visualisation. `runs` bounded 1–200.
- `explain.ts` produces plain-English sentences from metrics and deltas (used by
  `compare_scenarios` and the UI). No formatting libs; use `src/lib/format.ts`.

## 6. Operations contract (now registered as WebMCP tools)

The five operations below are wrapped by the six tools in `src/lib/webmcp/`
(`get_cafe_context` is orientation and adds no operation of its own) and
registered on the page via `document.modelContext.registerTool`. See
[WEBMCP.md](WEBMCP.md). The contract below is unchanged: the tools validate
input, call the store action, and shape the result — they compute nothing.

All five are **pure functions** `(state: AppState, input) => { state: AppState; result: OperationResult<T> }`
in `src/lib/operations/`. They never touch the DOM or the store directly; the store
wraps them. Every input type has explicit bounds so it can become a JSON Schema later.

```ts
export type OperationResult<T> =
  | { ok: true; data: T; warnings?: string[] }
  | { ok: false; error: { code: OperationErrorCode; message: string; details?: unknown } };
```

| Operation          | Kind        | Input (typed)                                                             | Result data                                                                 |
|--------------------|-------------|---------------------------------------------------------------------------|-----------------------------------------------------------------------------|
| `setParameters`    | write       | `{ scenarioId?: "draft" \| string; patch: DeepPartial<ScenarioParameters> }` | `{ applied: ParameterPath[]; rejected: { path; reason; code }[]; params }` (locked/out-of-bounds paths rejected individually; nothing applied if patch is malformed) |
| `runSimulation`    | write       | `{ scenarioId?: "draft" \| string; runs?: 1–200; seed?: int }`            | `{ scenarioId; summary: MetricsSummary; violations: ConstraintViolation[]; runs; seed }` |
| `readMetrics`      | read-only   | `{ scenarioId?: "draft" \| "baseline" \| string; detail?: "summary" \| "cells" \| "full" }` | `SimulationResult` slice at requested detail (runs the sim if stale)         |
| `saveScenario`     | write       | `{ name: string; notes?: string; fromScenarioId?: "draft" \| string; setAsBaseline?: boolean; overwriteId?: string }` | `{ scenario: Scenario; replacedId?: string }`                               |
| `compareScenarios` | read-only   | `{ scenarioIds: string[] (2–6); against?: "baseline" \| string }`         | `{ reference; candidates: { scenarioId; deltas: MetricDelta[]; violations; tradeoffs: string[] }[]; recommendation?: string }` |

Error codes: `INVALID_INPUT`, `LOCKED_PARAMETER`, `OUT_OF_BOUNDS`, `NOT_FOUND`,
`CONSTRAINT_VIOLATION`, `CONFLICT`. Results must be concise, structured and
self-describing (labels + units), because an agent will read them.

## 7. Store contract (`src/store/appStore.ts`)

```ts
export interface AppState {
  version: number;
  cafe: CafeProfile;
  baseline: Scenario;                    // id "baseline", isBaseline true
  scenarios: Scenario[];                 // saved candidates (never contains baseline)
  draft: { params: ScenarioParameters; sourceScenarioId: string | null; dirty: boolean };
  results: Record<string, SimulationResult>;  // keyed by "draft" | "baseline" | scenario id; deleted when stale
  locks: ParameterPath[];
  ownerConstraints: OwnerConstraints;
  runConfig: { runs: number; seed: number };
  selectedScenarioId: string | null;     // scenario shown as "proposed" in comparison (null → draft)
  compareIds: string[];                  // extra scenarios in the library comparison
  activity: ActivityEntry[];             // last 50 state-changing events (source: "ui" | "tool"), for the visible log
  status: "idle" | "running";
}
```

Actions mirror the operations 1:1 (`setParameters`, `runSimulation`, `readMetrics`,
`saveScenario`, `compareScenarios`) plus UI conveniences (`loadScenarioIntoDraft`,
`deleteScenario`, `renameScenario`, `setLocks`, `setOwnerConstraints`,
`setRunConfig`, `resetToSample`, `selectScenario`, `toggleCompare`). The draft
**auto-simulates** (debounced ~150 ms) whenever its params change, so every panel
reflects the same result object. Persist `scenarios`, `baseline`, `draft`,
`compareIds`, `locks`, `ownerConstraints`, `runConfig` only; results are
recomputed on hydrate, and `compareIds` is sanitised against the restored
scenarios so a deleted candidate cannot come back as an unresolvable id.

## 8. Interface (Stage 3–4)

Design system: see `design-inspo.md` and `src/app/globals.css`. Cream canvas, white
cards with hairline ink borders, pill buttons, **marigold reserved for the one
primary action per surface** and for the "proposed" chart series; baseline series is
char/oat. **No blue, green or red** — express good/bad through form (arrows,
borders, weight, ▲▼ glyphs, hatching), never hue. Slab display type for headings,
DM Sans for UI, DM Mono (`.num`) for every figure.

Layout (desktop ≥ 1024px): top bar (wordmark, scenario switcher, run status, primary
CTA) → two-pane workspace: **left 5/12 = levers** (prices, hours, roster, prep,
locks, non-negotiables) and **right 7/12 = results** (headline metrics with baseline
deltas, WeekBoard café visualisation, comparison charts, trade-offs, violations).
Scenario library and assumptions live in a sheet/drawer and a bottom section. On
mobile everything stacks; the run/save actions stay reachable.

UX rules: sample café loads instantly with a one-paragraph orientation; every lever
shows current value, baseline value and a reset; changes preview live; the
consequential action (save / set baseline / delete) needs explicit confirmation
inline (never `window.confirm`); empty, loading and invalid states are designed;
keyboard accessible; numbers formatted via `src/lib/format.ts`.

## 9. Verification standard

Each stage ships only when: `npm run typecheck`, `npm run lint`, and `npm test`
pass; the stage's own acceptance checks pass; and any unsupported modelling choice is
recorded in `docs/DECISIONS.md` with the reason and effect. Stage 4 additionally
requires `npm run build` to succeed and a browser smoke test.
