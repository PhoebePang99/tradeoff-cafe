/**
 * Agent-based cafe day. Each customer party and staff member is an agent that
 * walks the floor plan; queues, tickets and table turns emerge from what the
 * agents do. Framework-free: step(dt) advances the day, everything else reads.
 */

import {
  CARD_FEE,
  Config,
  DayType,
  GST,
  ITEMS,
  Item,
  MACHINE_UPGRADE_WEEKLY,
  ON_COSTS,
  PENALTY,
  Role,
  STREET,
  WAGES,
  WEATHER,
  arrivalsPerHour,
  dayInfo,
  daypartAt,
  fmtClock,
} from "./data";
import {
  BARISTA_SPOTS,
  COFFEE_PASS_FLOOR,
  COFFEE_PASS_STAFF,
  COOK_PREP,
  COOK_STOVE,
  DOOR_OUT,
  EXITS,
  FOH_SPOTS,
  MEAL_PASS_FLOOR,
  MEAL_PASS_STAFF,
  Nav,
  PICKUP_SPOTS,
  QUEUE_CAP,
  REG_STAFF,
  TABLES,
  TableDef,
  Vec,
  queueSpot,
} from "./layout";

const CUST_SPEED = 0.24; // tiles per simulated second (slowed so motion reads)
const STAFF_SPEED = 0.3;
const SETUP = 30 * 60;
/** Scales the arrival curves so a default week lands inside the Surry Hills listing range. */
const BASE_FOOTFALL = 0.77;

export type CustState =
  | "arriving"
  | "balking"
  | "queue"
  | "ordering"
  | "waitPickup"
  | "toTable"
  | "seated"
  | "collecting"
  | "returning"
  | "eating"
  | "leaving"
  | "passing";

export interface Ticket {
  id: number;
  cust: Customer;
  kind: "coffee" | "meal";
  total: number;
  claimed: number;
  done: number;
  ready: boolean;
  readyAt: number;
  delivered: boolean;
  runner: Staff | null;
}

interface Mover extends Vec {
  path: Vec[];
  speed: number;
  moving: boolean;
  walked: number;
}

export interface Customer extends Mover {
  id: number;
  kind: "takeaway" | "dinein";
  size: number;
  state: CustState;
  order: Record<Item, number>;
  spend: number;
  tArrive: number;
  tJoin: number;
  tOrdered: number;
  patience: number;
  qIndex: number;
  pickupIdx: number;
  table: TableState | null;
  tickets: Ticket[];
  until: number;
  bubble: { kind: "order" | "balk" | "happy" | "sad" | "wait"; until: number } | null;
  hasCup: boolean;
  exit: Vec;
  tint: number;
  /** This party's own dice: what they want and how fussy they are. */
  rng: () => number;
}

export type TaskType = "order" | "coffee" | "meal" | "deliver" | "bus";
export interface Task {
  type: TaskType;
  step: number;
  cust?: Customer;
  ticket?: Ticket;
  tickets?: Ticket[];
  table?: TableState;
  station?: number;
}

export interface Staff extends Mover {
  id: number;
  role: Role;
  isOwner: boolean;
  slot: number;
  state: "arriving" | "idle" | "work" | "leaving";
  task: Task | null;
  workStart: number;
  workEnd: number;
  leaveFlag: boolean;
  home: Vec;
  carrying: boolean;
  busySec: number;
  shiftSec: number;
}

export interface TableState {
  def: TableDef;
  state: "free" | "taken" | "dirty";
  party: Customer | null;
  served: boolean;
  busClaimed: boolean;
  dirtyAt: number;
}

export interface Fx {
  x: number;
  y: number;
  text: string;
  t0: number;
  tone: "good" | "bad";
}
export interface LogEvent {
  t: number;
  text: string;
  tone: "info" | "good" | "bad";
}

export interface HourStat {
  revenue: number;
  served: number;
  arrived: number;
  lost: number;
  queuePeak: number;
}

export interface Stats {
  revenue: number; // incl. GST
  parties: number;
  people: number;
  arrivedPeople: number;
  sold: Record<Item, number>;
  lostQueue: number;
  lostGaveUp: number;
  lostNoTable: number;
  mealUnavailable: number;
  pastrySoldOutAt: number | null;
  pastryMissed: number;
  waitSum: number;
  waitCount: number;
  waitMax: number;
  waitUnder5: number;
  ratingSum: number;
  ratingCount: number;
  labourCost: number;
  paidSec: Record<Role, number>;
  busySec: Record<Role, number>;
  shiftSec: Record<Role, number>;
  seatSec: number;
  seatCapSec: number;
  tableTurns: number;
  queuePeak: number;
  queuePeakAt: number;
  hours: HourStat[];
  queueSeries: number[]; // one sample a minute from startT
}

