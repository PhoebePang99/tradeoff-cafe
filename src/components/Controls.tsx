"use client";

import { Config, DAYPARTS, DAYS, ITEMS, Item, MACHINE_UPGRADE_WEEKLY, ON_COSTS, PENALTY, Role, STREET, Street, WAGES, WEATHER, Weather, dayInfo, fmtTime, money } from "@/sim/data";
import { MAX_TABLES, MIN_TABLES, TABLES } from "@/sim/layout";
import { Row, Section, Segmented, Stepper } from "./ui";

const ROLES: Role[] = ["barista", "foh", "kitchen"];

export default function Controls({ cfg, onChange }: { cfg: Config; onChange: (c: Config) => void }) {
  const set = <K extends keyof Config>(k: K, v: Config[K]) => onChange({ ...cfg, [k]: v });
  const type = dayInfo(cfg.day).type;
  const seats = TABLES.slice(0, cfg.tables).reduce((a, t) => a + t.seats.length, 0);

  // paid hours implied by the roster, for the running wage estimate
  let wage = 0;
  let hours = 0;
  let from = cfg.openAt - 0.5;
  for (const dp of DAYPARTS) {
    const to = Math.min(dp.until, cfg.closeAt + 0.25);
    const span = Math.max(0, to - Math.max(from, cfg.openAt - 0.5));
    for (const r of ROLES) {
      hours += span * cfg.roster[dp.key][r];
      wage += span * cfg.roster[dp.key][r] * WAGES[r].base * PENALTY[type] * (1 + ON_COSTS);
    }
    from = Math.max(from, dp.until);
  }

  return (
    <div>
      <Section title="The day" hint="Changing the day or opening time starts the day again.">
        <Segmented label="Day of the week" size="sm" value={cfg.day} onChange={(v) => set("day", v)} options={DAYS.map((d) => ({ value: d.key, label: d.short }))} />
        <Row label="Open" sub="Staff arrive 30 minutes earlier">
          <Stepper label="opening time" value={cfg.openAt} min={5.5} max={10} step={0.5} format={fmtTime} onChange={(v) => set("openAt", v)} />
        </Row>
        <Row label="Close">
          <Stepper label="closing time" value={cfg.closeAt} min={Math.max(11, cfg.openAt + 2)} max={18} step={0.5} format={fmtTime} onChange={(v) => set("closeAt", v)} />
        </Row>
      </Section>

      <Section title="Conditions">
        <div>
          <div className="mb-1 text-[13px] font-medium">Weather</div>
          <Segmented label="Weather" size="sm" value={cfg.weather} onChange={(v) => set("weather", v as Weather)} options={(Object.keys(WEATHER) as Weather[]).map((k) => ({ value: k, label: WEATHER[k].label }))} />
          <p className="mt-1 text-[11.5px] text-char">{WEATHER[cfg.weather].note}</p>
        </div>
        <div>
          <div className="mb-1 text-[13px] font-medium">On the street</div>
          <Segmented label="Street conditions" size="sm" value={cfg.street} onChange={(v) => set("street", v as Street)} options={(Object.keys(STREET) as Street[]).map((k) => ({ value: k, label: STREET[k].label }))} />
          <p className="mt-1 text-[11.5px] text-char">{STREET[cfg.street].note}</p>
        </div>
        <div>
          <div className="flex items-baseline justify-between">
            <label htmlFor="foot" className="text-[13px] font-medium">
              Foot traffic
            </label>
            <span className="num text-[13px]">{Math.round(cfg.footTraffic * 100)}%</span>
          </div>
          <input id="foot" type="range" min={0.6} max={1.5} step={0.05} value={cfg.footTraffic} onChange={(e) => set("footTraffic", Number(e.target.value))} />
          <p className="text-[11.5px] text-char">100% is a typical Surry Hills corner site.</p>
        </div>
      </Section>

      <Section title="Roster" hint={`About ${hours.toFixed(0)} paid hours, ${money(wage)} with super at ${dayInfo(cfg.day).long} rates.`}>
        <div className="grid grid-cols-[1fr_repeat(3,auto)] items-center gap-x-2 gap-y-2">
          <div />
          {DAYPARTS.map((dp, i) => (
            <div key={dp.key} className="text-center text-[11.5px] leading-tight text-char">
              <div className="font-bold text-ink">{dp.label}</div>
              {i === 0 ? "to 11" : i === 1 ? "11 to 2" : "from 2"}
            </div>
          ))}
          {ROLES.map((r) => (
            <RosterRow key={r} role={r} cfg={cfg} onChange={onChange} />
          ))}
        </div>
        <div>
          <div className="mb-1 text-[13px] font-medium">You, the owner</div>
          <Segmented
            label="Owner's job"
            size="sm"
            value={cfg.owner}
            onChange={(v) => set("owner", v)}
            options={[
              { value: "register", label: "On the register" },
              { value: "barista", label: "On the machine" },
              { value: "off", label: "Not in" },
            ]}
          />
          <p className="mt-1 text-[11.5px] text-char">Your own hours are not counted as wages.</p>
        </div>
      </Section>

      <Section title="Menu prices" hint="Including GST. Raise them and some people buy less or go elsewhere.">
        {(Object.keys(ITEMS) as Item[]).map((it) => (
          <Row key={it} label={ITEMS[it].label} sub={`Going rate ${money(ITEMS[it].ref, 2)}, costs you ${money(ITEMS[it].cost, 2)}`}>
            <Stepper label={`${ITEMS[it].label} price`} value={cfg.prices[it]} min={Math.round(ITEMS[it].ref * 0.6 * 2) / 2} max={Math.round(ITEMS[it].ref * 1.6 * 2) / 2} step={it === "meal" ? 0.5 : 0.1} format={(v) => money(v, 2)} onChange={(v) => onChange({ ...cfg, prices: { ...cfg.prices, [it]: v } })} />
          </Row>
        ))}
      </Section>

      <Section title="The shop">
        <Row label="Tables" sub={`${seats} seats${cfg.tables > 10 ? ", some on the footpath" : ""}`}>
          <Stepper label="tables" value={cfg.tables} min={MIN_TABLES} max={MAX_TABLES} onChange={(v) => set("tables", v)} />
        </Row>
        <Row label="Espresso machine" sub={cfg.machineGroups === 3 ? `Room for three baristas, ${money(MACHINE_UPGRADE_WEEKLY)} a week more` : "Room for two baristas"}>
          <Segmented label="Espresso machine size" size="sm" value={cfg.machineGroups} onChange={(v) => set("machineGroups", v as 2 | 3)} options={[{ value: 2, label: "2 group" }, { value: 3, label: "3 group" }]} />
        </Row>
        <Row label="Pastries ordered" sub="Unsold ones are binned at close">
          <Stepper label="pastries ordered" value={cfg.pastryStock} min={0} max={120} step={6} onChange={(v) => set("pastryStock", v)} />
        </Row>
        <Row label="Rent" sub="Per week, before GST">
          <Stepper label="weekly rent" value={cfg.rentWeekly} min={600} max={3000} step={50} format={(v) => money(v)} onChange={(v) => set("rentWeekly", v)} />
        </Row>
        <Row label="Other bills" sub="Power, insurance, software, cleaning">
          <Stepper label="other weekly bills" value={cfg.otherFixedWeekly} min={600} max={3000} step={50} format={(v) => money(v)} onChange={(v) => set("otherFixedWeekly", v)} />
        </Row>
      </Section>
    </div>
  );
}

