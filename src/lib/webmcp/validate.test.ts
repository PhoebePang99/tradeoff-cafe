/**
 * The hand-written validator, checked against ajv.
 *
 * The point of this file is not that the validator has opinions — it is that it
 * has *the same* opinions as a real JSON Schema implementation on the schemas we
 * actually ship. So every assertion below runs the same value through both and
 * compares the verdicts. ajv is a devDependency and is imported here only.
 *
 * ajv is given `multipleOfPrecision: 6`, which is the tolerance our own
 * `multipleOf` uses. Without it, both would refuse a $5.60 coffee against a 10c
 * step, because 5.6 / 0.1 is 55.99999999999999 in binary floating point.
 */

import Ajv2020 from "ajv/dist/2020";
import { describe, expect, it } from "vitest";

import { TOOL_DEFINITIONS } from "./tools";
import { MULTIPLE_OF_TOLERANCE, formatErrors, onlyRangeErrors, validate } from "./validate";
import type { JsonSchema } from "./validate";

const ajv = new Ajv2020({
  strict: false,
  allErrors: true,
  multipleOfPrecision: 6,
});

/** ajv's verdict on the same value, as a plain boolean. */
function ajvSays(value: unknown, schema: JsonSchema): boolean {
  return ajv.validate(schema as object, value) === true;
}

/** Asserts our verdict, and that ajv agrees with it. */
function agree(value: unknown, schema: JsonSchema, expected: boolean): void {
  const ours = validate(value, schema);
  expect(
    ours.valid,
    `expected ${expected ? "valid" : "invalid"}; errors: ${formatErrors(ours.errors)}`,
  ).toBe(expected);
  expect(ajvSays(value, schema), "ajv disagreed with the hand-written validator").toBe(expected);
}

/* ------------------------------------------------------------------ *
 * Keyword by keyword
 * ------------------------------------------------------------------ */

describe("validate — types", () => {
  const schema: JsonSchema = {
    type: "object",
    additionalProperties: false,
    properties: {
      s: { type: "string" },
      n: { type: "number" },
      i: { type: "integer" },
      b: { type: "boolean" },
      a: { type: "array", items: { type: "string" } },
      o: { type: "object", additionalProperties: false, properties: { k: { type: "number" } } },
    },
  };

  it("accepts each type and refuses the others", () => {
    agree({ s: "x", n: 1.5, i: 2, b: true, a: ["a"], o: { k: 1 } }, schema, true);
    agree({ s: 1 }, schema, false);
    agree({ n: "1" }, schema, false);
    agree({ i: 1.5 }, schema, false);
    agree({ b: "true" }, schema, false);
    agree({ a: { 0: "a" } }, schema, false);
    agree({ o: ["k"] }, schema, false);
  });

  it("does not confuse arrays, objects and null", () => {
    agree({ o: null }, schema, false);
    agree({ a: null }, schema, false);
    agree([], schema, false);
    agree(null, schema, false);
    agree("nope", schema, false);
  });

  it("counts a whole number as a number", () => {
    agree({ n: 3 }, schema, true);
  });
});

describe("validate — required and additionalProperties", () => {
  const schema: JsonSchema = {
    type: "object",
    additionalProperties: false,
    required: ["name"],
    properties: { name: { type: "string" }, notes: { type: "string" } },
  };

  it("insists on required properties", () => {
    agree({ name: "a" }, schema, true);
    agree({ notes: "a" }, schema, false);
    agree({}, schema, false);
  });

  it("refuses anything not in the schema", () => {
    agree({ name: "a", nickname: "b" }, schema, false);
  });

  it("names the offending property in the message", () => {
    const outcome = validate({ name: "a", nickname: "b" }, schema);
    expect(outcome.errors[0].path).toBe("nickname");
    expect(outcome.errors[0].keyword).toBe("additionalProperties");
  });
});

describe("validate — numbers", () => {
  const schema: JsonSchema = {
    type: "object",
    additionalProperties: false,
    properties: {
      price: { type: "number", minimum: 3, maximum: 12, multipleOf: 0.1 },
      runs: { type: "integer", minimum: 1, maximum: 200 },
    },
  };

  it("holds the bounds at both ends", () => {
    agree({ price: 3 }, schema, true);
    agree({ price: 12 }, schema, true);
    agree({ price: 2.9 }, schema, false);
    agree({ price: 12.1 }, schema, false);
    agree({ runs: 1 }, schema, true);
    agree({ runs: 200 }, schema, true);
    agree({ runs: 0 }, schema, false);
    agree({ runs: 201 }, schema, false);
    agree({ runs: 20.5 }, schema, false);
  });

  it("accepts decimals that binary floating point cannot divide cleanly", () => {
    // The whole reason `MULTIPLE_OF_TOLERANCE` exists: 5.6 / 0.1 is not 56.
    expect(Math.abs(Math.round(5.6 / 0.1) - 5.6 / 0.1)).toBeGreaterThan(0);
    expect(Math.abs(Math.round(5.6 / 0.1) - 5.6 / 0.1)).toBeLessThan(MULTIPLE_OF_TOLERANCE);
    agree({ price: 5.6 }, schema, true);
    agree({ price: 5.8 }, schema, true);
    agree({ price: 7.2 }, schema, true);
  });

  it("refuses a value between steps", () => {
    agree({ price: 5.63 }, schema, false);
  });
});