function mulberry(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const newHour = (): HourStat => ({ revenue: 0, served: 0, arrived: 0, lost: 0, queuePeak: 0 });

export class CafeSim {
  cfg: Config;
  dayType: DayType;
  t: number;
  startT: number;
  openT: number;
  closeT: number;
  phase: "setup" | "open" | "closing" | "done" = "setup";
  customers: Customer[] = [];
  staff: Staff[] = [];
  tables: TableState[] = [];
  queue: Customer[] = [];
  coffeeTickets: Ticket[] = [];
  mealTickets: Ticket[] = [];
  stations: (Staff | null)[] = [];
  registerBy: Staff | null = null;
  pastryLeft: number;
  fx: Fx[] = [];
  log: LogEvent[] = [];
  stats: Stats;
  nav: Nav;
  private rng: () => number; // service times
  private rngA: () => number; // who arrives and when: unaffected by how the cafe is run
  private rngP: () => number; // passers-by, cosmetic
  private nextId = 1;
  private pickupUsed: boolean[] = PICKUP_SPOTS.map(() => false);
  private lastMinute = -1;
  private lostLogged = 0;
  private queueOutLogged = false;

  constructor(cfg: Config) {
    this.cfg = structuredClone(cfg);
    this.dayType = dayInfo(cfg.day).type;
    const seed = cfg.seed + cfg.day.charCodeAt(0) * 31 + cfg.day.charCodeAt(1) * 7;
    this.rngA = mulberry(seed);
    this.rng = mulberry(seed ^ 0x9e3779b9);
    this.rngP = mulberry(seed ^ 0x51ed270b);
    this.openT = cfg.openAt * 3600;
    this.closeT = Math.max(cfg.closeAt, cfg.openAt + 1) * 3600;
    this.startT = this.openT - SETUP;
    this.t = this.startT;
    this.nav = new Nav(cfg.tables);
    this.tables = TABLES.slice(0, cfg.tables).map((def) => ({ def, state: "free", party: null, served: false, busClaimed: false, dirtyAt: 0 }));
    this.stations = Array(cfg.machineGroups).fill(null);
    this.pastryLeft = cfg.pastryStock;
    const z = () => ({ barista: 0, foh: 0, kitchen: 0 });
    this.stats = {
      revenue: 0, parties: 0, people: 0, arrivedPeople: 0,
      sold: { coffee: 0, drinks: 0, pastry: 0, meal: 0 },
      lostQueue: 0, lostGaveUp: 0, lostNoTable: 0, mealUnavailable: 0, pastrySoldOutAt: null, pastryMissed: 0,
      waitSum: 0, waitCount: 0, waitMax: 0, waitUnder5: 0, ratingSum: 0, ratingCount: 0,
      labourCost: 0, paidSec: z(), busySec: z(), shiftSec: z(),
      seatSec: 0, seatCapSec: 0, tableTurns: 0, queuePeak: 0, queuePeakAt: 0,
      hours: Array.from({ length: 24 }, newHour),
      queueSeries: [],
    };
    this.say("Staff arrive to set up", "info");
    this.reconcileRoster();
  }

  // ------------------------------------------------------------ config edits

  /** Apply edits mid-day. Hours, day and seed only take effect on restart. */
  setConfig(next: Config) {
    const prev = this.cfg;
    this.cfg = structuredClone(next);
    this.cfg.day = prev.day;
    this.cfg.seed = prev.seed;
    this.cfg.openAt = prev.openAt;
    if (this.phase === "setup" || this.phase === "open") this.closeT = Math.max(next.closeAt * 3600, this.t + 60, this.openT + 3600);
    if (next.tables !== prev.tables) {
      this.nav = new Nav(next.tables);
      const defs = TABLES.slice(0, next.tables);
      this.tables = this.tables.filter((tb) => tb.def.id < 1e9 && (defs.includes(tb.def) || tb.state !== "free"));
      for (const def of defs) if (!this.tables.some((tb) => tb.def === def)) this.tables.push({ def, state: "free", party: null, served: false, busClaimed: false, dirtyAt: 0 });
    }
    if (next.machineGroups !== prev.machineGroups) {
      const st = Array<Staff | null>(next.machineGroups).fill(null);
      this.stations.forEach((s, i) => { if (i < st.length) st[i] = s; });
      this.stations = st;
    }
    if (next.pastryStock !== prev.pastryStock) this.pastryLeft = Math.max(0, this.pastryLeft + next.pastryStock - prev.pastryStock);
    this.reconcileRoster();
  }

  // ------------------------------------------------------------------ helpers

  private say(text: string, tone: LogEvent["tone"] = "info") {
    this.log.push({ t: this.t, text, tone });
    if (this.log.length > 200) this.log.shift();
  }
  private logn(mean: number, cv = 0.3, rng: () => number = this.rng) {
    // lognormal with given mean and coefficient of variation
    const s2 = Math.log(1 + cv * cv);
    const u = Math.max(1e-9, rng());
    const v = rng();
    const z = Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
    return mean * Math.exp(z * Math.sqrt(s2) - s2 / 2);
  }
  private go(m: Mover, to: Vec) {
    m.path = this.nav.path(m, to);
    m.moving = m.path.length > 0;
  }
  private advance(m: Mover, dt: number) {
    let left = m.speed * dt;
    while (left > 0 && m.path.length) {
      const p = m.path[0];
      const dx = p.x - m.x;
      const dy = p.y - m.y;
      const d = Math.hypot(dx, dy);
      if (d <= left) {
        m.x = p.x;
        m.y = p.y;
        m.path.shift();
        left -= d;
        m.walked += d;
      } else {
        m.x += (dx / d) * left;
        m.y += (dy / d) * left;
        m.walked += left;
        left = 0;
      }
    }
    m.moving = m.path.length > 0;
  }
  private hour() {
    return this.stats.hours[Math.min(23, Math.floor(this.t / 3600))];
  }
  get onFloor() {
    return this.staff.filter((s) => s.state !== "arriving" && s.state !== "leaving");
  }
  private has(role: Role) {
    return this.staff.some((s) => s.role === role && s.state !== "leaving" && !s.leaveFlag);
  }
  get kitchenOpen() {
    return this.has("kitchen");
  }
  get avgSpendPerPerson() {
    return this.stats.people > 5 ? this.stats.revenue / this.stats.people : 11.5;
  }
  get lostPeople() {
    return this.stats.lostQueue + this.stats.lostGaveUp + this.stats.lostNoTable;
  }
  /** Expected minutes from joining the queue to holding a coffee. */
  expectedWaitMin() {
    const cashiers = 1;
    const baristas = Math.max(0.4, Math.min(this.cfg.machineGroups, this.staff.filter((s) => s.role === "barista" && s.state !== "leaving").length));
    const pending = this.coffeeTickets.reduce((a, tk) => a + (tk.total - tk.done), 0);
    return (this.queue.length * 48) / cashiers / 60 + (pending * 68) / baristas / 60;
  }

  // ------------------------------------------------------------------- roster

  private desired(role: Role): number {
    if (this.phase === "done") return 0;
    const h = Math.min(Math.max(this.t, this.openT), this.closeT - 1) / 3600;
    let n = this.cfg.roster[daypartAt(h)][role];
    if (role === "barista") n = Math.min(n, 3);
    return n;
  }

  private spawnStaff(role: Role, isOwner: boolean) {
    const start = EXITS[this.rng() < 0.5 ? 0 : 1];
    const s: Staff = {
      id: this.nextId++, role, isOwner, slot: 0, x: start.x, y: start.y, path: [], speed: STAFF_SPEED, moving: false, walked: 0,
      state: "arriving", task: null, workStart: 0, workEnd: 0, leaveFlag: false, home: { ...REG_STAFF }, carrying: false, busySec: 0, shiftSec: 0,
    };
    this.staff.push(s);
    this.assignHomes();
    this.go(s, s.home);
    return s;
  }

  private assignHomes() {
    const used: Record<Role, number> = { barista: 0, foh: 0, kitchen: 0 };
    const sorted = [...this.staff].sort((a, b) => Number(b.isOwner) - Number(a.isOwner) || a.id - b.id);
    for (const s of sorted) {
      if (s.state === "leaving") continue;
      const i = used[s.role]++;
      s.slot = i;
      const list = s.role === "barista" ? BARISTA_SPOTS : s.role === "foh" ? FOH_SPOTS : COOK_STOVE;
      s.home = list[Math.min(i, list.length - 1)];
    }
  }

  private reconcileRoster() {
    const ownerRole: Role | null = this.cfg.owner === "register" ? "foh" : this.cfg.owner === "barista" ? "barista" : null;
    const owner = this.staff.find((s) => s.isOwner && s.state !== "leaving");
    if (this.phase !== "done") {
      if (owner && owner.role !== ownerRole) owner.leaveFlag = true;
      else if (owner) owner.leaveFlag = false;
      if (ownerRole && !this.staff.some((s) => s.isOwner && s.role === ownerRole && s.state !== "leaving")) this.spawnStaff(ownerRole, true);
    }
    for (const role of ["barista", "foh", "kitchen"] as Role[]) {
      const want = this.desired(role);
      const here = this.staff.filter((s) => s.role === role && !s.isOwner && s.state !== "leaving" && !s.leaveFlag);
      const flagged = this.staff.filter((s) => s.role === role && !s.isOwner && s.state !== "leaving" && s.leaveFlag);
      let n = here.length;
      while (n < want && flagged.length) {
        flagged.pop()!.leaveFlag = false;
        n++;
      }
      if (n < want && this.t > this.startT + 5 && this.phase !== "closing") this.say(`${want - n === 1 ? "A" : want - n} ${WAGES[role].label.toLowerCase()}${want - n === 1 ? "" : "s"} start${want - n === 1 ? "s" : ""} a shift`, "info");
      while (n < want) {
        this.spawnStaff(role, false);
        n++;
      }
      for (let i = here.length - 1; i >= 0 && n > want; i--, n--) here[i].leaveFlag = true;
    }
  }

  // ---------------------------------------------------------------- customers

  private spawnParty(passer = false) {
    const rr = passer ? this.rngP : this.rngA;
    const st = this.stats;
    const h = this.t / 3600;
    const wx = WEATHER[this.cfg.weather];
    const weekend = this.dayType !== "weekday";
    let dine = weekend ? 0.52 : h < 10.5 ? 0.24 : h < 14 ? 0.42 : 0.38;
    dine = Math.max(0.05, Math.min(0.85, dine + wx.dine));
    const kind = rr() < dine ? "dinein" : "takeaway";
    const r = rr();
    const size = kind === "takeaway" ? (r < 0.86 ? 1 : 2) : r < 0.34 ? 1 : r < 0.8 ? 2 : r < 0.92 ? 3 : 4;
    const side = rr() < 0.5 ? 0 : 1;
    const c: Customer = {
      id: this.nextId++, kind, size, state: passer ? "passing" : "arriving",
      x: EXITS[side].x, y: EXITS[side].y + (rr() - 0.5) * 0.9, path: [], speed: CUST_SPEED * (0.9 + rr() * 0.25), moving: false, walked: 0,
      order: { coffee: 0, drinks: 0, pastry: 0, meal: 0 }, spend: 0,
      tArrive: this.t, tJoin: 0, tOrdered: 0, patience: this.logn(7.5 * 60, 0.35, rr), rng: mulberry(Math.floor(rr() * 2147483647)), qIndex: -1, pickupIdx: -1, table: null, tickets: [],
      until: 0, bubble: null, hasCup: false, exit: EXITS[1 - side], tint: Math.floor(rr() * 4),
    };
    if (passer) {
      c.size = rr() < 0.8 ? 1 : 2;
      c.exit = { x: c.exit.x, y: c.y };
      this.go(c, c.exit);
    } else {
      st.arrivedPeople += size;
      this.hour().arrived += size;
      this.go(c, { x: DOOR_OUT.x + (side ? 0.5 : -0.5), y: DOOR_OUT.y });
    }
    this.customers.push(c);
  }

  private lose(c: Customer, why: "queue" | "gaveUp" | "noTable") {
    const st = this.stats;
    if (why === "queue") st.lostQueue += c.size;
    else if (why === "gaveUp") st.lostGaveUp += c.size;
    else st.lostNoTable += c.size;
    this.hour().lost += c.size;
    c.bubble = { kind: "balk", until: this.t + 40 };
    this.rate(1.5, c.size);
    const total = this.lostPeople;
    if (total >= this.lostLogged + 5 || this.lostLogged === 0) {
      this.lostLogged = total;
      const reason = why === "queue" ? "the queue looked too long" : why === "gaveUp" ? "they gave up waiting in line" : "there was no table free";
      this.say(total <= c.size ? `First walk-out: ${reason}` : `${total} people have walked away; latest because ${reason}`, "bad");
    }
  }

  private rate(stars: number, n: number) {
    this.stats.ratingSum += stars * n;
    this.stats.ratingCount += n;
  }

  private freeTable(size: number): TableState | null {
    let best: TableState | null = null;
    for (const tb of this.tables) {
      if (tb.state !== "free" || tb.def.seats.length < size) continue;
      if (tb.def.outdoor && this.cfg.weather === "rain") continue;
      if (tb.def.id >= this.cfg.tables && TABLES.indexOf(tb.def) >= this.cfg.tables) continue;
      if (!best || tb.def.seats.length < best.def.seats.length) best = tb;
    }
    return best;
  }

  private atDoor(c: Customer) {
    if (this.phase !== "open") return this.leave(c);
    const w = this.expectedWaitMin();
    const pBalk = 1 / (1 + Math.exp(-0.9 * (w - 6.5)));
    if (this.queue.length >= QUEUE_CAP || c.rng() < pBalk) {
      this.lose(c, "queue");
      c.state = "balking";
      c.until = this.t + 25;
      return;
    }
    if (c.kind === "dinein" && !this.freeTable(c.size)) {
      if (c.rng() < 0.45) {
        this.lose(c, "noTable");
        c.state = "balking";
        c.until = this.t + 25;
        return;
      }
      c.kind = "takeaway";
    }
    c.state = "queue";
    c.tJoin = this.t;
    this.queue.push(c);
    if (this.queue.length > this.stats.queuePeak) {
      this.stats.queuePeak = this.queue.length;
      this.stats.queuePeakAt = this.t;
    }
    if (this.queue.length > 10 && !this.queueOutLogged) {
      this.queueOutLogged = true;
      this.say("The queue is out the door", "bad");
    }
  }

  private leave(c: Customer) {
    c.state = "leaving";
    if (c.pickupIdx >= 0) {
      this.pickupUsed[c.pickupIdx] = false;
      c.pickupIdx = -1;
    }
    this.go(c, c.exit);
  }

  private buildOrder(c: Customer) {
    const p = this.cfg.prices;
    const wx = WEATHER[this.cfg.weather];
    const h = this.t / 3600;
    const weekend = this.dayType !== "weekday";
    const k = (it: Item) => Math.pow(p[it] / ITEMS[it].ref, ITEMS[it].elasticity);
    const o = c.order;
    for (let i = 0; i < c.size; i++) {
      const pCold = Math.min(0.6, 0.13 * wx.cold * k("drinks"));
      const pCoffee = Math.min(0.98, (h < 11 ? 0.94 : 0.84) * k("coffee") * (this.cfg.weather === "heat" ? 0.85 : 1));
      if (c.rng() < pCoffee) o.coffee++;
      if (c.rng() < pCold) o.drinks++;
      let pMeal = c.kind === "dinein" ? (weekend ? 0.68 : h < 10.5 ? 0.42 : h < 14.2 ? 0.66 : 0.25) : h < 10.5 ? 0.07 : h < 14.2 ? 0.24 : 0.06;
      pMeal = Math.min(0.9, pMeal * k("meal"));
      let wantsPastry = c.rng() < Math.min(0.6, (c.kind === "dinein" ? 0.16 : 0.2) * k("pastry"));
      if (c.rng() < pMeal) {
        if (this.kitchenOpen) o.meal++;
        else {
          this.stats.mealUnavailable++;
          if (c.rng() < 0.5) wantsPastry = true;
        }
      }
      if (wantsPastry) {
        if (this.pastryLeft > 0) {
          o.pastry++;
          this.pastryLeft--;
          if (this.pastryLeft === 0) {
            this.stats.pastrySoldOutAt = this.t;
            this.say("Pastry case is empty", "bad");
          }
        } else this.stats.pastryMissed++;
      }
    }
    if (o.coffee + o.drinks + o.pastry + o.meal === 0) o.coffee = 1;
    c.spend = o.coffee * p.coffee + o.drinks * p.drinks + o.pastry * p.pastry + o.meal * p.meal;
  }

  private completeOrder(c: Customer) {
    const st = this.stats;
    this.buildOrder(c);
    this.queue.splice(this.queue.indexOf(c), 1);
    c.tOrdered = this.t;
    c.bubble = null;
    st.revenue += c.spend;
    st.parties++;
    st.people += c.size;
    for (const it of Object.keys(c.order) as Item[]) st.sold[it] += c.order[it];
    const hr = this.hour();
    hr.revenue += c.spend;
    hr.served += c.size;
    this.fx.push({ x: c.x, y: c.y, text: `+$${c.spend.toFixed(2)}`, t0: this.t, tone: "good" });
    const mk = (kind: "coffee" | "meal", total: number) => {
      const tk: Ticket = { id: this.nextId++, cust: c, kind, total, claimed: 0, done: 0, ready: false, readyAt: 0, delivered: false, runner: null };
      c.tickets.push(tk);
      (kind === "coffee" ? this.coffeeTickets : this.mealTickets).push(tk);
    };
    if (c.order.coffee) mk("coffee", c.order.coffee);
    if (c.order.meal) mk("meal", c.order.meal);

    if (c.kind === "dinein") {
      const tb = this.freeTable(c.size);
      if (tb) {
        tb.state = "taken";
        tb.party = c;
        tb.served = false;
        c.table = tb;
        c.state = "toTable";
        this.go(c, tb.def.seats[0]);
        return;
      }
      c.kind = "takeaway";
    }
    if (!c.tickets.length) {
      this.served(c);
      c.hasCup = c.order.drinks > 0;
      this.leave(c);
      return;
    }
    let idx = this.pickupUsed.indexOf(false);
    if (idx < 0) idx = Math.floor(this.rng() * PICKUP_SPOTS.length);
    else {
      this.pickupUsed[idx] = true;
      c.pickupIdx = idx;
    }
    c.state = "waitPickup";
    const s = PICKUP_SPOTS[idx];
    this.go(c, { x: s.x + (c.pickupIdx < 0 ? this.rng() - 0.5 : 0), y: s.y + (c.pickupIdx < 0 ? 1.4 : 0) });
  }

  private served(c: Customer) {
    const st = this.stats;
    const wait = (this.t - c.tJoin) / 60;
    st.waitSum += wait * c.size;
    st.waitCount += c.size;
    st.waitMax = Math.max(st.waitMax, wait);
    const good = c.kind === "takeaway" ? 4.5 : 9;
    const bad = c.kind === "takeaway" ? 14 : 26;
    if (wait <= (c.kind === "takeaway" ? 5 : 10)) st.waitUnder5 += c.size;
    const stars = wait <= good ? 5 : Math.max(1, 5 - (4 * (wait - good)) / (bad - good));
    this.rate(stars, c.size);
    c.bubble = { kind: stars >= 4 ? "happy" : stars < 2.5 ? "sad" : "wait", until: this.t + (stars >= 4 ? 20 : 45) };
  }

  private stepCustomer(c: Customer, dt: number) {
    if (c.moving) this.advance(c, dt);
    if (c.bubble && this.t > c.bubble.until) c.bubble = null;
    switch (c.state) {
      case "arriving":
        if (!c.moving) this.atDoor(c);
        break;
      case "balking":
        if (this.t >= c.until) this.leave(c);
        break;
      case "queue": {
        const i = this.queue.indexOf(c);
        if (i !== c.qIndex) {
          c.qIndex = i;
          this.go(c, queueSpot(i));
        }
        if (this.t - c.tJoin > c.patience && !(i === 0 && this.registerBy)) {
          this.queue.splice(i, 1);
          this.lose(c, "gaveUp");
          this.leave(c);
        }
        break;
      }
      case "waitPickup":
        if (!c.moving && c.tickets.every((tk) => tk.ready)) {
          for (const tk of c.tickets) tk.delivered = true;
          c.hasCup = true;
          this.served(c);
          this.leave(c);
        } else if (!c.bubble && this.t - c.tOrdered > 300) c.bubble = { kind: "wait", until: this.t + 30 };
        break;
      case "toTable":
        if (!c.moving) {
          c.state = "seated";
          this.checkSeated(c);
        }
        break;
      case "seated": {
        this.stats.seatSec += c.size * dt;
        // collect it yourself if nobody is running food
        const stuck = c.tickets.find((tk) => tk.ready && !tk.delivered && !tk.runner && (this.t - tk.readyAt > 170 || !this.runnersOnFloor()));
        if (stuck) {
          c.state = "collecting";
          this.go(c, stuck.kind === "coffee" ? COFFEE_PASS_FLOOR : MEAL_PASS_FLOOR);
        }
        break;
      }
      case "collecting":
        if (!c.moving) {
          for (const tk of c.tickets) if (tk.ready && !tk.runner) tk.delivered = true;
          c.hasCup = true;
          c.state = "returning";
          this.go(c, c.table!.def.seats[0]);
        }
        break;
      case "returning":
        if (!c.moving) {
          c.state = "seated";
          c.hasCup = false;
          this.checkSeated(c);
        }
        break;
      case "eating":
        this.stats.seatSec += c.size * dt;
        if (this.t >= c.until) {
          const tb = c.table!;
          tb.state = "dirty";
          tb.party = null;
          tb.dirtyAt = this.t;
          tb.busClaimed = false;
          this.stats.tableTurns++;
          c.table = null;
          this.leave(c);
        }
        break;
      case "leaving":
      case "passing":
        break;
    }
  }

  private runnersOnFloor() {
    return this.staff.some((s) => s.role === "foh" && s.state !== "leaving" && s.state !== "arriving");
  }

  /** Called when something reaches a seated party. */
  checkSeated(c: Customer) {
    if (c.state !== "seated" || !c.table) return;
    if (c.tickets.some((tk) => tk.delivered)) c.table.served = true;
    if (!c.tickets.every((tk) => tk.delivered)) return;
    c.table.served = true;
    this.served(c);
    const base = c.order.meal ? 27 : 15;
    let dur = this.logn(base * 60, 0.3) * (1 + 0.1 * (c.size - 1)) * WEATHER[this.cfg.weather].dwell;
    if (this.phase !== "open") dur = Math.min(dur, 12 * 60);
    c.until = this.t + dur;
    c.state = "eating";
  }

  // -------------------------------------------------------------------- staff

  private work(s: Staff, seconds: number) {
    s.state = "work";
    s.workStart = this.t;
    s.workEnd = this.t + seconds;
  }

  private pendingDrinks() {
    let n = 0;
    for (const tk of this.coffeeTickets) n += tk.total - tk.claimed;
    return n;
  }

  private pickTask(s: Staff): Task | null {
    const front = this.queue[0];
    const orderReady = !!front && !this.registerBy && front.state === "queue" && !front.moving && front.qIndex === 0 && this.phase !== "setup";
    const delivery = () => {
      let best: Ticket | null = null;
      for (const list of [this.coffeeTickets, this.mealTickets])
        for (const tk of list)
          if (tk.ready && !tk.delivered && !tk.runner && tk.cust.kind === "dinein" && (tk.cust.state === "seated" || tk.cust.state === "toTable"))
            if (!best || tk.readyAt < best.readyAt) best = tk;
      return best;
    };
    const deliverTask = (tk: Ticket): Task => {
      const tickets = tk.cust.tickets.filter((x) => x.ready && !x.delivered && !x.runner);
      for (const x of tickets) x.runner = s;
      return { type: "deliver", step: 0, cust: tk.cust, tickets };
    };
    const bus = (): Task | null => {
      const tb = this.tables.filter((x) => x.state === "dirty" && !x.busClaimed).sort((a, b) => a.dirtyAt - b.dirtyAt)[0];
      if (!tb) return null;
      tb.busClaimed = true;
      return { type: "bus", step: 0, table: tb };
    };
    const order = (): Task => {
      this.registerBy = s;
      front.state = "ordering";
      front.bubble = { kind: "order", until: this.t + 600 };
      return { type: "order", step: 0, cust: front };
    };
    const coffee = (): Task | null => {
      const station = this.stations.indexOf(null);
      if (station < 0) return null;
      const tk = this.coffeeTickets.find((x) => x.claimed < x.total);
      if (!tk) return null;
      tk.claimed++;
      this.stations[station] = s;
      return { type: "coffee", step: 0, ticket: tk, station };
    };

    if (s.role === "foh") {
      const d = delivery();
      if (d && this.t - d.readyAt > 100) return deliverTask(d);
      if (orderReady) return order();
      if (d) return deliverTask(d);
      if (!this.has("barista")) {
        const c = coffee();
        if (c) return c;
      }
      return bus();
    }
    if (s.role === "barista") {
      const hasFoh = this.has("foh");
      const pending = this.pendingDrinks();
      if (!hasFoh && orderReady && (pending < 4 || this.queue.length > pending + 2)) return order();
      const c = coffee();
      if (c) return c;
      if (!hasFoh) {
        if (orderReady) return order();
        const d = delivery();
        if (d) return deliverTask(d);
        return bus();
      }
      if (orderReady) return order();
      if (this.tables.some((x) => x.state === "dirty" && !x.busClaimed && this.t - x.dirtyAt > 240)) return bus();
      return null;
    }
    // kitchen
    const tk = this.mealTickets.find((x) => x.claimed < x.total);
    if (tk) {
      tk.claimed++;
      return { type: "meal", step: 0, ticket: tk };
    }
    return null;
  }

  /** Advance a task whose current walk or work step has just finished. */
  private nextStep(s: Staff): void {
    const tk = s.task!;
    switch (tk.type) {
      case "order":
        if (tk.step === 0) {
          tk.step = 1;
          if (Math.hypot(s.x - REG_STAFF.x, s.y - REG_STAFF.y) > 0.3) return this.go(s, REG_STAFF);
        }
        if (tk.step === 1) {
          tk.step = 2;
          const c = tk.cust!;
          return this.work(s, this.logn(34 + 7 * (c.size - 1), 0.3) * (s.role === "barista" ? 1.2 : 1));
        }
        this.registerBy = null;
        this.completeOrder(tk.cust!);
        break;
      case "coffee": {
        const spot = BARISTA_SPOTS[tk.station!];
        if (tk.step === 0) {
          tk.step = 1;
          if (Math.hypot(s.x - spot.x, s.y - spot.y) > 0.3) return this.go(s, spot);
        }
        if (tk.step === 1) {
          tk.step = 2;
          return this.work(s, this.logn(s.role === "barista" ? 78 : 170, 0.25));
        }
        const t = tk.ticket!;
        t.done++;
        if (t.claimed < t.total) {
          t.claimed++;
          tk.step = 1;
          return this.nextStep(s);
        }
        this.stations[tk.station!] = null;
        if (t.done >= t.total) this.ticketReady(t);
        break;
      }
      case "meal": {
        const dur = this.logn(128, 0.3);
        if (tk.step === 0) { tk.step = 1; return this.go(s, COOK_PREP[Math.min(s.slot, 2)]); }
        if (tk.step === 1) { tk.step = 2; return this.work(s, dur * 0.3); }
        if (tk.step === 2) { tk.step = 3; return this.go(s, COOK_STOVE[Math.min(s.slot, 2)]); }
        if (tk.step === 3) { tk.step = 4; return this.work(s, dur * 0.62); }
        if (tk.step === 4) { tk.step = 5; s.carrying = true; return this.go(s, { x: MEAL_PASS_STAFF.x + s.slot * 0.6, y: MEAL_PASS_STAFF.y }); }
        s.carrying = false;
        const t = tk.ticket!;
        t.done++;
        if (t.done >= t.total) this.ticketReady(t);
        break;
      }
      case "deliver": {
        const list = tk.tickets!;
        const c = tk.cust!;
        const behind = s.y < 3.5;
        // steps 0..2n-1: walk to pass / pick up for each ticket
        const n = list.length;
        if (tk.step < 2 * n) {
          const cur = list[Math.floor(tk.step / 2)];
          const walk = tk.step % 2 === 0;
          tk.step++;
          if (walk) {
            const spot = cur.kind === "coffee" ? (behind ? COFFEE_PASS_STAFF : COFFEE_PASS_FLOOR) : behind ? MEAL_PASS_STAFF : MEAL_PASS_FLOOR;
            return this.go(s, spot);
          }
          s.carrying = true;
          return this.work(s, 5);
        }
        if (tk.step === 2 * n) { tk.step++; return this.go(s, c.table ? c.table.def.serve : s.home); }
        if (tk.step === 2 * n + 1) { tk.step++; return this.work(s, 7); }
        s.carrying = false;
        for (const x of list) { x.delivered = true; x.runner = null; }
        this.checkSeated(c);
        break;
      }
      case "bus": {
        const tb = tk.table!;
        if (tk.step === 0) { tk.step = 1; return this.go(s, tb.def.serve); }
        if (tk.step === 1) { tk.step = 2; return this.work(s, 32); }
        if (tb.state === "dirty") tb.state = "free";
        tb.busClaimed = false;
        tb.served = false;
        // retired tables disappear once cleaned
        if (TABLES.indexOf(tb.def) >= this.cfg.tables) this.tables.splice(this.tables.indexOf(tb), 1);
        break;
      }
    }
    if (s.state === "work" && this.t < s.workEnd) return;
    s.task = null;
    s.state = "idle";
  }

  private ticketReady(t: Ticket) {
    t.ready = true;
    t.readyAt = this.t;
    if (t.cust.kind === "dinein" && t.cust.state === "seated" && !this.runnersOnFloor() && !this.has("barista")) this.checkSeated(t.cust);
  }

  private stepStaff(s: Staff, dt: number) {
    const paid = !s.isOwner;
    const st = this.stats;
    if (s.state !== "leaving") {
      s.shiftSec += dt;
      st.shiftSec[s.role] += dt;
      if (paid) {
        st.paidSec[s.role] += dt;
        st.labourCost += (dt / 3600) * WAGES[s.role].base * PENALTY[this.dayType] * (1 + ON_COSTS);
      }
      if (s.task) {
        s.busySec += dt;
        st.busySec[s.role] += dt;
      }
    }
    if (s.moving) {
      this.advance(s, dt);
      if (s.moving) {
        // idle staff walking home can still be interrupted
        if (s.state !== "idle" || s.task) return;
      }
    }
    if (s.state === "arriving") {
      if (!s.moving) s.state = "idle";
      return;
    }
    if (s.state === "leaving") return;
    if (s.state === "work") {
      if (this.t < s.workEnd) return;
      s.state = "idle";
      this.nextStep(s);
      return;
    }
    if (s.task) {
      if (!s.moving) this.nextStep(s);
      return;
    }
    if (s.leaveFlag) {
      s.state = "leaving";
      s.path = [];
      this.go(s, EXITS[s.id % 2]);
      this.assignHomes();
      return;
    }
    const task = this.pickTask(s);
    if (task) {
      s.task = task;
      s.path = [];
      s.moving = false;
      this.nextStep(s);
      return;
    }
    if (!s.moving && Math.hypot(s.x - s.home.x, s.y - s.home.y) > 0.3) this.go(s, s.home);
  }

  // --------------------------------------------------------------------- step

  step(dt: number) {
    if (this.phase === "done") {
      // the day is over; just let people finish walking out
      for (const c of this.customers) if (c.moving) this.advance(c, dt);
      for (const s of this.staff) if (s.moving) this.advance(s, dt);
      this.customers = this.customers.filter((c) => c.moving);
      this.staff = this.staff.filter((s) => s.moving);
      return;
    }
    this.t += dt;
    const h = this.t / 3600;

    if (this.phase === "setup" && this.t >= this.openT) {
      this.phase = "open";
      this.say("Doors open", "good");
    }
    if (this.phase === "open" && this.t >= this.closeT) {
      this.phase = "closing";
      this.say("Doors closed. Finishing the last orders", "info");
      for (const c of this.customers) if (c.state === "eating") c.until = Math.min(c.until, this.t + 12 * 60);
    }

    // arrivals
    if (this.phase === "open") {
      const idx = Math.pow(
        (this.cfg.prices.coffee / ITEMS.coffee.ref) * 0.5 + (this.cfg.prices.meal / ITEMS.meal.ref) * 0.3 + (this.cfg.prices.pastry / ITEMS.pastry.ref) * 0.1 + (this.cfg.prices.drinks / ITEMS.drinks.ref) * 0.1,
        1,
      );
      // regulars absorb about a 10% premium; past that they drift to rivals
      const priceEffect = Math.pow(idx, -0.3) * (idx > 1.1 ? Math.exp(-2 * (idx - 1.1)) : 1);
      const ramp = Math.min(1, 0.55 + (this.t - this.openT) / 1800, 0.5 + (this.closeT - this.t) / 1500);
      const people = arrivalsPerHour(this.dayType, h) * dayInfo(this.cfg.day).factor * WEATHER[this.cfg.weather].traffic * STREET[this.cfg.street].traffic * this.cfg.footTraffic * priceEffect * ramp * BASE_FOOTFALL;
      const meanParty = this.dayType === "weekday" ? 1.38 : 1.62;
      if (this.rngA() < (people / meanParty / 3600) * dt) this.spawnParty();
    }
    if (this.rngP() < ((arrivalsPerHour(this.dayType, h) * 0.5 + 6) / 3600) * dt) this.spawnParty(true);

    for (const c of this.customers) this.stepCustomer(c, dt);
    for (const s of this.staff) this.stepStaff(s, dt);

    // remove the departed
    this.customers = this.customers.filter((c) => !((c.state === "leaving" || c.state === "passing") && !c.moving));
    this.staff = this.staff.filter((s) => !(s.state === "leaving" && !s.moving));
    this.coffeeTickets = this.coffeeTickets.filter((tk) => !tk.delivered);
    this.mealTickets = this.mealTickets.filter((tk) => !tk.delivered);
    if (this.fx.length) this.fx = this.fx.filter((f) => this.t - f.t0 < 70);

    // once a minute
    const minute = Math.floor((this.t - this.startT) / 60);
    if (minute !== this.lastMinute) {
      this.lastMinute = minute;
      this.reconcileRoster();
      this.stats.queueSeries[minute] = this.queue.length;
      const hr = this.hour();
      hr.queuePeak = Math.max(hr.queuePeak, this.queue.length);
      if (this.phase === "open") this.stats.seatCapSec += 60 * this.tables.reduce((a, tb) => a + tb.def.seats.length, 0);
    }

    if (this.phase === "closing") {
      const inside = this.customers.some((c) => c.state !== "leaving" && c.state !== "passing" && c.state !== "arriving" && c.state !== "balking");
      const dirty = this.tables.some((tb) => tb.state === "dirty");
      if ((this.t > this.closeT + 15 * 60 && !inside && !dirty) || this.t > this.closeT + 45 * 60) {
        this.phase = "done";
        this.say("Closed up for the day", "info");
        for (const c of this.customers) if (c.state !== "leaving" && c.state !== "passing") this.leave(c);
        for (const s of this.staff) {
          s.task = null;
          s.state = "leaving";
          this.go(s, EXITS[s.id % 2]);
        }
      }
    }
  }

  runToEnd() {
    let guard = 0;
    while (this.phase !== "done" && guard++ < 200000) this.step(1);
  }

  get progress() {
    return Math.max(0, Math.min(1, (this.t - this.startT) / (this.closeT + 15 * 60 - this.startT)));
  }
  get clock() {
    return fmtClock(this.t);
  }
}

// ---------------------------------------------------------------------- money

export interface Finance {
  takings: number;
  revenueEx: number;
  cogs: number;
  waste: number;
  labour: number;
  cardFees: number;
  rent: number;
  otherFixed: number;
  profit: number;
  cogsPct: number;
  labourPct: number;
  rentPct: number;
  marginPct: number;
  avgTicket: number;
  avgSpendPerson: number;
  avgWait: number;
  rating: number;
  lostPeople: number;
  lostRevenue: number;
  beansKg: number;
}

/** P&L for the day so far. Fixed costs accrue with the clock; waste lands at close. */
export function finance(sim: CafeSim): Finance {
  const st = sim.stats;
  const cfg = sim.cfg;
  const done = sim.phase === "done";
  const frac = done ? 1 : sim.progress;
  const takings = st.revenue;
  const revenueEx = takings / (1 + GST);
  let cogs = 0;
  for (const it of Object.keys(st.sold) as Item[]) cogs += st.sold[it] * ITEMS[it].cost;
  const waste = done ? sim.pastryLeft * ITEMS.pastry.cost : 0;
  const cardFees = takings * CARD_FEE;
  const rent = (cfg.rentWeekly / 7) * frac;
  const otherFixed = ((cfg.otherFixedWeekly + (cfg.machineGroups === 3 ? MACHINE_UPGRADE_WEEKLY : 0)) / 7) * frac;
  const labour = st.labourCost;
  const profit = revenueEx - cogs - waste - labour - cardFees - rent - otherFixed;
  const pct = (n: number) => (revenueEx > 0 ? (n / revenueEx) * 100 : 0);
  const lostPeople = sim.lostPeople;
  return {
    takings, revenueEx, cogs: cogs + waste, waste, labour, cardFees, rent, otherFixed, profit,
    cogsPct: pct(cogs + waste), labourPct: pct(labour), rentPct: pct(rent), marginPct: pct(profit),
    avgTicket: st.parties ? takings / st.parties : 0,
    avgSpendPerson: sim.avgSpendPerPerson,
    avgWait: st.waitCount ? st.waitSum / st.waitCount : 0,
    rating: st.ratingCount ? st.ratingSum / st.ratingCount : 0,
    lostPeople,
    lostRevenue: lostPeople * sim.avgSpendPerPerson,
    beansKg: st.sold.coffee / 58,
  };
}
