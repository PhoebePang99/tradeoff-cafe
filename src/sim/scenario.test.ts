import { describe, expect, it } from "vitest";
import { CafeSim, finance } from "./engine";
import { DEFAULT_CONFIG } from "./data";
import { describeChanges, ideas, planKey, runDay, samePlan, totals } from "./scenario";

const base = () => structuredClone(DEFAULT_CONFIG);

describe("scenario planning", () => {
  it("treats the day as a view of a plan, not part of it", () => {
    expect(samePlan(base(), { ...base(), day: "sat" })).toBe(true);
    expect(planKey(base())).not.toBe(planKey({ ...base(), tables: 8 }));
  });

  it("lists exactly what a plan changes", () => {
    const next = base();
    next.prices.coffee = 6.2;
    next.roster.morning.barista = 2;
    const out = describeChanges(base(), next);
    expect(out.map((c) => c.label)).toEqual(["Morning barista", "Coffee price"]);
    expect(out[1]).toMatchObject({ from: "$5.80", to: "$6.20" });
    expect(describeChanges(base(), base())).toEqual([]);
  });

  it("gives the same day every time, so plans face the same crowd", () => {
    const a = runDay(base());
    const b = runDay(base());
    expect(a.f.takings).toBe(b.f.takings);
    const pricier = base();
    pricier.pastryStock = 60;
    expect(runDay(pricier).arrived).toBe(a.arrived);
  });

  it("matches a replay wound forward in pieces", () => {
    const sim = new CafeSim(base());
    while (sim.phase !== "done" && sim.t < 9 * 3600) sim.step(1);
    while (sim.phase !== "done") sim.step(1);
    const whole = runDay(base());
    expect(finance(sim).takings).toBe(whole.f.takings);
    expect(totals([whole]).profit).toBeCloseTo(whole.f.profit, 6);
  });
  it("offers what-ifs that each change exactly one thing and stay in range", () => {
    const list = ideas(base());
    expect(list.length).toBeGreaterThan(4);
    for (const i of list) expect(describeChanges(base(), i.cfg)).toHaveLength(1);
    const maxed = { ...base(), machineGroups: 3 as const, pastryStock: 120, openAt: 5.5 };
    const ids = ideas(maxed).map((i) => i.id);
    expect(ids).not.toContain("machine");
    expect(ids).not.toContain("pastry-up");
    expect(ids).not.toContain("open-early");
  });
});
