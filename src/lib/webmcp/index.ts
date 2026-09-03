/**
 * The WebMCP layer: the six tools, the validator behind their schemas, and the
 * registration that puts them on the page. Import from here.
 */

export { TOOL_DEFINITIONS, TOOL_NAMES, SUMMARY_METRIC_KEYS, findTool, isReadOnly } from "./tools";
export type {
  ToolDefinition,
  ToolError,
  ToolErrorCode,
  ToolFailure,
  ToolMetric,
  ToolOk,
  ToolResult,
  ToolStore,
  ToolStoreState,
} from "./tools";

export {
  findModelContext,
  isRegistered,
  registerWebMcpTools,
  resetRegistrationForTests,
} from "./register";
export type {
  LocalToolInfo,
  LocalToolRegistry,
  ModelContext,
  RegisterOptions,
  WebMcpHandle,
  WebMcpStatus,
} from "./register";

export { MULTIPLE_OF_TOLERANCE, formatErrors, onlyRangeErrors, validate } from "./validate";
export type { JsonSchema, ValidationError, ValidationOutcome } from "./validate";
