/**
 * Calibration data and defaults for the simulated cafe.
 *
 * Everything here is plain data with no framework imports, so the simulation
 * can be lifted out of Next.js and bundled as a standalone artifact or plugin.
 *
 * Where a number comes from a public source it is listed in SOURCES. Numbers
 * without a source are modelling assumptions carried over from the Tradeoff
 * Cafe assumptions registry (github.com/PhoebePang99/tradeoff-cafe).
 */

export type DayKey = "mon" | "tue" | "wed" | "thu" | "fri" | "sat" | "sun";
export type DayType = "weekday" | "saturday" | "sunday";
export type Role = "barista" | "foh" | "kitchen";
export type Daypart = "morning" | "lunch" | "afternoon";
export type Weather = "sunny" | "overcast" | "rain" | "heat";
export type Street = "normal" | "event" | "roadworks" | "competitor";
export type OwnerMode = "register" | "barista" | "off";
export type Item = "coffee" | "drinks" | "pastry" | "meal";

export interface Config {
  day: DayKey;
  weather: Weather;
  street: Street;
  /** Multiplier on footfall, 0.6 – 1.5. */
  footTraffic: number;
  /** Hours since midnight, in half-hour steps. */
  openAt: number;
  closeAt: number;
  roster: Record<Daypart, Record<Role, number>>;
  owner: OwnerMode;
  /** Menu prices including GST. */
  prices: Record<Item, number>;
  tables: number;
  machineGroups: 2 | 3;
  pastryStock: number;
  rentWeekly: number;
  otherFixedWeekly: number;
  seed: number;
}

export const DAYS: { key: DayKey; short: string; long: string; type: DayType; factor: number }[] = [
  { key: "mon", short: "Mon", long: "Monday", type: "weekday", factor: 0.92 },
  { key: "tue", short: "Tue", long: "Tuesday", type: "weekday", factor: 0.97 },
  { key: "wed", short: "Wed", long: "Wednesday", type: "weekday", factor: 1.0 },
  { key: "thu", short: "Thu", long: "Thursday", type: "weekday", factor: 1.03 },
  { key: "fri", short: "Fri", long: "Friday", type: "weekday", factor: 1.08 },
  { key: "sat", short: "Sat", long: "Saturday", type: "saturday", factor: 1.0 },
  { key: "sun", short: "Sun", long: "Sunday", type: "sunday", factor: 1.0 },
];

export const dayInfo = (k: DayKey) => DAYS.find((d) => d.key === k)!;

/**
 * People walking in per half hour, 05:30 → 18:00, at reference prices in fair
 * weather. Shapes: a commuter spike on weekdays with a lunch bump; a later,
 * broader brunch hill on weekends.
 *
 * Scaled so a default weekday (06:30–15:30) sees roughly 260 people and takes
 * about $2,900 incl. GST — inside the range of Surry Hills cafe listings
 * ($15.5k–$20k a week, 25–30 kg of coffee) and near the $2,500/day national
 * average.
 */
export const CURVE_START = 5.5;
export const ARRIVALS: Record<DayType, number[]> = {
  weekday: [2, 5, 10, 18, 26, 28, 24, 18, 14, 12, 11, 10, 12, 16, 17, 14, 10, 8, 7, 6, 5, 4, 3, 2, 1],
  saturday: [0, 1, 3, 8, 13, 18, 22, 25, 27, 27, 26, 24, 23, 22, 21, 18, 14, 11, 8, 6, 5, 4, 3, 2, 1],
  sunday: [0, 1, 2, 5, 10, 15, 20, 23, 25, 26, 25, 23, 22, 21, 19, 16, 13, 10, 8, 6, 4, 3, 2, 1, 1],
};

/** People per hour walking in at time `h` (hours), before multipliers. */
export function arrivalsPerHour(type: DayType, h: number): number {
  const arr = ARRIVALS[type];
  const f = (h - CURVE_START) * 2 - 0.5; // sample at slot centres, interpolate
  const i = Math.floor(f);
  const a = arr[Math.max(0, Math.min(arr.length - 1, i))];
  const b = arr[Math.max(0, Math.min(arr.length - 1, i + 1))];
  if (h < CURVE_START || h > CURVE_START + arr.length / 2) return 0;
  return (a + (b - a) * (f - i)) * 2;
}

export const WEATHER: Record<Weather, { label: string; traffic: number; dine: number; dwell: number; cold: number; note: string }> = {
  sunny: { label: "Sunny", traffic: 1.0, dine: 0, dwell: 1, cold: 1, note: "A normal fair-weather day." },
  overcast: { label: "Overcast", traffic: 0.95, dine: 0.03, dwell: 1.05, cold: 0.8, note: "Slightly fewer people out walking." },
  rain: { label: "Rain", traffic: 0.78, dine: 0.1, dwell: 1.25, cold: 0.5, note: "Fewer walk-ins; those who come stay longer. No one sits outside." },
  heat: { label: "Heatwave", traffic: 0.9, dine: -0.05, dwell: 0.9, cold: 2.4, note: "Fewer hot coffees, far more cold drinks." },
};

export const STREET: Record<Street, { label: string; traffic: number; note: string }> = {
  normal: { label: "Normal", traffic: 1, note: "An ordinary trading day." },
  event: { label: "Event", traffic: 1.3, note: "A market or festival nearby lifts footfall by about 30%." },
  roadworks: { label: "Roadworks", traffic: 0.8, note: "Footpath works out front cut footfall by about 20%." },
  competitor: { label: "New rival", traffic: 0.88, note: "A new cafe has opened up the street." },
};

