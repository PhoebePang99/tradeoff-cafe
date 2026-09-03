/**
 * The one shared store.
 *
 * Every panel of the interface reads from here and writes through here, so a
 * lever moved by a person and a parameter set by an agent land in exactly the
 * same place and every surface sees the same result object.
 *
 * The store owns no domain logic. Each action is a thin wrapper around the pure
 * operation of the same name in `src/lib/operations`: it supplies the clock, the
 * id generator and the `source` label, hands the current state to the operation,
 * and commits whatever comes back. That is what makes the five WebMCP tools and
 * the five buttons literally the same code path.
 *
 * Client-only: it touches `localStorage` and `setTimeout`. Never import it from
 * a server component.
 */

import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";

import { cloneParameters } from "@/lib/engine/aggregate";
import { listParameterPaths } from "@/lib/model/constraints";
import { PARAMETER_BOUNDS } from "@/lib/model/types";
import type {
  OwnerConstraints,
  ParameterPath,
  Scenario,
  ScenarioParameters,
} from "@/lib/model/types";
import {
  BASELINE_ID,
  DRAFT_ID,
  MAX_COMPARE_SCENARIOS,
  MAX_PENDING_APPROVALS,
  MAX_SCENARIO_NAME_LENGTH,
  compareScenarios as compareScenariosOp,
  createInitialState,
  isResultFresh,
  logActivity,
  parametersEqual,
  readMetrics as readMetricsOp,
  resolveScenario,
  runSimulation as runSimulationOp,
  saveScenario as saveScenarioOp,
  setParameters as setParametersOp,
} from "@/lib/operations";
import type {
  ActivitySource,
  AppState,
  PendingApproval,
  CompareScenariosData,
  CompareScenariosInput,
  OperationContext,
  OperationOutcome,
  OperationResult,
  ReadMetricsData,
  ReadMetricsInput,
  RunConfig,
  RunSimulationData,
  RunSimulationInput,
  SaveScenarioData,
  SaveScenarioInput,
  SetParametersData,
  SetParametersInput,
} from "@/lib/operations";
import { METRIC_LABELS } from "@/lib/model/types";
import { formatMetric } from "@/lib/format";
import {
  STORAGE_KEY,
  STORAGE_VERSION,
  clearPersistedState,
  createPersistStorage,
  pickPersistedState,
  sanitisePersistedState,
} from "./persistence";
import type { PersistedAppState } from "./persistence";

/** How long the draft is left alone before it re-simulates itself. */
export const AUTO_SIMULATE_DELAY_MS = 150;

/* ------------------------------------------------------------------ *
 * Context
 * ------------------------------------------------------------------ */

let idCounter = 0;

/** Short, sortable, collision-free within a session. */
function nextId(): string {
  idCounter += 1;
  return `sc_${Date.now().toString(36)}_${idCounter.toString(36)}`;
}

function makeContext(source: ActivitySource = "ui"): OperationContext {
  return { now: new Date().toISOString(), idGen: nextId, source };
}

function failure<T>(
  code: "INVALID_INPUT" | "NOT_FOUND" | "CONFLICT",
  message: string,
  details?: unknown,
): OperationResult<T> {
  return { ok: false, error: details === undefined ? { code, message } : { code, message, details } };
}

/* ------------------------------------------------------------------ *
 * Store shape
 * ------------------------------------------------------------------ */

export interface AppStoreActions {
  /* The five future WebMCP tools, 1:1. */
  setParameters(input: SetParametersInput, source?: ActivitySource): OperationResult<SetParametersData>;
  runSimulation(input?: RunSimulationInput, source?: ActivitySource): OperationResult<RunSimulationData>;
  readMetrics(input?: ReadMetricsInput, source?: ActivitySource): OperationResult<ReadMetricsData>;
  saveScenario(input: SaveScenarioInput, source?: ActivitySource): OperationResult<SaveScenarioData>;
  compareScenarios(
    input: CompareScenariosInput,
    source?: ActivitySource,
  ): OperationResult<CompareScenariosData>;

