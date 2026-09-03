/**
 * The five future WebMCP tools, typed.
 *
 * Everything here is pure TypeScript: the operations are ordinary functions of
 * `(state, input, ctx) → { state, result }`, so the store can wrap them, a test
 * can call them, and a WebMCP `registerTool` handler can call them later without
 * any of the three knowing about the others.
 *
 * The shared `AppState` lives here rather than in `src/store` so that the
 * operations never import the store. The store imports this file, not the other
 * way round.
 */

import type {
  CafeProfile,
  CellMetrics,
  ConstraintViolation,
  DeepPartial,
  MetricDelta,
  MetricKey,
  MetricsSummary,
  OwnerConstraints,
  ParameterPath,
  Scenario,
  ScenarioParameters,
  SimulationResult,
} from "../model/types";

/* ------------------------------------------------------------------ *
 * Shared application state
 * ------------------------------------------------------------------ */

/** Bumped only when the persisted shape changes; `persistence.ts` mirrors it. */
export const APP_STATE_VERSION = 1;

/** The reserved id of the owner's current operation. */
export const BASELINE_ID = "baseline";

/** The reserved id of the unsaved working scenario. */
export const DRAFT_ID = "draft";

/** How many activity entries the visible log keeps. */
export const ACTIVITY_LIMIT = 50;

export type ActivitySource = "ui" | "tool";

/**
 * Names used both for the activity log and for the future tool registry. The
 * first five are the WebMCP operations; the rest are store-level conveniences
 * that still change state and therefore still belong in the visible log.
 *
 * `selectScenario` is deliberately not among them: it only points the results
 * pane at a different scenario, changes nothing about the café, and no surface
 * calls it — the scenario switcher loads a scenario into the draft instead.
 */
export type OperationName =
  | "setParameters"
  | "runSimulation"
  | "readMetrics"
  | "saveScenario"
  | "compareScenarios"
  | "loadScenarioIntoDraft"
  | "deleteScenario"
  | "renameScenario"
  | "setLocks"
  | "setOwnerConstraints"
  | "setRunConfig"
  | "resetToSample"
  | "toggleCompare"
  | "requestApproval"
  | "approveRequest"
  | "declineRequest";

/** One line of the visible log: who did what, to which scenario, when. */
export interface ActivityEntry {
  id: string;
  at: string; // ISO
  source: ActivitySource;
  operation: OperationName;
  summary: string;
  scenarioId?: string;
  /**
   * The individual changes behind the summary, already in the owner's words and
   * units — "Coffee price → $5.60". Present when an operation can name them;
   * capped so one enormous patch cannot fill the log.
   */
  details?: string[];
}

/** How many per-change lines an activity entry carries at most. */
export const ACTIVITY_DETAIL_LIMIT = 8;

export interface DraftState {
  params: ScenarioParameters;
  /** Which saved scenario the draft was loaded from; null once it is orphaned. */
  sourceScenarioId: string | null;
  dirty: boolean;
}

export interface RunConfig {
  runs: number;
  seed: number;
}

/**
 * What an agent may ask for but not do.
 *
 * Promoting a scenario to the baseline rewrites the week every other number on
 * the page is measured against, so a tool call can only *queue* it: the owner
 * sees the request above their headline numbers and presses Approve or Decline.
 * Deliberately not persisted — an approval the owner never answered should not
 * be waiting for them tomorrow.
 */
export type ApprovalKind = "set_baseline";

/**
 * How many unanswered requests may wait at once.
 *
 * A queue is a decision the owner has to make, not a backlog to be buried in:
 * an agent that asks fifteen times must not push fifteen dashed cards above
 * the numbers. The newest few stay, the older ones are retired — and the ledger
 * says so, because a request that quietly vanished would be worse than one that
 * was declined.
 */
export const MAX_PENDING_APPROVALS = 3;

export interface PendingApproval {
  id: string;
  kind: ApprovalKind;
  /** The saved candidate that would become the baseline. */
  scenarioId: string;
  /** The candidate's name *as it was asked about*, not as it stands now. */
  scenarioName: string;
  /**
   * The week the request is actually about, frozen at the moment of asking.
   *
   * The owner answers a card, not an id: an agent that rewrites its own
   * candidate after asking must not change what that card promotes. So the
   * parameters travel with the request and it is these that are promoted —
   * see `approveRequest` in `src/store/appStore.ts`.
   */
  params: ScenarioParameters;
  /** The candidate's notes at request time, for the same reason. */
  notes?: string;
  requestedAt: string; // ISO
  /** Who asked. Only "tool" requests are ever queued today. */
  source: ActivitySource;
}

export interface AppState {
  version: number;
  cafe: CafeProfile;
  baseline: Scenario; // id "baseline", isBaseline true
  scenarios: Scenario[]; // saved candidates; never contains the baseline
  draft: DraftState;
  /** Keyed by "draft" | "baseline" | scenario id. Deleted when stale. */
  results: Record<string, SimulationResult>;
  locks: ParameterPath[];
  ownerConstraints: OwnerConstraints;
  runConfig: RunConfig;
  /** Scenario shown as "proposed"; null means the draft. */
  selectedScenarioId: string | null;
  compareIds: string[];
  activity: ActivityEntry[];
  /** Agent requests awaiting the owner's word. Never persisted; a reload clears them. */
  pendingApprovals: PendingApproval[];
  status: "idle" | "running";
}

/* ------------------------------------------------------------------ *
 * Operation plumbing
 * ------------------------------------------------------------------ */

