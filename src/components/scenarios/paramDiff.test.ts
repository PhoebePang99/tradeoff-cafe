import { describe, expect, it } from "vitest";

import { SAMPLE_BASELINE_PARAMETERS } from "@/lib/model/sampleCafe";
import { setParameterValue } from "@/lib/model/constraints";
import type { ScenarioParameters } from "@/lib/model/types";

import { describeChange, diffParameters, formatParameterValue } from "./paramDiff";

const BASE: ScenarioParameters = SAMPLE_BASELINE_PARAMETERS;

describe("diffParameters", () => {
  it("finds nothing between a scenario and itself", () => {
    expect(diffParameters(BASE, BASE)).toEqual([]);
  });

  it("reports one entry per moved leaf, in the model's path order", () => {
    const moved = setParameterValue(
      setParameterValue(BASE, "prices.coffee", 6.1),
      "roster.saturday.lunch.barista",
      3,
    );

    const changes = diffParameters(BASE, moved);
    expect(changes.map((change) => change.path)).toEqual([
      "prices.coffee",
      "roster.saturday.lunch.barista",
    ]);
    expect(changes[0]).toMatchObject({ from: BASE.prices.coffee, to: 6.1, kind: "price" });
  });

  it("ignores a difference too small to be a real change", () => {
    const nudged = setParameterValue(BASE, "prices.food", BASE.prices.food + 1e-12);
    expect(diffParameters(BASE, nudged)).toEqual([]);
  });

  it("reads a closed day as a change of kind, not of number", () => {
    const closed = setParameterValue(BASE, "hours.sunday.open", false);
    const [change] = diffParameters(BASE, closed);
    expect(change.kind).toBe("tradingOpen");
    expect(formatParameterValue(change.kind, change.to)).toBe("closed");
  });
});

describe("formatParameterValue", () => {
  it("prints each lever in its own units", () => {
    expect(formatParameterValue("price", 5.6)).toBe("$5.60");
    expect(formatParameterValue("tradingTime", 6.5)).toBe("6:30 am");
    expect(formatParameterValue("headcount", 2)).toBe("2");
    expect(formatParameterValue("prep", 1.1)).toBe("1.10×");
    expect(formatParameterValue("tradingOpen", true)).toBe("open");
  });
});

describe("describeChange", () => {
  it("reads as one line an owner can check against the menu", () => {
    const raised = setParameterValue(BASE, "prices.coffee", 6.1);
    const [change] = diffParameters(BASE, raised);
    expect(describeChange(change)).toBe(
      `Coffee price ${formatParameterValue("price", BASE.prices.coffee)} → $6.10`,
    );
  });
});