  /* Interface conveniences. */
  loadScenarioIntoDraft(
    scenarioId: string,
    source?: ActivitySource,
  ): OperationResult<{ scenarioId: string; params: ScenarioParameters }>;
  deleteScenario(scenarioId: string, source?: ActivitySource): OperationResult<{ scenarioId: string }>;
  renameScenario(
    scenarioId: string,
    name: string,
    source?: ActivitySource,
  ): OperationResult<{ scenario: Scenario }>;
  setLocks(locks: ParameterPath[], source?: ActivitySource): OperationResult<{ locks: ParameterPath[] }>;
  setOwnerConstraints(
    constraints: OwnerConstraints,
    source?: ActivitySource,
  ): OperationResult<{ ownerConstraints: OwnerConstraints }>;
  setRunConfig(config: Partial<RunConfig>, source?: ActivitySource): OperationResult<{ runConfig: RunConfig }>;
  resetToSample(source?: ActivitySource): void;

  /* Owner approvals: what an agent may ask for but not do. */
  requestApproval(
    input: { scenarioId: string; kind?: "set_baseline" },
    source?: ActivitySource,
  ): OperationResult<{ approval: PendingApproval }>;
  approveRequest(approvalId: string): OperationResult<SaveScenarioData>;
  declineRequest(approvalId: string): OperationResult<{ approvalId: string }>;

  selectScenario(scenarioId: string | null): void;
  toggleCompare(scenarioId: string, source?: ActivitySource): void;
}

export type AppStore = AppState & {
  /** False until `hydrateAppStore()` has read localStorage. */
  hydrated: boolean;
} & AppStoreActions;

/* ------------------------------------------------------------------ *
 * Locks
 * ------------------------------------------------------------------ */

const LEAF_PATHS = listParameterPaths();

/** A lock may sit on a leaf or on any prefix above one, e.g. "hours.saturday". */
function isLockablePath(path: string): boolean {
  return LEAF_PATHS.some((leaf) => leaf === path || leaf.startsWith(`${path}.`));
}

/* ------------------------------------------------------------------ *
 * The store
 * ------------------------------------------------------------------ */

