/* eslint-disable @typescript-eslint/no-explicit-any -- the original engine is loaded from a path at run time */
// Like-for-like check against the original Tradeoff Cafe engine.
//
//   git clone https://github.com/PhoebePang99/tradeoff-cafe /path/to/tradeoff-cafe
//   npx tsx scripts/compare.ts /path/to/tradeoff-cafe
//
// The original models a week in aggregate (rates per daypart); this project
// walks every customer across a floor. They describe different cafes
// (Marrickville vs Surry Hills), so absolute dollars differ. What should agree
// is the shape: spend per head, cost shares, and how each responds to the same
// change. Both are run on their own baseline, then with the same three edits.
import path from "node:path";
import { CafeSim, finance } from "../src/sim/engine";
import { Config, DAYS, DEFAULT_CONFIG } from "../src/sim/data";

const repo = process.argv[2];
if (!repo) {
  console.error("Pass the path to a clone of tradeoff-cafe.");
  process.exit(1);
}

interface Row {
  takings: number;
  served: number;
  lostPct: number;
  spend: number;
  cogsPct: number;
  labourPct: number;
  marginPct: number;
}

function live(patch: (c: Config) => void): Row {
  let takings = 0, served = 0, arrived = 0, rev = 0, cogs = 0, labour = 0, profit = 0;
  for (let seed = 1; seed <= 6; seed++) for (const d of DAYS) {
    const cfg = structuredClone(DEFAULT_CONFIG);
    cfg.day = d.key;
    cfg.seed = seed * 7919;
    patch(cfg);
    const sim = new CafeSim(cfg);
    sim.runToEnd();
    const f = finance(sim);
    takings += f.takings; served += sim.stats.people; arrived += sim.stats.arrivedPeople;
    rev += f.revenueEx; cogs += f.cogs; labour += f.labour; profit += f.profit;
  }
  takings /= 6; served /= 6; arrived /= 6;
  return { takings, served, lostPct: ((arrived - served) / arrived) * 100, spend: takings / served, cogsPct: (cogs / rev) * 100, labourPct: (labour / rev) * 100, marginPct: (profit / rev) * 100 };
}

async function main() {
  const engine = await import(path.resolve(repo, "src/lib/engine/index.ts"));
  const model = await import(path.resolve(repo, "src/lib/model/sampleCafe.ts"));
  const original = (patch: (p: any) => void): Row => {
    const rows: Row[] = [];
    for (let seed = 1; seed <= 20; seed++) {
      const params = structuredClone(model.SAMPLE_BASELINE_PARAMETERS);
      patch(params);
      const m = engine.simulateWeek(params, model.SAMPLE_CAFE, undefined, seed);
      // the original counts the owner's $1,800 drawings as an overhead; add it
      // back so both margins are "before the owner is paid"
      const profit = m.operatingProfit + model.SAMPLE_CAFE.overheads.ownerDrawings;
      rows.push({
        takings: m.revenue.incGst, served: m.customers.served, lostPct: (m.customers.lost / m.customers.arrivals) * 100,
        spend: m.revenue.incGst / m.customers.served, cogsPct: (m.costOfSales.total / m.revenue.exGst) * 100,
        labourPct: m.labourPercentOfRevenue, marginPct: (profit / m.revenue.exGst) * 100,
      });
    }
    const avg = (k: keyof Row) => rows.reduce((a, r) => a + r[k], 0) / rows.length;
    return { takings: avg("takings"), served: avg("served"), lostPct: avg("lostPct"), spend: avg("spend"), cogsPct: avg("cogsPct"), labourPct: avg("labourPct"), marginPct: avg("marginPct") };
  };

  const cases: { name: string; orig: (p: any) => void; mine: (c: Config) => void }[] = [
    { name: "Baseline", orig: () => {}, mine: () => {} },
    {
      name: "Coffee +20%",
      orig: (p) => { p.prices.coffee *= 1.2; },
      mine: (c) => { c.prices.coffee = Math.round(c.prices.coffee * 12) / 10; },
    },
    {
      name: "One more barista, mornings",
      orig: (p) => { for (const d of Object.keys(p.roster)) p.roster[d].morning.barista += 1; },
      mine: (c) => { c.roster.morning.barista += 1; },
    },
    {
      name: "Close one hour earlier",
      orig: (p) => { for (const d of Object.keys(p.hours)) p.hours[d].closeAt -= 1; },
      mine: (c) => { c.closeAt -= 1; },
    },
  ];

  const fmt = (r: Row) => `$${r.takings.toFixed(0).padStart(6)}  ${r.served.toFixed(0).padStart(5)} served  ${r.lostPct.toFixed(1).padStart(5)}% lost  $${r.spend.toFixed(2)}/head  stock ${r.cogsPct.toFixed(0)}%  wages ${r.labourPct.toFixed(0)}%  margin ${r.marginPct.toFixed(0)}%`;
  let o0: Row | null = null;
  let m0: Row | null = null;
  for (const cs of cases) {
    const o = original(cs.orig);
    const m = live(cs.mine);
    o0 ??= o;
    m0 ??= m;
    const d = (a: Row, b: Row) => `takings ${(((a.takings - b.takings) / b.takings) * 100).toFixed(1)}%, wages ${(a.labourPct - b.labourPct).toFixed(1)} pts, margin ${(a.marginPct - b.marginPct).toFixed(1)} pts`;
    console.log(`\n${cs.name}`);
    console.log(`  original (Marrickville, 20 seeds)  ${fmt(o)}`);
    console.log(`  live     (Surry Hills, 6 seeds)    ${fmt(m)}`);
    if (cs.name !== "Baseline") {
      console.log(`  change vs baseline: original ${d(o, o0)}`);
      console.log(`                      live     ${d(m, m0)}`);
    }
  }
}
main();