export const ITEMS: Record<Item, { label: string; ref: number; cost: number; elasticity: number }> = {
  // ref = going local price incl. GST; cost = unit cost ex GST incl. packaging.
  coffee: { label: "Coffee", ref: 5.8, cost: 1.35, elasticity: -0.35 },
  drinks: { label: "Cold & other drinks", ref: 7.5, cost: 2.2, elasticity: -0.6 },
  pastry: { label: "Pastry", ref: 6.5, cost: 2.7, elasticity: -0.7 },
  meal: { label: "Kitchen plate", ref: 19, cost: 5.6, elasticity: -0.75 },
};

/** Restaurant Industry Award 2020 (MA000119), 2026–27 base hourly rates. */
export const WAGES: Record<Role, { label: string; level: string; base: number }> = {
  barista: { label: "Barista", level: "Level 3", base: 27.97 },
  foh: { label: "Floor", level: "Level 2", base: 27.08 },
  kitchen: { label: "Cook", level: "Level 4", base: 29.45 },
};
/** Casual multipliers, inclusive of the 25% casual loading. */
export const PENALTY: Record<DayType, number> = { weekday: 1.25, saturday: 1.5, sunday: 1.75 };
/** Super guarantee 12% + indicative workers compensation 2%. */
export const ON_COSTS = 0.14;
export const GST = 0.1;
export const CARD_FEE = 0.011 * 0.9;
export const MACHINE_UPGRADE_WEEKLY = 60;
export const CUPS_PER_KG = 58;

export const DAYPARTS: { key: Daypart; label: string; until: number }[] = [
  { key: "morning", label: "Morning", until: 11 },
  { key: "lunch", label: "Lunch", until: 14 },
  { key: "afternoon", label: "Afternoon", until: 24 },
];
export function daypartAt(h: number): Daypart {
  return h < 11 ? "morning" : h < 14 ? "lunch" : "afternoon";
}

/** ATO small business benchmarks, coffee shops, turnover above $600k. */
export const BENCHMARKS = {
  cogs: { lo: 33, hi: 38, label: "Cost of goods" },
  labour: { lo: 27, hi: 35, label: "Wages" },
  rent: { lo: 6, hi: 10, label: "Rent" },
};

export const DEFAULT_CONFIG: Config = {
  day: "wed",
  weather: "sunny",
  street: "normal",
  footTraffic: 1,
  openAt: 6.5,
  closeAt: 15.5,
  roster: {
    morning: { barista: 1, foh: 0, kitchen: 1 },
    lunch: { barista: 1, foh: 1, kitchen: 1 },
    afternoon: { barista: 1, foh: 0, kitchen: 0 },
  },
  owner: "register",
  prices: { coffee: 5.8, drinks: 7.5, pastry: 6.5, meal: 19 },
  tables: 10,
  machineGroups: 2,
  pastryStock: 36,
  rentWeekly: 1250,
  otherFixedWeekly: 1300,
  seed: 20261125,
};

export const SOURCES: { label: string; detail: string; url: string }[] = [
  {
    label: "Surry Hills cafe listings",
    detail: "Seller-reported: about $15.5k a week on 25 kg of coffee over six days, rent about $915 a week; another at $18k–$20k a week with rent $1,164. Used to scale daily footfall and rent.",
    url: "https://bsale.com.au/listing/eastern-suburbs-cafe-6-surry-hills-nsw-650708",
  },
  {
    label: "ATO small business benchmarks: coffee shops",
    detail: "2023–24 returns. Cost of sales 33–38%, labour 27–35%, rent 6–10% of turnover for shops above $600k. Shown as the target bands.",
    url: "https://www.ato.gov.au/businesses-and-organisations/income-deductions-and-concessions/small-business-benchmarks/in-detail/coffee-shops",
  },
  {
    label: "Australian cafe averages",
    detail: "A typical cafe takes about $2,500 a day (roughly $732k a year) with around five full-time-equivalent staff.",
    url: "https://www.beanscenemag.com.au/australias-cafe-boom-reaching-critical-mass/",
  },
  {
    label: "Sydney flat white price, 2026",
    detail: "Reports range from just under $5 to about $6.50; the model uses $5.80 as the going local price.",
    url: "https://www.commbank.com.au/articles/newsroom/2026/01/why-coffee-is-still-getting-more-expensive.html",
  },
  {
    label: "Restaurant Industry Award 2020 (MA000119)",
    detail: "2026–27 base rates: Level 2 $27.08, Level 3 $27.97, Level 4 $29.45. Casual multipliers 1.25 weekdays, 1.5 Saturday, 1.75 Sunday. Super 12%.",
    url: "https://www.fairwork.gov.au/employment-conditions/awards/awards-summary/ma000119-summary",
  },
  {
    label: "Tradeoff Cafe assumptions registry",
    detail: "Service speeds (about 45 coffees per barista hour, 28 plates per cook hour), price elasticities and queue walk-away behaviour are modelling assumptions carried over from the original project.",
    url: "https://github.com/PhoebePang99/tradeoff-cafe/blob/main/docs/ASSUMPTIONS.md",
  },
];

export function fmtTime(h: number): string {
  const hh = Math.floor(h + 1e-6);
  const mm = Math.round((h - hh) * 60);
  const ap = hh >= 12 ? "pm" : "am";
  const h12 = ((hh + 11) % 12) + 1;
  return `${h12}:${mm.toString().padStart(2, "0")}${ap}`;
}
export function fmtClock(sec: number): string {
  return fmtTime(Math.floor(sec / 60) / 60);
}
export const money = (n: number, dp = 0) =>
  (n < 0 ? "−$" : "$") + Math.abs(n).toLocaleString("en-AU", { minimumFractionDigits: dp, maximumFractionDigits: dp });