function RosterRow({ role, cfg, onChange }: { role: Role; cfg: Config; onChange: (c: Config) => void }) {
  return (
    <>
      <div className="text-[13px] font-medium leading-tight">
        {WAGES[role].label}
        <div className="num text-[11px] font-normal text-char">{money(WAGES[role].base * PENALTY[dayInfo(cfg.day).type], 2)}/h</div>
      </div>
      {DAYPARTS.map((dp) => {
        const v = cfg.roster[dp.key][role];
        const put = (n: number) => onChange({ ...cfg, roster: { ...cfg.roster, [dp.key]: { ...cfg.roster[dp.key], [role]: Math.max(0, Math.min(3, n)) } } });
        return (
          <div key={dp.key} className="inline-flex items-center rounded-full border border-ink bg-white">
            <button aria-label={`One fewer ${WAGES[role].label}, ${dp.label}`} disabled={v <= 0} onClick={() => put(v - 1)} className="grid h-6 w-5 place-items-center rounded-full leading-none hover:bg-marigold">
              −
            </button>
            <span className={`num w-4 text-center text-[13px] ${v === 0 ? "text-oat" : ""}`}>{v}</span>
            <button aria-label={`One more ${WAGES[role].label}, ${dp.label}`} disabled={v >= 3} onClick={() => put(v + 1)} className="grid h-6 w-5 place-items-center rounded-full leading-none hover:bg-marigold">
              +
            </button>
          </div>
        );
      })}
    </>
  );
}