export const useAppStore = create<AppStore>()(
  persist(
    (set, get) => {
      /**
       * Every write goes through here: one operation call, one commit. Actions
       * that run the engine flip `status` so the interface can show it, even
       * though the run is synchronous.
       */
      const commit = <I, T>(
        operation: (state: AppState, input: I, ctx: OperationContext) => OperationOutcome<T>,
        input: I,
        source: ActivitySource | undefined,
        simulating = false,
      ): OperationResult<T> => {
        if (simulating) set({ status: "running" });
        const outcome = operation(get(), input, makeContext(source));
        set({ ...outcome.state, status: "idle" });
        return outcome.result;
      };

      /** A state-changing convenience that has no operation of its own. */
      const record = (
        next: Partial<AppState>,
        source: ActivitySource | undefined,
        operation: Parameters<typeof logActivity>[2],
        summary: string,
        scenarioId?: string,
        details?: readonly string[],
      ): void => {
        const state = get();
        const merged = { ...state, ...next };
        set({
          ...next,
          activity: logActivity(merged, makeContext(source), operation, summary, scenarioId, details),
        });
      };

      return {
        ...createInitialState(new Date().toISOString()),
        hydrated: false,

        setParameters: (input, source) => {
          const result = commit(setParametersOp, input, source);
          if (result.ok && result.data.applied.length > 0) scheduleAutoSimulate();
          return result;
        },

        runSimulation: (input = {}, source) => commit(runSimulationOp, input, source, true),

        readMetrics: (input = {}, source) => {
          const result = commit(readMetricsOp, input, source, true);
          // A person's reads are invisible plumbing; an agent's reads are part of
          // the story the owner is watching, so those are logged.
          if (source === "tool" && result.ok) {
            record(
              {},
              source,
              "readMetrics",
              `Read ${result.data.detail} metrics for ${result.data.name}.`,
              result.data.scenarioId,
              // The ledger says what the agent was told, not just that it asked:
              // the two figures every decision here turns on.
              [
                `${METRIC_LABELS.operatingProfit.label} → ${formatMetric(result.data.summary.operatingProfit, METRIC_LABELS.operatingProfit)}`,
                `${METRIC_LABELS.avgWaitMinutes.label} → ${formatMetric(result.data.summary.avgWaitMinutes, METRIC_LABELS.avgWaitMinutes)}`,
              ],
            );
          }
          return result;
        },

        saveScenario: (input, source) => commit(saveScenarioOp, input, source),

        compareScenarios: (input, source) => {
          const result = commit(compareScenariosOp, input, source, true);
          if (source === "tool" && result.ok) {
            record(
              {},
              source,
              "compareScenarios",
              `Compared ${result.data.candidates.length} scenarios against ${result.data.reference.name}.`,
              result.data.reference.scenarioId,
              result.data.candidates.map((candidate) => candidate.name),
            );
          }
          return result;
        },

        loadScenarioIntoDraft: (scenarioId, source) => {
          const state = get();
          const scenario = resolveScenario(state, scenarioId);
          if (!scenario || scenario.id === DRAFT_ID) {
            return failure("NOT_FOUND", `No scenario with id "${scenarioId}" to load.`);
          }
          const existing = state.results[scenario.id];
          const results = isResultFresh(existing, scenario.params)
            ? { ...state.results, [DRAFT_ID]: { ...existing, scenarioId: DRAFT_ID } }
            : (() => {
                const next = { ...state.results };
                delete next[DRAFT_ID];
                return next;
              })();

          record(
            {
              draft: { params: scenario.params, sourceScenarioId: scenario.id, dirty: false },
              results,
              selectedScenarioId: null,
            },
            source,
            "loadScenarioIntoDraft",
            `Loaded "${scenario.name}" into the working draft.`,
            scenario.id,
          );
          scheduleAutoSimulate();
          return { ok: true, data: { scenarioId: scenario.id, params: scenario.params } };
        },

        deleteScenario: (scenarioId, source) => {
          const state = get();
          if (scenarioId === BASELINE_ID || scenarioId === DRAFT_ID) {
            return failure(
              "CONFLICT",
              "The baseline and the working draft cannot be deleted; save over them instead.",
            );
          }
          const scenario = state.scenarios.find((candidate) => candidate.id === scenarioId);
          if (!scenario) return failure("NOT_FOUND", `No scenario with id "${scenarioId}".`);

          const results = { ...state.results };
          delete results[scenarioId];

          record(
            {
              scenarios: state.scenarios.filter((candidate) => candidate.id !== scenarioId),
              results,
              compareIds: state.compareIds.filter((id) => id !== scenarioId),
              selectedScenarioId:
                state.selectedScenarioId === scenarioId ? null : state.selectedScenarioId,
              draft:
                state.draft.sourceScenarioId === scenarioId
                  ? { ...state.draft, sourceScenarioId: null }
                  : state.draft,
            },
            source,
            "deleteScenario",
            `Deleted scenario "${scenario.name}".`,
            scenarioId,
          );
          return { ok: true, data: { scenarioId } };
        },

        renameScenario: (scenarioId, name, source) => {
          const state = get();
          const trimmed = typeof name === "string" ? name.trim() : "";
          if (trimmed.length === 0) return failure("INVALID_INPUT", "A scenario needs a name.");
          if (trimmed.length > MAX_SCENARIO_NAME_LENGTH) {
            return failure(
              "INVALID_INPUT",
              `A scenario name may be at most ${MAX_SCENARIO_NAME_LENGTH} characters.`,
            );
          }
          const now = new Date().toISOString();

          if (scenarioId === BASELINE_ID) {
            const scenario: Scenario = { ...state.baseline, name: trimmed, updatedAt: now };
            record({ baseline: scenario }, source, "renameScenario", `Baseline renamed to "${trimmed}".`, scenarioId);
            return { ok: true, data: { scenario } };
          }

          const existing = state.scenarios.find((candidate) => candidate.id === scenarioId);
          if (!existing) return failure("NOT_FOUND", `No scenario with id "${scenarioId}".`);
          const scenario: Scenario = { ...existing, name: trimmed, updatedAt: now };
          record(
            {
              scenarios: state.scenarios.map((candidate) =>
                candidate.id === scenarioId ? scenario : candidate,
              ),
            },
            source,
            "renameScenario",
            `Scenario renamed to "${trimmed}".`,
            scenarioId,
          );
          return { ok: true, data: { scenario } };
        },

        setLocks: (locks, source) => {
          if (!Array.isArray(locks) || locks.some((lock) => typeof lock !== "string")) {
            return failure("INVALID_INPUT", "`locks` must be an array of parameter paths.");
          }
          const unknown = locks.filter((lock) => !isLockablePath(lock));
          if (unknown.length > 0) {
            return failure(
              "INVALID_INPUT",
              `These are not parameter paths: ${unknown.join(", ")}.`,
              { unknown },
            );
          }
          const unique = [...new Set(locks)].sort();
          record(
            { locks: unique },
            source,
            "setLocks",
            unique.length === 0
              ? "All parameters unlocked."
              : `${unique.length} parameter${unique.length === 1 ? "" : " group"}s locked.`,
          );
          return { ok: true, data: { locks: unique } };
        },

        setOwnerConstraints: (constraints, source) => {
          // Violations are computed at run time and stored inside each result, so
          // changing the owner's limits makes every stored result stale.
          record(
            { ownerConstraints: { ...constraints }, results: {} },
            source,
            "setOwnerConstraints",
            "Non-negotiables updated; every scenario re-checked against them.",
          );
          scheduleAutoSimulate();
          return { ok: true, data: { ownerConstraints: { ...constraints } } };
        },

        setRunConfig: (config, source) => {
          const state = get();
          const bounds = PARAMETER_BOUNDS.runs;
          const runs =
            config.runs === undefined || !Number.isFinite(config.runs)
              ? state.runConfig.runs
              : Math.min(bounds.max, Math.max(bounds.min, Math.round(config.runs)));
          const seed =
            config.seed === undefined || !Number.isFinite(config.seed)
              ? state.runConfig.seed
              : Math.trunc(config.seed);
          const runConfig: RunConfig = { runs, seed };

          // Results carry the run count and seed that made them; mixing two
          // settings across a comparison would not be an honest comparison.
          record(
            { runConfig, results: {} },
            source,
            "setRunConfig",
            `Now running ${runs} seeded week${runs === 1 ? "" : "s"} from seed ${seed}.`,
          );
          scheduleAutoSimulate();
          return { ok: true, data: { runConfig } };
        },

        resetToSample: (source) => {
          clearPersistedState();
          const fresh = createInitialState(new Date().toISOString());
          set({
            ...fresh,
            hydrated: true,
            activity: logActivity(fresh, makeContext(source), "resetToSample", "Reset to the sample café."),
          });
          scheduleAutoSimulate();
        },

        /* ---------------------------------------------------------- *
         * Owner approvals
         * ---------------------------------------------------------- */

        /**
         * An agent's request to promote a scenario to the baseline. It queues
         * the request and changes nothing else: the week every other number is
         * measured against is the owner's to move.
         */
        requestApproval: (input, source = "tool") => {
          const state = get();
          const scenarioId = typeof input?.scenarioId === "string" ? input.scenarioId : "";
          if (scenarioId === BASELINE_ID) {
            return failure("CONFLICT", "That scenario is already the baseline.");
          }
          const scenario = state.scenarios.find((candidate) => candidate.id === scenarioId);
          if (!scenario) {
            return failure(
              "NOT_FOUND",
              `No saved scenario with id "${scenarioId}" to propose as the baseline.`,
              { scenarioId, savedScenarioIds: state.scenarios.map((candidate) => candidate.id) },
            );
          }
          const existing = state.pendingApprovals.find(
            (approval) => approval.kind === "set_baseline" && approval.scenarioId === scenarioId,
          );
          // Asking twice for the same promotion is the same request, not two —
          // but only while it is the same week. Once the candidate has moved,
          // the old card describes something the agent no longer means, so it is
          // replaced by a fresh request the owner sees anew.
          if (
            existing &&
            existing.scenarioName === scenario.name &&
            parametersEqual(existing.params, scenario.params)
          ) {
            return { ok: true, data: { approval: existing } };
          }

          const approval: PendingApproval = {
            id: nextId(),
            kind: "set_baseline",
            scenarioId: scenario.id,
            scenarioName: scenario.name,
            // Pinned here, on purpose: this is what Approve will promote.
            params: cloneParameters(scenario.params),
            ...(scenario.notes === undefined ? {} : { notes: scenario.notes }),
            requestedAt: new Date().toISOString(),
            source: source ?? "tool",
          };
          const queued = [
            ...state.pendingApprovals.filter((entry) => entry.id !== existing?.id),
            approval,
          ];
          // Only the newest few questions stay on screen. An agent that asks ten
          // times has not given the owner ten decisions to make, and a wall of
          // dashed cards above the headline numbers is how a real one gets
          // missed. Retiring is not declining, so it is written into the ledger
          // where the owner can see what they were spared.
          const retired = queued.slice(0, Math.max(0, queued.length - MAX_PENDING_APPROVALS));
          const pendingApprovals = queued.slice(-MAX_PENDING_APPROVALS);

          if (retired.length > 0) {
            record(
              { pendingApprovals },
              source,
              "requestApproval",
              `${retired.length} older request${retired.length === 1 ? "" : "s"} retired unanswered; only the newest ${MAX_PENDING_APPROVALS} stay on screen.`,
              retired[0].scenarioId,
              retired.map(
                (entry) => `Retired: the request to make "${entry.scenarioName}" the baseline.`,
              ),
            );
          }
          record(
            { pendingApprovals },
            source,
            "requestApproval",
            `An agent asked to make "${scenario.name}" the baseline. Waiting for your answer.`,
            scenario.id,
          );
          return { ok: true, data: { approval } };
        },

        /**
         * The owner says yes. The promotion then runs through exactly the path
         * their own "Set as baseline" button uses — same operation, same
         * activity entry — and is attributed to them, because it is their
         * decision and not the agent's.
         *
         * What gets promoted is the week pinned on the request, never whatever
         * the candidate happens to hold at the moment of the click: an agent
         * that rewrites its own candidate between the ask and the answer — by
         * accident, iterating, or otherwise — cannot turn the owner's yes into
         * consent for a week they were never shown. If the candidate has moved,
         * it keeps its new content and stays in the library; only the week on
         * the card becomes the baseline, and the ledger says so.
         */
        approveRequest: (approvalId) => {
          const state = get();
          const approval = state.pendingApprovals.find((entry) => entry.id === approvalId);
          if (!approval) {
            return failure("NOT_FOUND", `No pending approval with id "${approvalId}".`);
          }
          const remaining = state.pendingApprovals.filter((entry) => entry.id !== approvalId);
          const scenario = state.scenarios.find((candidate) => candidate.id === approval.scenarioId);
          if (!scenario) {
            // The candidate was deleted while the request sat there; drop it
            // rather than leaving a button that cannot do anything.
            set({ pendingApprovals: remaining });
            return failure(
              "NOT_FOUND",
              `"${approval.scenarioName}" no longer exists, so it cannot become the baseline.`,
            );
          }

          // Has the candidate been rewritten since the owner was asked?
          const moved =
            scenario.name !== approval.scenarioName ||
            !parametersEqual(scenario.params, approval.params);

          const ctx = makeContext("ui");
          const outcome = saveScenarioOp(
            state,
            {
              name: approval.scenarioName,
              ...(approval.notes === undefined ? {} : { notes: approval.notes }),
              fromScenarioId: approval.scenarioId,
              // Untouched candidate: promote it as it stands, which also consumes
              // it out of the library. Moved candidate: promote the pinned week
              // instead and leave the changed card where the agent left it.
              ...(moved ? { params: approval.params } : {}),
              setAsBaseline: true,
            },
            ctx,
          );
          if (!outcome.result.ok) return outcome.result;

          const next: AppState = { ...outcome.state, pendingApprovals: remaining };
          set({
            ...next,
            activity: logActivity(
              next,
              makeContext("ui"),
              "approveRequest",
              `Owner approved the agent's request: "${approval.scenarioName}" is now the baseline.`,
              BASELINE_ID,
              moved
                ? [
                    `The agent changed "${approval.scenarioName}" after asking; the week you were shown was promoted, not the later edit.`,
                    `The changed candidate is still in your library as "${scenario.name}".`,
                  ]
                : undefined,
            ),
            status: "idle",
          });
          scheduleAutoSimulate();
          if (!moved) return outcome.result;
          return {
            ...outcome.result,
            warnings: [
              ...(outcome.result.warnings ?? []),
              `"${approval.scenarioName}" was changed after the owner was asked about it. The week they were shown became the baseline; the changed candidate was left alone.`,
            ],
          };
        },

        declineRequest: (approvalId) => {
          const state = get();
          const approval = state.pendingApprovals.find((entry) => entry.id === approvalId);
          if (!approval) {
            return failure("NOT_FOUND", `No pending approval with id "${approvalId}".`);
          }
          record(
            { pendingApprovals: state.pendingApprovals.filter((entry) => entry.id !== approvalId) },
            "ui",
            "declineRequest",
            `Owner declined the agent's request to make "${approval.scenarioName}" the baseline.`,
            approval.scenarioId,
          );
          return { ok: true, data: { approvalId } };
        },

        // Writes no activity entry, and is the one convenience that is not an
        // `OperationName`: it moves nothing in the café and no surface calls it
        // yet — the scenario switcher deliberately *loads* a scenario instead,
        // so what the levers edit and what the results describe cannot drift.
        selectScenario: (scenarioId) => {
          const state = get();
          if (scenarioId !== null && !resolveScenario(state, scenarioId)) return;
          set({ selectedScenarioId: scenarioId });
          scheduleAutoSimulate();
        },

        toggleCompare: (scenarioId, source) => {
          const state = get();
          const scenario = resolveScenario(state, scenarioId);
          if (!scenario) return;
          const present = state.compareIds.includes(scenarioId);
          const compareIds = present
            ? state.compareIds.filter((id) => id !== scenarioId)
            : [...state.compareIds, scenarioId].slice(-MAX_COMPARE_SCENARIOS);

          // The comparison charts and the table redraw off this, so it is a
          // state change the owner (or an agent) should be able to find later.
          record(
            { compareIds },
            source,
            "toggleCompare",
            present
              ? `Removed "${scenario.name}" from the comparison.`
              : `Now comparing "${scenario.name}" against your current week.`,
            scenarioId,
          );
          scheduleAutoSimulate();
        },
      };
    },
    {
      name: STORAGE_KEY,
      storage: createJSONStorage<PersistedAppState>(() => createPersistStorage()),
      partialize: (state) => pickPersistedState(state),
      version: STORAGE_VERSION,
      // An unrecognised version is not migrated field by field: the sample café
      // is one keystroke away, and a half-understood old shape is worse than a
      // clean start.
      migrate: (persisted, version) =>
        version === STORAGE_VERSION
          ? sanitisePersistedState(persisted, pickPersistedState(createInitialState(new Date().toISOString())))
          : pickPersistedState(createInitialState(new Date().toISOString())),
      merge: (persisted, current) => ({
        ...current,
        ...sanitisePersistedState(persisted, pickPersistedState(current)),
      }),
      // The shell calls `hydrateAppStore()` in an effect instead, so the server
      // and the first client render agree.
      skipHydration: true,
    },
  ),
);