describe("validate — strings, enums and arrays", () => {
  const schema: JsonSchema = {
    type: "object",
    additionalProperties: false,
    properties: {
      name: { type: "string", minLength: 1, maxLength: 60 },
      detail: { type: "string", enum: ["summary", "cells", "working", "full"] },
      ids: { type: "array", minItems: 2, maxItems: 6, items: { type: "string", minLength: 1 } },
    },
  };

  it("measures string length in code points", () => {
    agree({ name: "a".repeat(60) }, schema, true);
    agree({ name: "a".repeat(61) }, schema, false);
    agree({ name: "" }, schema, false);
    agree({ name: "☕".repeat(60) }, schema, true);
  });

  it("holds an enum", () => {
    agree({ detail: "cells" }, schema, true);
    agree({ detail: "everything" }, schema, false);
  });

  it("holds array bounds and checks every item", () => {
    agree({ ids: ["a", "b"] }, schema, true);
    agree({ ids: ["a"] }, schema, false);
    agree({ ids: ["a", "b", "c", "d", "e", "f", "g"] }, schema, false);
    agree({ ids: ["a", 2] }, schema, false);
    agree({ ids: ["a", ""] }, schema, false);
  });
});

describe("validate — nesting", () => {
  const schema = TOOL_DEFINITIONS.find((tool) => tool.name === "set_parameters")!.inputSchema;

  it("follows the patch four levels down", () => {
    agree({ patch: { roster: { saturday: { lunch: { barista: 3 } } } } }, schema, true);
    agree({ patch: { roster: { saturday: { lunch: { barista: 9 } } } } }, schema, false);
    agree({ patch: { roster: { saturday: { lunch: { barista: 1.5 } } } } }, schema, false);
    agree({ patch: { roster: { saturday: { brunch: { barista: 1 } } } } }, schema, false);
    agree({ patch: { roster: { caturday: { lunch: { barista: 1 } } } } }, schema, false);
  });

  it("reports the full path of a nested failure", () => {
    const outcome = validate({ patch: { prices: { coffee: 99 } } }, schema);
    expect(outcome.valid).toBe(false);
    expect(outcome.errors[0].path).toBe("patch.prices.coffee");
  });
});

/* ------------------------------------------------------------------ *
 * The shipped schemas
 * ------------------------------------------------------------------ */

describe("validate — every shipped schema, against ajv", () => {
  for (const tool of TOOL_DEFINITIONS) {
    it(`${tool.name}: ajv compiles the schema and both accept the example`, () => {
      expect(() => ajv.compile(tool.inputSchema as object)).not.toThrow();
      agree(tool.example, tool.inputSchema, true);
    });

    it(`${tool.name}: both refuse an unknown top-level property`, () => {
      agree({ ...tool.example, notAThing: 1 }, tool.inputSchema, false);
    });
  }
});

/* ------------------------------------------------------------------ *
 * Range errors, which the tools treat differently
 * ------------------------------------------------------------------ */

describe("onlyRangeErrors", () => {
  const schema = TOOL_DEFINITIONS.find((tool) => tool.name === "set_parameters")!.inputSchema;

  it("is true when the shape is right and only a number is out of range", () => {
    const outcome = validate({ patch: { prices: { coffee: 99 } } }, schema);
    expect(onlyRangeErrors(outcome.errors)).toBe(true);
  });

  it("is false when the patch is malformed", () => {
    const outcome = validate({ patch: { prices: { espresso: 5 } } }, schema);
    expect(onlyRangeErrors(outcome.errors)).toBe(false);
  });

  it("is false when there is nothing wrong at all", () => {
    expect(onlyRangeErrors(validate({ patch: { prices: { coffee: 5.6 } } }, schema).errors)).toBe(
      false,
    );
  });
});

/* ------------------------------------------------------------------ *
 * Values JSON cannot carry, which ajv is not asked about
 * ------------------------------------------------------------------ */

describe("validate — values that never survive JSON", () => {
  const schema: JsonSchema = {
    type: "object",
    additionalProperties: false,
    properties: { n: { type: "number" } },
  };

  it("refuses NaN and Infinity, which an in-page caller can still produce", () => {
    expect(validate({ n: Number.NaN }, schema).valid).toBe(false);
    expect(validate({ n: Number.POSITIVE_INFINITY }, schema).valid).toBe(false);
  });

  it("treats an explicit undefined as an absent property", () => {
    expect(validate({ n: undefined }, schema).valid).toBe(true);
  });
});
