/**
 * Scenario planning: run a plan to the end of the day with no rendering, and
 * describe how one plan differs from another. Framework-free.
 */

import { CafeSim } from "./engine";
import { Config, DAYPARTS, DAYS, Daypart, ITEMS, Item, Role, STREET, WAGES, WEATHER, fmtTime, money } from "./data";
import { DayResult, summarise } from "./insights";

export interface Scenario {
  id: string;
  name: string;
  cfg: Config;
}

const ROLES: Role[] = ["barista", "foh", "kitchen"];
const ITEM_KEYS = Object.keys(ITEMS) as Item[];
export const OWNER_LABEL = { register: "On the register", barista: "On the machine", off: "Not in" } as const;

/** Identity of a plan. The day is which day you are looking at, not part of the plan. */
export function planKey(c: Config): string {
  return JSON.stringify([c.weather, c.street, c.footTraffic, c.openAt, c.closeAt, DAYPARTS.map((dp) => ROLES.map((r) => c.roster[dp.key][r])), c.owner, ITEM_KEYS.map((k) => c.prices[k]), c.tables, c.machineGroups, c.pastryStock, c.rentWeekly, c.otherFixedWeekly, c.seed]);
}
export const dayKey = (c: Config) => `${c.day}|${planKey(c)}`;
export const samePlan = (a: Config, b: Config) => planKey(a) === planKey(b);

/** The whole day, start to close. Same seed, so the same crowd turns up. */
export function runDay(cfg: Config): DayResult {
  const sim = new CafeSim(cfg);
  sim.runToEnd();
  return summarise(sim);
}

export interface Change {
  label: string;
  from: string;
  to: string;
}

/** Plain-English list of what `cfg` does differently from `base`. */
export function describeChanges(base: Config, cfg: Config): Change[] {
  const out: Change[] = [];
  const add = (label: string, a: string | number, b: string | number) => {
    if (a !== b) out.push({ label, from: String(a), to: String(b) });
  };
  add("Opens", fmtTime(base.openAt), fmtTime(cfg.openAt));
  add("Closes", fmtTime(base.closeAt), fmtTime(cfg.closeAt));
  for (const dp of DAYPARTS) for (const r of ROLES) add(`${dp.label} ${WAGES[r].label.toLowerCase()}`, base.roster[dp.key][r], cfg.roster[dp.key][r]);
  add("Owner", OWNER_LABEL[base.owner], OWNER_LABEL[cfg.owner]);
  for (const k of ITEM_KEYS) add(`${ITEMS[k].label} price`, money(base.prices[k], 2), money(cfg.prices[k], 2));
  add("Tables", base.tables, cfg.tables);
  add("Espresso machine", `${base.machineGroups} group`, `${cfg.machineGroups} group`);
  add("Pastries ordered", base.pastryStock, cfg.pastryStock);
  add("Weather", WEATHER[base.weather].label, WEATHER[cfg.weather].label);
  add("Street", STREET[base.street].label, STREET[cfg.street].label);
  add("Foot traffic", `${Math.round(base.footTraffic * 100)}%`, `${Math.round(cfg.footTraffic * 100)}%`);
  add("Rent per week", money(base.rentWeekly), money(cfg.rentWeekly));
  add("Other bills per week", money(base.otherFixedWeekly), money(cfg.otherFixedWeekly));
  return out;
}

/** The headline numbers for a day or a run of days, in one shape. */
export interface Totals {
  days: number;
  takings: number;
  revenueEx: number;
  cogs: number;
  labour: number;
  rent: number;
  otherFixed: number;
  cardFees: number;
  profit: number;
  people: number;
  arrived: number;
  lost: number;
  lostRevenue: number;
  avgWait: number;
  labourPct: number;
  marginPct: number;
  paidHours: number;
}

export function totals(list: DayResult[]): Totals {
  const sum = (f: (r: DayResult) => number) => list.reduce((a, r) => a + f(r), 0);
  const revenueEx = sum((r) => r.f.revenueEx);
  const people = sum((r) => r.people);
  const labour = sum((r) => r.f.labour);
  const profit = sum((r) => r.f.profit);
  return {
    days: list.length,
    takings: sum((r) => r.f.takings),
    revenueEx,
    cogs: sum((r) => r.f.cogs),
    labour,
    rent: sum((r) => r.f.rent),
    otherFixed: sum((r) => r.f.otherFixed),
    cardFees: sum((r) => r.f.cardFees),
    profit,
    people,
    arrived: sum((r) => r.arrived),
    lost: sum((r) => r.f.lostPeople),
    lostRevenue: sum((r) => r.f.lostRevenue),
    avgWait: people ? sum((r) => r.f.avgWait * r.people) / people : 0,
    labourPct: revenueEx ? (labour / revenueEx) * 100 : 0,
    marginPct: revenueEx ? (profit / revenueEx) * 100 : 0,
    paidHours: sum((r) => r.paidHours),
  };
}

export const WEEK = DAYS.map((d) => d.key);

/** A single change an owner commonly weighs up, ready to try in one tap. */
export interface Idea {
  id: string;
  label: string;
  cfg: Config;
}

/** The usual what-ifs for this plan. Leaves out any that are already at a limit. */
export function ideas(cfg: Config): Idea[] {
  const out: Idea[] = [];
  const staff = (dp: Daypart, role: Role, by: number): Config => ({ ...cfg, roster: { ...cfg.roster, [dp]: { ...cfg.roster[dp], [role]: cfg.roster[dp][role] + by } } });
  const cents = (v: number) => Math.round(v * 100) / 100;

  if (cfg.roster.morning.barista < 3) out.push({ id: "barista-am", label: "Add a barista for the morning", cfg: staff("morning", "barista", 1) });
  if (cfg.roster.lunch.foh < 3) out.push({ id: "floor-lunch", label: "Add floor staff over lunch", cfg: staff("lunch", "foh", 1) });
  const cut = (["foh", "barista", "kitchen"] as Role[]).find((r) => cfg.roster.afternoon[r] > (r === "barista" && cfg.owner !== "barista" ? 1 : 0));
  if (cut) out.push({ id: "cut-pm", label: `One fewer ${WAGES[cut].label.toLowerCase()} in the afternoon`, cfg: staff("afternoon", cut, -1) });
  if (cfg.prices.coffee + 0.3 <= Math.round(ITEMS.coffee.ref * 1.6 * 2) / 2) out.push({ id: "coffee-up", label: "Raise coffee by 30c", cfg: { ...cfg, prices: { ...cfg.prices, coffee: cents(cfg.prices.coffee + 0.3) } } });
  if (cfg.closeAt - 1 >= Math.max(11, cfg.openAt + 2)) out.push({ id: "close-early", label: "Close an hour earlier", cfg: { ...cfg, closeAt: cfg.closeAt - 1 } });
  if (cfg.openAt - 0.5 >= 5.5) out.push({ id: "open-early", label: "Open half an hour earlier", cfg: { ...cfg, openAt: cfg.openAt - 0.5 } });
  if (cfg.machineGroups === 2) out.push({ id: "machine", label: "Move to a 3-group machine", cfg: { ...cfg, machineGroups: 3 } });
  if (cfg.pastryStock + 12 <= 120) out.push({ id: "pastry-up", label: "Order a dozen more pastries", cfg: { ...cfg, pastryStock: cfg.pastryStock + 12 } });
  if (cfg.pastryStock - 12 >= 0) out.push({ id: "pastry-down", label: "Order a dozen fewer pastries", cfg: { ...cfg, pastryStock: cfg.pastryStock - 12 } });
  return out;
}
