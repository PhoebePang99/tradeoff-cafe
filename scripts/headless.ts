// Runs the cafe day without any rendering, to sanity-check the model's numbers.
// Usage: npx tsx scripts/headless.ts
import { CafeSim, finance } from "../src/sim/engine";
import { DEFAULT_CONFIG, DAYS, Config } from "../src/sim/data";

function run(cfg: Config, label: string) {
  const t0 = Date.now();
  const sim = new CafeSim(cfg);
  sim.runToEnd();
  const f = finance(sim);
  const st = sim.stats;
  const u = (r: "barista" | "foh" | "kitchen") => (st.shiftSec[r] ? Math.round((st.busySec[r] / st.shiftSec[r]) * 100) : 0);
  console.log(
    `${label.padEnd(14)} take $${f.takings.toFixed(0)} ppl ${st.people}/${st.arrivedPeople} lost ${f.lostPeople} (q${st.lostQueue} g${st.lostGaveUp} t${st.lostNoTable}) spend $${f.avgSpendPerson.toFixed(2)} wait ${f.avgWait.toFixed(1)}m max ${st.waitMax.toFixed(0)} ` +
      `cogs ${f.cogsPct.toFixed(0)}% lab ${f.labourPct.toFixed(0)}% ($${f.labour.toFixed(0)}) rent ${f.rentPct.toFixed(0)}% profit $${f.profit.toFixed(0)} (${f.marginPct.toFixed(0)}%) rating ${f.rating.toFixed(1)} util b${u("barista")} f${u("foh")} k${u("kitchen")} qpk ${st.queuePeak} coffee ${st.sold.coffee} meal ${st.sold.meal} pastry ${st.sold.pastry} left ${sim.pastryLeft} occ ${Math.round((st.seatSec / Math.max(1, st.seatCapSec)) * 100)}% ${Date.now() - t0}ms`,
  );
  return f;
}

let wk = 0;
let wp = 0;
for (const d of DAYS) {
  const f = run({ ...DEFAULT_CONFIG, day: d.key }, d.long);
  wk += f.takings;
  wp += f.profit;
}
console.log("WEEK takings", wk.toFixed(0), "profit", wp.toFixed(0));
const c = structuredClone(DEFAULT_CONFIG);
run({ ...c, weather: "rain" }, "rain");
run({ ...c, street: "event" }, "event");
run({ ...c, roster: { ...c.roster, morning: { barista: 1, foh: 0, kitchen: 1 } } }, "1 barista am");
run({ ...c, owner: "off" }, "owner off");
run({ ...c, prices: { ...c.prices, coffee: 7 } }, "coffee $7");
run({ ...c, tables: 4 }, "4 tables");
const none = { barista: 0, foh: 0, kitchen: 0 };
run({ ...c, roster: { morning: none, lunch: none, afternoon: none } }, "owner alone");