export type OperationErrorCode =
  | "INVALID_INPUT"
  | "LOCKED_PARAMETER"
  | "OUT_OF_BOUNDS"
  | "NOT_FOUND"
  | "CONSTRAINT_VIOLATION"
  | "CONFLICT";

export interface OperationError {
  code: OperationErrorCode;
  message: string;
  details?: unknown;
}

export type OperationResult<T> =
  | { ok: true; data: T; warnings?: string[] }
  | { ok: false; error: OperationError };

/** What an operation returns: the next state, and the structured answer. */
export interface OperationOutcome<T> {
  state: AppState;
  result: OperationResult<T>;
}

/**
 * Injected rather than read from the environment so every operation is
 * deterministic: the same state and input always produce the same result.
 * `source` labels the activity entry the operation writes.
 */
export interface OperationContext {
  now: string; // ISO
  idGen: () => string;
  source?: ActivitySource;
}

/* ------------------------------------------------------------------ *
 * setParameters
 * ------------------------------------------------------------------ */

export interface SetParametersInput {
  /** "draft" (default), "baseline", or a saved scenario id. */
  scenarioId?: string;
  patch: DeepPartial<ScenarioParameters>;
}

/** Why one leaf of a patch did not land. Deliberately readable by an agent. */
export interface RejectedParameter {
  path: ParameterPath;
  reason: string;
  code: OperationErrorCode;
  /** What was asked for, when it was a value the model could interpret. */
  requested?: number | boolean;
  /** The value that is still in force. */
  current?: number | boolean;
}

export interface SetParametersData {
  scenarioId: string;
  applied: ParameterPath[];
  rejected: RejectedParameter[];
  params: ScenarioParameters;
}

/* ------------------------------------------------------------------ *
 * runSimulation
 * ------------------------------------------------------------------ */

export interface RunSimulationInput {
  scenarioId?: string;
  /** 1–200; clamped with a warning. */
  runs?: number;
  seed?: number;
}

export interface RunSimulationData {
  scenarioId: string;
  name: string;
  summary: MetricsSummary;
  violations: ConstraintViolation[];
  runs: number;
  seed: number;
  computedAt: string;
}

/* ------------------------------------------------------------------ *
 * readMetrics
 * ------------------------------------------------------------------ */

export type MetricsDetail = "summary" | "cells" | "full";

export interface ReadMetricsInput {
  scenarioId?: string;
  detail?: MetricsDetail;
}

export interface ReadMetricsData {
  scenarioId: string;
  name: string;
  detail: MetricsDetail;
  summary: MetricsSummary;
  violations: ConstraintViolation[];
  runs: number;
  seed: number;
  computedAt: string;
  /** Present for detail "cells" and "full". */
  meanCells?: CellMetrics[];
  /** Present for detail "full" only. */
  result?: SimulationResult;
}

/* ------------------------------------------------------------------ *
 * saveScenario
 * ------------------------------------------------------------------ */

export const MAX_SCENARIO_NAME_LENGTH = 60;

export interface SaveScenarioInput {
  name: string;
  notes?: string;
  /** "draft" (default), "baseline", or a saved scenario id. */
  fromScenarioId?: string;
  /**
   * Parameters to save directly, instead of copying them from
   * `fromScenarioId`. This is how an import creates a scenario without first
   * writing through — and disturbing — the owner's working draft. Bounds are
   * clamped on the way in; a malformed object is refused.
   */
  params?: ScenarioParameters;
  /** Promote these parameters to the owner's current operation. */
  setAsBaseline?: boolean;
  /** Update an existing scenario in place instead of creating one. */
  overwriteId?: string;
}

export interface SaveScenarioData {
  scenario: Scenario;
  /** The id whose contents were replaced, when this was not a new scenario. */
  replacedId?: string;
  /**
   * The saved candidate that became the baseline and was therefore removed from
   * the library. Absent when the baseline was written from the draft or from
   * supplied parameters, which leave the library alone.
   */
  promotedFromScenarioId?: string;
  /**
   * The candidate the outgoing baseline became — "<its name> (previous)" —
   * so a promotion can be undone. Absent when the old baseline described the
   * same week as the new one and there was nothing to keep.
   */
  keptPreviousBaselineId?: string;
}

/* ------------------------------------------------------------------ *
 * compareScenarios
 * ------------------------------------------------------------------ */

export const MIN_COMPARE_SCENARIOS = 2;
export const MAX_COMPARE_SCENARIOS = 6;

export interface CompareScenariosInput {
  /** 2–6 ids; may include "draft" and "baseline". */
  scenarioIds: string[];
  /** Reference to measure against; defaults to "baseline". */
  against?: string;
  /** Metrics to report deltas for; defaults to the headline set. */
  metrics?: MetricKey[];
}

export interface ComparisonReference {
  scenarioId: string;
  name: string;
  summary: MetricsSummary;
  violations: ConstraintViolation[];
}

export interface ComparisonCandidate {
  scenarioId: string;
  name: string;
  summary: MetricsSummary;
  deltas: MetricDelta[];
  violations: ConstraintViolation[];
  tradeoffs: string[];
  /**
   * True when nothing hard is broken and none of the owner's own limits are
   * breached. Award warnings (minimum engagement) are reported but do not
   * disqualify a candidate — see `compareScenarios.ts`.
   */
  satisfiesConstraints: boolean;
}

export interface CompareScenariosData {
  reference: ComparisonReference;
  candidates: ComparisonCandidate[];
  recommendation?: string;
  runs: number;
  seed: number;
}