/* ------------------------------------------------------------------ *
 * Auto-simulation
 * ------------------------------------------------------------------ */

let autoSimulateTimer: ReturnType<typeof setTimeout> | null = null;

/**
 * Keeps the draft's result in step with the draft's parameters without asking
 * anybody to press "run". Debounced, because dragging a stepper fires a dozen
 * changes a second and each run is twenty simulated weeks.
 */
export function scheduleAutoSimulate(delayMs = AUTO_SIMULATE_DELAY_MS): void {
  if (typeof window === "undefined") return; // never on the server
  if (autoSimulateTimer !== null) clearTimeout(autoSimulateTimer);
  autoSimulateTimer = setTimeout(() => {
    autoSimulateTimer = null;
    simulateNow();
  }, delayMs);
}

/**
 * Brings the results every panel reads up to date: the draft, the baseline it is
 * measured against, and whichever scenario is being shown as "proposed".
 *
 * `readMetrics` is the operation used because it recomputes only what is stale
 * and — unlike `runSimulation` — writes nothing to the activity log; an
 * automatic refresh is not something the owner did.
 */
export function simulateNow(): void {
  const api = useAppStore;
  api.setState({ status: "running" });

  const ctx = makeContext("ui");
  let state: AppState = api.getState();

  // Everything a panel can currently be looking at. The saved scenarios and the
  // comparison set are in the list because the library cards and the comparison
  // charts read `results[id]` directly; without them each of those surfaces
  // re-simulated the same week on every keystroke and threw the answer away.
  // `readMetrics` recomputes only what is stale, so a scenario whose parameters
  // have not moved costs nothing after its first run.
  const targets = [
    DRAFT_ID,
    BASELINE_ID,
    state.selectedScenarioId,
    ...state.compareIds,
    ...state.scenarios.map((scenario) => scenario.id),
  ];

  const seen = new Set<string>();
  for (const scenarioId of targets) {
    if (scenarioId === null || seen.has(scenarioId)) continue;
    seen.add(scenarioId);
    state = readMetricsOp(state, { scenarioId }, ctx).state;
  }

  api.setState({ ...state, status: "idle" });
}

/* ------------------------------------------------------------------ *
 * Hydration
 * ------------------------------------------------------------------ */

let hydration: Promise<void> | null = null;

/**
 * Called once by the client shell. Reads localStorage, then makes sure the
 * baseline and the draft both have results before the first paint of numbers.
 *
 * Idempotent: React's development double-effect must not run the whole thing
 * twice.
 */
export function hydrateAppStore(): Promise<void> {
  if (typeof window === "undefined") return Promise.resolve();
  if (hydration) return hydration;

  hydration = Promise.resolve(useAppStore.persist.rehydrate())
    .catch(() => {
      // A corrupt entry has already been ignored by `merge`; carry on with the
      // sample café rather than showing the owner an error they cannot act on.
    })
    .then(() => {
      useAppStore.setState({ hydrated: true });
      simulateNow();
    });

  return hydration;
}

/** True once localStorage has been read; lets the UI hold a loading state. */
export function useHydrated(): boolean {
  return useAppStore((state) => state.hydrated);
}
