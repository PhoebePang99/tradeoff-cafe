import { CafeSim, Finance, HourStat, finance } from "./engine";
import { BENCHMARKS, Config, DayKey, ON_COSTS, PENALTY, Role, WAGES, dayInfo, fmtClock, fmtTime, money } from "./data";

export interface Insight {
  tone: "good" | "bad" | "info";
  title: string;
  body: string;
}

export interface DayResult {
  day: DayKey;
  cfg: Config;
  f: Finance;
  people: number;
  arrived: number;
  sold: CafeSim["stats"]["sold"];
  hours: HourStat[];
  util: Record<Role, number>;
  paidHours: number;
  queuePeak: number;
  queuePeakAt: number;
  waitMax: number;
  pastryLeft: number;
  occupancy: number;
  insights: Insight[];
}

export function summarise(sim: CafeSim): DayResult {
  const f = finance(sim);
  const st = sim.stats;
  const util = { barista: 0, foh: 0, kitchen: 0 } as Record<Role, number>;
  for (const r of Object.keys(util) as Role[]) util[r] = st.shiftSec[r] ? st.busySec[r] / st.shiftSec[r] : 0;
  const res: DayResult = {
    day: sim.cfg.day,
    cfg: structuredClone(sim.cfg),
    f,
    people: st.people,
    arrived: st.arrivedPeople,
    sold: { ...st.sold },
    hours: st.hours.map((h) => ({ ...h })),
    util,
    paidHours: (st.paidSec.barista + st.paidSec.foh + st.paidSec.kitchen) / 3600,
    queuePeak: st.queuePeak,
    queuePeakAt: st.queuePeakAt,
    waitMax: st.waitMax,
    pastryLeft: sim.pastryLeft,
    occupancy: st.seatCapSec ? st.seatSec / st.seatCapSec : 0,
    insights: [],
  };
  res.insights = insights(sim, res);
  return res;
}

function insights(sim: CafeSim, r: DayResult): Insight[] {
  const out: Insight[] = [];
  const st = sim.stats;
  const f = r.f;
  const type = dayInfo(r.day).type;
  const hourCost = (role: Role) => WAGES[role].base * PENALTY[type] * (1 + ON_COSTS);

  if (f.lostPeople >= 5) {
    let worst = 0;
    st.hours.forEach((h, i) => {
      if (h.lost > st.hours[worst].lost) worst = i;
    });
    const share = Math.round((f.lostPeople / Math.max(1, r.arrived)) * 100);
    const why =
      st.lostNoTable > st.lostQueue + st.lostGaveUp
        ? `Most left because no table was free. More seats, or faster clearing, would have kept them.`
        : `Most left because of the line. One more pair of hands for two hours around ${fmtTime(worst)} costs about ${money(hourCost("barista") * 2)}.`;
    out.push({
      tone: "bad",
      title: `${f.lostPeople} people walked away, about ${money(f.lostRevenue)} in lost sales`,
      body: `That is ${share}% of everyone who came to the door. The worst hour was ${fmtTime(worst)} (${st.hours[worst].lost} lost). ${why}`,
    });
  } else {
    out.push({ tone: "good", title: "Almost nobody walked away", body: `Only ${f.lostPeople} of ${r.arrived} people left without buying. The line never got long enough to scare people off.` });
  }

  if (f.labourPct > BENCHMARKS.labour.hi + 1) {
    const idle = (Object.keys(r.util) as Role[]).filter((k) => st.paidSec[k] > 3600).sort((a, b) => r.util[a] - r.util[b])[0];
    out.push({
      tone: "bad",
      title: `Wages took ${f.labourPct.toFixed(0)}% of sales`,
      body:
        `Coffee shops this size usually sit between ${BENCHMARKS.labour.lo}% and ${BENCHMARKS.labour.hi}%. ` +
        (idle ? `Your ${WAGES[idle].label.toLowerCase()} staff were busy only ${Math.round(r.util[idle] * 100)}% of their paid time, so that is the first place to trim an hour or two.` : ""),
    });
  } else if (f.labourPct > 0 && f.labourPct < BENCHMARKS.labour.lo - 2 && f.lostPeople >= 8) {
    out.push({ tone: "info", title: `Wages were lean at ${f.labourPct.toFixed(0)}% of sales`, body: `That is under the usual ${BENCHMARKS.labour.lo}–${BENCHMARKS.labour.hi}% band, and people were walking away. There is room to add staff at the peak and still come out ahead.` });
  } else if (f.labourPct > 0) {
    out.push({ tone: "good", title: `Wages were ${f.labourPct.toFixed(0)}% of sales`, body: `Inside or close to the usual ${BENCHMARKS.labour.lo}–${BENCHMARKS.labour.hi}% band for coffee shops this size.` });
  }

  if (f.avgWait > 6.5) out.push({ tone: "bad", title: `People waited ${f.avgWait.toFixed(1)} minutes on average`, body: `The longest wait was ${r.waitMax.toFixed(0)} minutes and the line peaked at ${r.queuePeak} at ${fmtClock(r.queuePeakAt)}. Past about six minutes, regulars start going elsewhere.` });
  else out.push({ tone: "good", title: `Average wait was ${f.avgWait.toFixed(1)} minutes`, body: `From joining the line to having their order. The line peaked at ${r.queuePeak} at ${fmtClock(r.queuePeakAt)}.` });

  if (st.pastrySoldOutAt !== null && st.pastryMissed > 2) out.push({ tone: "bad", title: `Pastries sold out at ${fmtClock(st.pastrySoldOutAt)}`, body: `${st.pastryMissed} more would have sold, about ${money(st.pastryMissed * sim.cfg.prices.pastry)}. Order roughly ${sim.cfg.pastryStock + st.pastryMissed} next time.` });
  else if (r.pastryLeft > Math.max(6, sim.cfg.pastryStock * 0.2)) out.push({ tone: "info", title: `${r.pastryLeft} pastries went in the bin`, body: `That is ${money(f.waste)} of waste. Ordering about ${sim.cfg.pastryStock - r.pastryLeft + 3} would have covered the day.` });

  if (st.mealUnavailable > 4) out.push({ tone: "info", title: `${st.mealUnavailable} people asked for food when no cook was on`, body: `About ${money(st.mealUnavailable * sim.cfg.prices.meal * 0.8)} of plates you could not sell. Check which part of the day has no cook rostered.` });

  if (f.profit < 0) out.push({ tone: "bad", title: `The day lost ${money(-f.profit)}`, body: `Sales did not cover wages and the day's share of rent and bills, and that is before you pay yourself.` });
  else if (f.marginPct > 0) out.push({ tone: f.marginPct >= 10 ? "good" : "info", title: `You kept ${f.marginPct.toFixed(0)} cents of each dollar`, body: `${money(f.profit)} left after stock, wages, rent and bills. That is before paying yourself; an owner working the floor would usually draw a wage out of it.` });

  return out.slice(0, 5);
}
