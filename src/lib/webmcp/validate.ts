/**
 * A dependency-free validator for the slice of JSON Schema the tool registry
 * actually uses.
 *
 * Why not a library: the tool schemas are shipped to the browser and executed on
 * every agent call, and the only keywords they use are the ones below. Bringing
 * a general-purpose validator into the bundle to check `minimum` and
 * `multipleOf` would be a dependency the product cannot explain. What it *does*
 * need is to be right, so `validate.test.ts` runs every schema and a matrix of
 * good and bad inputs through both this and `ajv` and asserts the two agree —
 * ajv being a test dependency only.
 *
 * Supported keywords: `type` (string, number, integer, boolean, object, array,
 * null), `properties`, `required`, `additionalProperties: false`, `enum`,
 * `minimum`, `maximum`, `multipleOf`, `minLength`, `maxLength`, `minItems`,
 * `maxItems` and `items`, nested to any depth. Anything else in a schema is
 * documentation (`description`, `title`, `default`) and is ignored here, which
 * is exactly what ajv does with `strict: false`.
 *
 * Errors carry the offending keyword as well as a sentence, because
 * `set_parameters` treats a value that is merely out of range differently from
 * one that is the wrong shape: the first is forwarded to the operation so it can
 * refuse that one leaf and apply the rest, the second is refused outright.
 */

/* ------------------------------------------------------------------ *
 * Schema shape
 * ------------------------------------------------------------------ */

export type JsonSchemaType = "object" | "array" | "string" | "number" | "integer" | "boolean" | "null";

export interface JsonSchema {
  type?: JsonSchemaType;
  title?: string;
  description?: string;
  properties?: Record<string, JsonSchema>;
  required?: readonly string[];
  additionalProperties?: false;
  items?: JsonSchema;
  enum?: readonly (string | number | boolean)[];
  minimum?: number;
  maximum?: number;
  multipleOf?: number;
  minLength?: number;
  maxLength?: number;
  minItems?: number;
  maxItems?: number;
  default?: unknown;
  examples?: readonly unknown[];
}

/** The keywords whose failure means "the value is out of range", not "malformed". */
export type ValidationKeyword =
  | "type"
  | "required"
  | "additionalProperties"
  | "enum"
  | "minimum"
  | "maximum"
  | "multipleOf"
  | "minLength"
  | "maxLength"
  | "minItems"
  | "maxItems";

export interface ValidationError {
  /** JSON-pointer-ish path in the input, e.g. `patch.prices.coffee`; "" is the root. */
  path: string;
  message: string;
  keyword: ValidationKeyword;
}

export interface ValidationOutcome {
  valid: boolean;
  errors: ValidationError[];
}

/**
 * `multipleOf` on decimals cannot be done with `%`: 5.6 / 0.1 is
 * 55.99999999999999 in binary floating point, so an honest coffee price would be
 * refused for falling between 10-cent steps. The quotient is rounded and
 * compared within this tolerance instead — the same thing ajv does when it is
 * given `multipleOfPrecision`, which is how the two are kept in agreement.
 */
export const MULTIPLE_OF_TOLERANCE = 1e-6;

/* ------------------------------------------------------------------ *
 * Value shapes
 * ------------------------------------------------------------------ */

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function typeNameOf(value: unknown): string {
  if (value === null) return "null";
  if (Array.isArray(value)) return "array";
  return typeof value;
}

function matchesType(value: unknown, type: JsonSchemaType): boolean {
  switch (type) {
    case "object":
      return isPlainObject(value);
    case "array":
      return Array.isArray(value);
    case "string":
      return typeof value === "string";
    case "boolean":
      return typeof value === "boolean";
    case "null":
      return value === null;
    case "number":
      return typeof value === "number" && Number.isFinite(value);
    case "integer":
      return typeof value === "number" && Number.isInteger(value);
  }
}

/** `[a, b or c]`, for a readable enum message. */
function listOf(values: readonly (string | number | boolean)[]): string {
  return values.map((value) => JSON.stringify(value)).join(", ");
}

function join(path: string, key: string | number): string {
  if (typeof key === "number") return `${path}[${key}]`;
  return path === "" ? key : `${path}.${key}`;
}

/** How a path reads in a sentence when it is the whole input. */
function name(path: string): string {
  return path === "" ? "the input" : `\`${path}\``;
}

/* ------------------------------------------------------------------ *
 * The validator
 * ------------------------------------------------------------------ */

