import { describe, expect, it } from "vitest";
import { CafeSim, finance } from "./engine";
import { BENCHMARKS, Config, DAYS, DEFAULT_CONFIG } from "./data";
import { summarise } from "./insights";

function run(patch: Partial<Config> = {}) {
  const sim = new CafeSim({ ...structuredClone(DEFAULT_CONFIG), ...patch });
  sim.runToEnd();
  return { sim, f: finance(sim), st: sim.stats };
}
const week = (patch: Partial<Config> = {}) => DAYS.map((d) => run({ ...patch, day: d.key }));

describe("calibration against Surry Hills data", () => {
  const w = week();
  const takings = w.reduce((a, r) => a + r.f.takings, 0);
  const coffees = w.reduce((a, r) => a + r.st.sold.coffee, 0);

  it("takes $15.5k–$20k a week, the range reported by local listings", () => {
    expect(takings).toBeGreaterThan(15500);
    expect(takings).toBeLessThan(20000);
  });
  it("uses roughly 20–30 kg of coffee a week", () => {
    expect(coffees / 58).toBeGreaterThan(20);
    expect(coffees / 58).toBeLessThan(30);
  });
  it("keeps weekly stock and rent inside or near the ATO bands", () => {
    const rev = w.reduce((a, r) => a + r.f.revenueEx, 0);
    const cogs = (w.reduce((a, r) => a + r.f.cogs, 0) / rev) * 100;
    const rent = (w.reduce((a, r) => a + r.f.rent, 0) / rev) * 100;
    const labour = (w.reduce((a, r) => a + r.f.labour, 0) / rev) * 100;
    expect(cogs).toBeGreaterThan(BENCHMARKS.cogs.lo - 4);
    expect(cogs).toBeLessThan(BENCHMARKS.cogs.hi + 2);
    expect(rent).toBeGreaterThan(BENCHMARKS.rent.lo - 1);
    expect(rent).toBeLessThan(BENCHMARKS.rent.hi + 1);
    expect(labour).toBeGreaterThan(BENCHMARKS.labour.lo);
    expect(labour).toBeLessThan(BENCHMARKS.labour.hi + 6);
  });
  it("turns a modest profit by default, with customers still being lost", () => {
    const profit = w.reduce((a, r) => a + r.f.profit, 0);
    expect(profit).toBeGreaterThan(0);
    expect(w.reduce((a, r) => a + r.f.lostPeople, 0)).toBeGreaterThan(10);
  });
});

describe("the ledger", () => {
  const { f, st, sim } = run();
  it("adds up", () => {
    expect(f.revenueEx).toBeCloseTo(f.takings / 1.1, 6);
    expect(f.profit).toBeCloseTo(f.revenueEx - f.cogs - f.labour - f.cardFees - f.rent - f.otherFixed, 6);
  });
  it("accounts for every person who came to the door", () => {
    expect(st.people + f.lostPeople).toBeLessThanOrEqual(st.arrivedPeople);
    expect(st.arrivedPeople - st.people - f.lostPeople).toBeLessThan(6); // still inside at lock-up
  });
  it("bins unsold pastries as waste", () => {
    expect(f.waste).toBeCloseTo(sim.pastryLeft * 2.7, 6);
    expect(st.sold.pastry + sim.pastryLeft).toBe(sim.cfg.pastryStock);
  });
});

describe("conditions move the numbers the right way", () => {
  const base = run();
  it("is repeatable for the same seed", () => {
    expect(run().f.takings).toBe(base.f.takings);
  });
  it("rain brings fewer people than sun", () => {
    expect(run({ weather: "rain" }).st.arrivedPeople).toBeLessThan(base.st.arrivedPeople);
  });
  it("a street event brings more people and more takings", () => {
    const e = run({ street: "event" });
    expect(e.st.arrivedPeople).toBeGreaterThan(base.st.arrivedPeople);
    expect(e.f.takings).toBeGreaterThan(base.f.takings);
  });
  it("a second morning barista cuts walk-outs on a busy day", () => {
    const busy: Partial<Config> = { street: "event", day: "fri" };
    const one = run(busy);
    const two = run({ ...busy, roster: { ...DEFAULT_CONFIG.roster, morning: { barista: 2, foh: 0, kitchen: 1 } } });
    expect(two.f.lostPeople).toBeLessThan(one.f.lostPeople);
    expect(two.f.labour).toBeGreaterThan(one.f.labour);
  });
  it("an owner working alone loses most of the morning rush", () => {
    const none = { barista: 0, foh: 0, kitchen: 0 };
    const solo = run({ roster: { morning: none, lunch: none, afternoon: none } });
    expect(solo.f.lostPeople).toBeGreaterThan(base.f.lostPeople * 3);
    expect(solo.f.labour).toBe(0);
    expect(solo.st.sold.meal).toBe(0);
  });
  it("a steep coffee price sells fewer coffees", () => {
    expect(run({ prices: { ...DEFAULT_CONFIG.prices, coffee: 8.5 } }).st.sold.coffee).toBeLessThan(base.st.sold.coffee * 0.9);
  });
  it("Sunday penalty rates cost more per hour than a weekday", () => {
    const sun = run({ day: "sun" });
    const paid = (r: typeof sun) => (r.st.paidSec.barista + r.st.paidSec.foh + r.st.paidSec.kitchen) / 3600;
    expect(sun.f.labour / paid(sun)).toBeGreaterThan((base.f.labour / paid(base)) * 1.3);
  });
  it("shorter hours serve fewer people", () => {
    expect(run({ closeAt: 12 }).st.people).toBeLessThan(base.st.people);
  });
});

describe("mid-day edits and reports", () => {
  it("applies a roster change to a running day", () => {
    const sim = new CafeSim(structuredClone(DEFAULT_CONFIG));
    while (sim.t < 8 * 3600) sim.step(1);
    const before = sim.staff.filter((s) => s.role === "barista").length;
    sim.setConfig({ ...DEFAULT_CONFIG, roster: { ...DEFAULT_CONFIG.roster, morning: { barista: 3, foh: 1, kitchen: 1 } } });
    expect(sim.staff.filter((s) => s.role === "barista").length).toBe(before + 2);
    sim.runToEnd();
    expect(sim.phase).toBe("done");
  });
  it("survives tables being removed while people are seated", () => {
    const sim = new CafeSim({ ...structuredClone(DEFAULT_CONFIG), day: "sat" });
    while (sim.t < 10.5 * 3600) sim.step(1);
    sim.setConfig({ ...DEFAULT_CONFIG, day: "sat", tables: 4 });
    sim.runToEnd();
    expect(sim.phase).toBe("done");
    expect(sim.tables.length).toBe(4);
  });
  it("gives the same result whether watched frame by frame or skipped", () => {
    const a = new CafeSim(structuredClone(DEFAULT_CONFIG));
    while (a.phase !== "done") a.step(1);
    expect(finance(a).takings).toBe(run().f.takings);
  });
  it("writes a report with findings for every day of the week", () => {
    for (const r of week()) {
      const s = summarise(r.sim);
      expect(s.insights.length).toBeGreaterThanOrEqual(3);
      expect(Number.isFinite(s.f.profit)).toBe(true);
    }
  });
});
