import { describe, expect, it } from "vitest";

import { AU_ASSUMPTIONS, listAssumptions } from "@/lib/model/assumptions";

import { formatAssumptionValue, formatIsoDate } from "./formatAssumption";

describe("formatIsoDate", () => {
  it("spells the month so no reader's locale can reorder it", () => {
    expect(formatIsoDate("2026-07-01")).toBe("1 July 2026");
    expect(formatIsoDate("2020-02-04")).toBe("4 February 2020");
  });

  it("reads the date out of a full timestamp without shifting time zone", () => {
    expect(formatIsoDate("2026-09-02T23:45:00.000Z")).toBe("2 September 2026");
  });

  it("hands back anything it cannot parse rather than inventing a date", () => {
    expect(formatIsoDate("not a date")).toBe("not a date");
  });
});

describe("formatAssumptionValue", () => {
  it("absorbs the unit's symbol into the figure", () => {
    expect(formatAssumptionValue(AU_ASSUMPTIONS.gstRate)).toEqual({ value: "10%" });
    expect(formatAssumptionValue(AU_ASSUMPTIONS.casualLoading)).toEqual({
      value: "25%",
      unit: "of base rate",
    });
    expect(formatAssumptionValue(AU_ASSUMPTIONS.awardLevel2HourlyRate)).toEqual({
      value: "$27.08",
      unit: "/hour",
    });
    expect(formatAssumptionValue(AU_ASSUMPTIONS.penaltySundayCasual)).toEqual({
      value: "1.75×",
      unit: "base rate",
    });
    expect(formatAssumptionValue(AU_ASSUMPTIONS.casualMinimumEngagementHours)).toEqual({
      value: "2.0 h",
    });
  });

  it("keeps every decimal a published rate was published with", () => {
    expect(formatAssumptionValue(AU_ASSUMPTIONS.annualWageReviewIncrease).value).toBe("4.75%");
    expect(formatAssumptionValue(AU_ASSUMPTIONS.payrollTaxRate).value).toBe("0%");
  });

  it("passes a text assumption through untouched", () => {
    expect(formatAssumptionValue(AU_ASSUMPTIONS.modernAward)).toEqual({
      value: "Restaurant Industry Award 2020 (MA000119)",
    });
  });

  it("renders every registered assumption without producing a NaN or an empty figure", () => {
    for (const assumption of listAssumptions()) {
      const { value } = formatAssumptionValue(assumption);
      expect(value.length).toBeGreaterThan(0);
      expect(value).not.toContain("NaN");
      expect(value).not.toBe("—");
    }
  });
});