function check(value: unknown, schema: JsonSchema, path: string, errors: ValidationError[]): void {
  if (schema.type !== undefined && !matchesType(value, schema.type)) {
    // A whole number is a legal `number`; a fraction is not a legal `integer`,
    // and saying so is more use to an agent than "expected integer".
    const detail =
      schema.type === "integer" && typeof value === "number"
        ? `${name(path)} must be a whole number; ${value} is not.`
        : `${name(path)} must be ${schema.type === "array" || schema.type === "object" ? "an" : "a"} ${schema.type}; received ${typeNameOf(value)}.`;
    errors.push({ path, message: detail, keyword: "type" });
    // Nothing below can be judged once the type is wrong.
    return;
  }

  if (schema.enum !== undefined) {
    const allowed = schema.enum as readonly unknown[];
    if (!allowed.includes(value)) {
      errors.push({
        path,
        message: `${name(path)} must be one of ${listOf(schema.enum)}; received ${JSON.stringify(value)}.`,
        keyword: "enum",
      });
    }
  }

  if (typeof value === "number") {
    if (schema.minimum !== undefined && value < schema.minimum) {
      errors.push({
        path,
        message: `${name(path)} must be at least ${schema.minimum}; received ${value}.`,
        keyword: "minimum",
      });
    }
    if (schema.maximum !== undefined && value > schema.maximum) {
      errors.push({
        path,
        message: `${name(path)} must be at most ${schema.maximum}; received ${value}.`,
        keyword: "maximum",
      });
    }
    if (schema.multipleOf !== undefined && schema.multipleOf > 0) {
      const quotient = value / schema.multipleOf;
      if (
        !Number.isFinite(quotient) ||
        Math.abs(Math.round(quotient) - quotient) > MULTIPLE_OF_TOLERANCE
      ) {
        errors.push({
          path,
          message: `${name(path)} moves in steps of ${schema.multipleOf}; ${value} falls between steps.`,
          keyword: "multipleOf",
        });
      }
    }
  }

  if (typeof value === "string") {
    // Code points, not UTF-16 units: ajv counts the same way, and a café name
    // with an emoji in it should not be measured twice.
    const length = [...value].length;
    if (schema.minLength !== undefined && length < schema.minLength) {
      errors.push({
        path,
        message: `${name(path)} must be at least ${schema.minLength} character${schema.minLength === 1 ? "" : "s"}; received ${length}.`,
        keyword: "minLength",
      });
    }
    if (schema.maxLength !== undefined && length > schema.maxLength) {
      errors.push({
        path,
        message: `${name(path)} may be at most ${schema.maxLength} characters; received ${length}.`,
        keyword: "maxLength",
      });
    }
  }

  if (Array.isArray(value)) {
    if (schema.minItems !== undefined && value.length < schema.minItems) {
      errors.push({
        path,
        message: `${name(path)} needs at least ${schema.minItems} item${schema.minItems === 1 ? "" : "s"}; received ${value.length}.`,
        keyword: "minItems",
      });
    }
    if (schema.maxItems !== undefined && value.length > schema.maxItems) {
      errors.push({
        path,
        message: `${name(path)} takes at most ${schema.maxItems} items; received ${value.length}.`,
        keyword: "maxItems",
      });
    }
    if (schema.items !== undefined) {
      value.forEach((entry, index) => {
        check(entry, schema.items as JsonSchema, join(path, index), errors);
      });
    }
  }

  if (isPlainObject(value)) {
    for (const key of schema.required ?? []) {
      if (!Object.prototype.hasOwnProperty.call(value, key)) {
        errors.push({
          path: join(path, key),
          message: `${name(path)} is missing the required property \`${key}\`.`,
          keyword: "required",
        });
      }
    }

    const properties = schema.properties ?? {};
    if (schema.additionalProperties === false) {
      for (const key of Object.keys(value)) {
        if (!Object.prototype.hasOwnProperty.call(properties, key)) {
          const known = Object.keys(properties);
          errors.push({
            path: join(path, key),
            message: `${name(path)} has no property \`${key}\`.${
              known.length > 0 ? ` Allowed: ${known.join(", ")}.` : ""
            }`,
            keyword: "additionalProperties",
          });
        }
      }
    }

    for (const [key, sub] of Object.entries(properties)) {
      if (!Object.prototype.hasOwnProperty.call(value, key)) continue;
      // `undefined` is what a half-filled object literal leaves behind. JSON
      // cannot carry it, so it never reaches a real agent call; treating it as
      // absent keeps hand-written test and panel input honest.
      if (value[key] === undefined) continue;
      check(value[key], sub, join(path, key), errors);
    }
  }
}

/** Validates `value` against `schema`. Never throws; collects every failure. */
export function validate(value: unknown, schema: JsonSchema): ValidationOutcome {
  const errors: ValidationError[] = [];
  check(value, schema, "", errors);
  return { valid: errors.length === 0, errors };
}

/** "`patch.prices.coffee` must be at most 12; received 100." — one line per failure. */
export function formatErrors(errors: readonly ValidationError[]): string {
  return errors.map((error) => error.message).join(" ");
}

/** Keywords that mean "a real value, but outside the range the model allows". */
const RANGE_KEYWORDS: ReadonlySet<ValidationKeyword> = new Set(["minimum", "maximum", "multipleOf"]);

/**
 * True when every failure is a number outside its range rather than a malformed
 * input. `set_parameters` uses this to decide whether the call can still be
 * handed to the operation, which refuses the offending leaf on its own terms and
 * applies everything else — a far more useful answer to an agent than throwing
 * the whole patch away.
 */
export function onlyRangeErrors(errors: readonly ValidationError[]): boolean {
  return errors.length > 0 && errors.every((error) => RANGE_KEYWORDS.has(error.keyword));
}
