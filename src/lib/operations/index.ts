/**
 * The five operations that will become WebMCP tools, plus the shared state they
 * act on. Import from here rather than from the individual files.
 */

export * from "./types";
export {
  BASELINE_SCENARIO_NAME,
  DEFAULT_OWNER_CONSTRAINTS,
  DEFAULT_RUN_CONFIG,
  createInitialState,
  isResultFresh,
  isScenarioParametersShape,
  knownScenarioIds,
  logActivity,
  parametersEqual,
  resolveScenario,
} from "./shared";
export type { ResolvedScenario, ScenarioKind } from "./shared";
export { setParameters } from "./setParameters";
export { runSimulation } from "./runSimulation";
export { readMetrics } from "./readMetrics";
export { saveScenario } from "./saveScenario";
export { compareScenarios } from "./compareScenarios";
