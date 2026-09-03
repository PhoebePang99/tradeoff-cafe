import { describe, expect, it } from "vitest";

import { SAMPLE_BASELINE_PARAMETERS, SAMPLE_LOCKS, setParameterValue } from "@/lib/model";

import {
  changedLeverPaths,
  compactTime,
  formatMultiplier,
  hoursPatch,
  lockReasonFor,
  lockStateFor,
  lockedGroupLabels,
  lockedLeafCount,
  lockedSummary,
  patchForPaths,
  prepPatch,
  pricePatch,
  rosterDayPatch,
  rosterPatch,
  toggleLock,
} from "./leverPatches";

const BASE = SAMPLE_BASELINE_PARAMETERS;

describe("patch builders", () => {
  it("addresses one price leaf", () => {
    expect(pricePatch("coffee", 6.1)).toEqual({ prices: { coffee: 6.1 } });
  });

  it("addresses one prep leaf", () => {
    expect(prepPatch("food", 1.2)).toEqual({ prep: { food: 1.2 } });
  });

  it("carries a pair of trading times in one patch", () => {
    expect(hoursPatch("sunday", { openAt: 8, closeAt: 13 })).toEqual({
      hours: { sunday: { openAt: 8, closeAt: 13 } },
    });
  });

  it("addresses one roster cell", () => {
    expect(rosterPatch("saturday", "lunch", "barista", 2)).toEqual({
      roster: { saturday: { lunch: { barista: 2 } } },
    });
  });

  it("copies a whole day's roster", () => {
    const patch = rosterDayPatch("sunday", BASE.roster.weekday);
    expect(patch.roster?.sunday).toEqual(BASE.roster.weekday);
  });
});

describe("patchForPaths", () => {
  it("copies only the named leaves out of the source", () => {
    const patch = patchForPaths(
      ["prices.coffee", "hours.weekday.open", "roster.weekday.morning.barista"],
      BASE,
    );
    expect(patch).toEqual({
      prices: { coffee: BASE.prices.coffee },
      hours: { weekday: { open: BASE.hours.weekday.open } },
      roster: { weekday: { morning: { barista: BASE.roster.weekday.morning.barista } } },
    });
  });

  it("merges several leaves of the same day into one entry", () => {
    const patch = patchForPaths(
      ["hours.sunday.open", "hours.sunday.openAt", "hours.sunday.closeAt"],
      BASE,
    );
    expect(patch.hours?.sunday).toEqual({
      open: BASE.hours.sunday.open,
      openAt: BASE.hours.sunday.openAt,
      closeAt: BASE.hours.sunday.closeAt,
    });
  });

  it("ignores paths that address nothing", () => {
    expect(patchForPaths(["prices.tea"], BASE)).toEqual({});
  });
});

describe("changedLeverPaths", () => {
  it("is empty when the draft equals the baseline", () => {
    expect(changedLeverPaths(BASE, BASE)).toEqual([]);
  });

  it("names every leaf that moved", () => {
    const draft = setParameterValue(
      setParameterValue(BASE, "prices.coffee", 6.1),
      "roster.saturday.lunch.barista",
      2,
    );
    expect(changedLeverPaths(draft, BASE).map((info) => info.path)).toEqual([
      "prices.coffee",
      "roster.saturday.lunch.barista",
    ]);
  });
});

describe("locks", () => {
  it("counts every leaf under a locked prefix", () => {
    expect(lockedLeafCount(["hours.saturday"])).toBe(3);
    expect(lockedLeafCount(["roster.weekday"])).toBe(9);
    expect(lockedLeafCount([])).toBe(0);
  });

  it("reports a group with one locked leaf as partial, not locked", () => {
    expect(lockStateFor("roster.weekday", ["roster.weekday.morning.barista"])).toBe("partial");
    expect(lockStateFor("roster.weekday", ["roster.weekday"])).toBe("locked");
    expect(lockStateFor("roster.weekday", ["hours"])).toBe("unlocked");
    expect(lockStateFor("hours.saturday", ["hours"])).toBe("locked");
    expect(lockStateFor("prices.coffee", ["prices.coffee"])).toBe("locked");
  });

  it("locks the whole group from partial, dropping the locks it makes redundant", () => {
    expect(toggleLock("roster.weekday", ["roster.weekday.morning.barista", "prices.food"])).toEqual([
      "prices.food",
      "roster.weekday",
    ]);
    expect(toggleLock("hours.saturday", ["hours.saturday.openAt"])).toEqual(["hours.saturday"]);
  });

  it("unlocking clears the broader lock that still binds the path", () => {
    expect(toggleLock("hours.saturday", ["hours", "prices.coffee"])).toEqual(["prices.coffee"]);
    expect(toggleLock("hours.saturday", ["hours.saturday"])).toEqual([]);
  });

  it("never treats a name prefix as a path prefix", () => {
    expect(toggleLock("prices.coffee", ["prices.cof"])).toEqual(["prices.cof", "prices.coffee"]);
  });
});

describe("what the footer may claim is locked", () => {
  // The pane draws one padlock per group, so the sample's single lock must be
  // reported as one lock — not as the three leaves it happens to cover.
  it("counts the padlocks on the screen, not the leaves under them", () => {
    expect(lockedGroupLabels(SAMPLE_LOCKS)).toEqual(["Saturday hours"]);
    expect(lockedSummary(SAMPLE_LOCKS)).toBe("Saturday hours locked");
    expect(lockedLeafCount(SAMPLE_LOCKS)).toBe(3);
  });

  it("says nothing is locked on an empty lock list", () => {
    expect(lockedGroupLabels([])).toEqual([]);
    expect(lockedSummary([])).toBe("Nothing locked");
  });

  it("counts a part-locked group once, because it shows one padlock", () => {
    expect(lockedGroupLabels(["roster.weekday.morning.barista"])).toEqual(["weekday roster"]);
    expect(lockedSummary(["roster.weekday.morning.barista"])).toBe("weekday roster locked");
  });

  it("names two, and summarises more", () => {
    expect(lockedSummary(["hours.saturday", "prices.coffee"])).toBe(
      "coffee price and Saturday hours locked",
    );
    expect(lockedSummary(["hours.saturday", "prices.coffee", "prep.food"])).toBe(
      "3 locked: coffee price, Saturday hours and 1 more",
    );
  });

  it("counts a prefix lock as the groups it closes", () => {
    expect(lockedGroupLabels(["prices"])).toEqual([
      "coffee price",
      "other drinks price",
      "food price",
    ]);
  });
});

describe("why a shipped lock is closed", () => {
  it("explains the lock the sample ships with", () => {
    expect(lockReasonFor("hours.saturday", SAMPLE_LOCKS)).toMatch(/growers' market/);
  });

  it("does not invent a reason for a lock the owner made", () => {
    expect(lockReasonFor("prices.coffee", ["prices.coffee"])).toBeUndefined();
    expect(lockReasonFor("hours.saturday", [])).toBeUndefined();
  });
});

describe("display helpers", () => {
  it("shortens whole hours for a column header", () => {
    expect(compactTime(6)).toBe("6 am");
    expect(compactTime(14)).toBe("2 pm");
    expect(compactTime(6.5)).toBe("6:30 am");
  });

  it("shows a preparation level as a multiplier", () => {
    expect(formatMultiplier(1.05)).toBe("1.05×");
  });
});
