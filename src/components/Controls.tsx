"use client";

import { Config, DAYPARTS, DAYS, ITEMS, Item, MACHINE_UPGRADE_WEEKLY, ON_COSTS, PENALTY, Role, STREET, Street, WAGES, WEATHER, Weather, dayInfo, fmtTime, money } from "@/sim/data";
import { MAX_TABLES, MIN_TABLES, TABLES } from "@/sim/layout";
import type { HotspotId } from "@/scene/CafeScene";
import { Button, Group, Row, Segmented, Stepper } from "./ui";
import Ideas from "./Ideas";
import type { DayResult } from "@/sim/insights";

const ROLES: Role[] = ["barista", "foh", "kitchen"];
type Props = { cfg: Config; onChange: (c: Config) => void };

// ------------------------------------------------------------------ fields

function Hours({ cfg, onChange }: Props) {
  return (
    <>
      <Row label="Open" sub="Staff arrive 30 minutes earlier">
        <Stepper label="opening time" value={cfg.openAt} min={5.5} max={10} step={0.5} format={fmtTime} onChange={(v) => onChange({ ...cfg, openAt: v })} />
      </Row>
      <Row label="Close">
        <Stepper label="closing time" value={cfg.closeAt} min={Math.max(11, cfg.openAt + 2)} max={18} step={0.5} format={fmtTime} onChange={(v) => onChange({ ...cfg, closeAt: v })} />
      </Row>
    </>
  );
}

function Roster({ cfg, onChange, roles = ROLES }: Props & { roles?: Role[] }) {
  const type = dayInfo(cfg.day).type;
  return (
    <div className="grid grid-cols-[1fr_repeat(3,auto)] items-center gap-x-2 gap-y-2">
      <div />
      {DAYPARTS.map((dp, i) => (
        <div key={dp.key} className="text-center text-[11px] leading-tight text-char">
          <div className="font-semibold text-ink">{dp.label}</div>
          {i === 0 ? "to 11" : i === 1 ? "11 to 2" : "from 2"}
        </div>
      ))}
      {roles.map((role) => (
        <div key={role} className="contents">
          <div className="text-[13px] font-medium leading-tight">
            {WAGES[role].label}
            <div className="num text-[11px] font-normal text-char">{money(WAGES[role].base * PENALTY[type], 2)}/h</div>
          </div>
          {DAYPARTS.map((dp) => (
            <Stepper key={dp.key} compact label={`${WAGES[role].label}, ${dp.label}`} value={cfg.roster[dp.key][role]} min={0} max={3} onChange={(n) => onChange({ ...cfg, roster: { ...cfg.roster, [dp.key]: { ...cfg.roster[dp.key], [role]: n } } })} />
          ))}
        </div>
      ))}
    </div>
  );
}

function Owner({ cfg, onChange }: Props) {
  return (
    <div>
      <div className="mb-1 text-[13px] font-medium">You, the owner</div>
      <Segmented
        label="Owner's job"
        size="sm"
        value={cfg.owner}
        onChange={(v) => onChange({ ...cfg, owner: v })}
        options={[
          { value: "register", label: "On the register" },
          { value: "barista", label: "On the machine" },
          { value: "off", label: "Not in" },
        ]}
      />
      <p className="mt-1 text-[11.5px] text-char">Your own hours are not counted as wages.</p>
    </div>
  );
}

function Prices({ cfg, onChange, items = Object.keys(ITEMS) as Item[] }: Props & { items?: Item[] }) {
  return (
    <>
      {items.map((it) => (
        <Row key={it} label={ITEMS[it].label} sub={`Going rate ${money(ITEMS[it].ref, 2)}, costs you ${money(ITEMS[it].cost, 2)}`}>
          <Stepper label={`${ITEMS[it].label} price`} value={cfg.prices[it]} min={Math.round(ITEMS[it].ref * 0.6 * 2) / 2} max={Math.round(ITEMS[it].ref * 1.6 * 2) / 2} step={it === "meal" ? 0.5 : 0.1} format={(v) => money(v, 2)} onChange={(v) => onChange({ ...cfg, prices: { ...cfg.prices, [it]: v } })} />
        </Row>
      ))}
    </>
  );
}

function Tables({ cfg, onChange }: Props) {
  const seats = TABLES.slice(0, cfg.tables).reduce((a, t) => a + t.seats.length, 0);
  return (
    <Row label="Tables" sub={`${seats} seats${cfg.tables > 10 ? ", some on the footpath" : ""}`}>
      <Stepper label="tables" value={cfg.tables} min={MIN_TABLES} max={MAX_TABLES} onChange={(v) => onChange({ ...cfg, tables: v })} />
    </Row>
  );
}

function MachineSize({ cfg, onChange }: Props) {
  return (
    <Row label="Espresso machine" sub={cfg.machineGroups === 3 ? `Room for three baristas, ${money(MACHINE_UPGRADE_WEEKLY)} a week more` : "Room for two baristas"}>
      <Segmented
        label="Espresso machine size"
        size="sm"
        value={cfg.machineGroups}
        onChange={(v) => onChange({ ...cfg, machineGroups: v as 2 | 3 })}
        options={[
          { value: 2, label: "2 group" },
          { value: 3, label: "3 group" },
        ]}
      />
    </Row>
  );
}

function Pastries({ cfg, onChange }: Props) {
  return (
    <Row label="Pastries ordered" sub="Unsold ones are binned at close">
      <Stepper label="pastries ordered" value={cfg.pastryStock} min={0} max={120} step={6} onChange={(v) => onChange({ ...cfg, pastryStock: v })} />
    </Row>
  );
}

function Conditions({ cfg, onChange }: Props) {
  return (
    <>
      <div>
        <div className="mb-1 text-[13px] font-medium">Weather</div>
        <Segmented label="Weather" size="sm" value={cfg.weather} onChange={(v) => onChange({ ...cfg, weather: v as Weather })} options={(Object.keys(WEATHER) as Weather[]).map((k) => ({ value: k, label: WEATHER[k].label }))} />
        <p className="mt-1 text-[11.5px] text-char">{WEATHER[cfg.weather].note}</p>
      </div>
      <div>
        <div className="mb-1 text-[13px] font-medium">On the street</div>
        <Segmented label="Street conditions" size="sm" value={cfg.street} onChange={(v) => onChange({ ...cfg, street: v as Street })} options={(Object.keys(STREET) as Street[]).map((k) => ({ value: k, label: STREET[k].label }))} />
        <p className="mt-1 text-[11.5px] text-char">{STREET[cfg.street].note}</p>
      </div>
      <div>
        <div className="flex items-baseline justify-between">
          <label htmlFor="foot" className="text-[13px] font-medium">
            Foot traffic
          </label>
          <span className="num text-[13px]">{Math.round(cfg.footTraffic * 100)}%</span>
        </div>
        <input id="foot" type="range" min={0.6} max={1.5} step={0.05} value={cfg.footTraffic} onChange={(e) => onChange({ ...cfg, footTraffic: Number(e.target.value) })} />
        <p className="text-[11.5px] text-char">100% is a typical Surry Hills corner site.</p>
      </div>
    </>
  );
}

function wageEstimate(cfg: Config) {
  const type = dayInfo(cfg.day).type;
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
  return { wage, hours };
}

// ---------------------------------------------------------------- the panel

export type PanelTab = "ideas" | "plan" | "assumptions";

export default function ConfigPanel({ cfg, onChange, tab, setTab, onClose, onSources, getDay }: Props & { tab: PanelTab; setTab: (t: PanelTab) => void; onClose: () => void; onSources: () => void; getDay: (c: Config) => DayResult }) {
  const { wage, hours } = wageEstimate(cfg);
  return (
    <div className="flex h-full flex-col">
      <header className="flex items-center justify-between gap-2 border-b border-line px-3 py-2.5">
        <Segmented
          label="Settings"
          value={tab}
          onChange={setTab}
          options={[
            { value: "ideas", label: "Ideas" },
            { value: "plan", label: "Your plan" },
            { value: "assumptions", label: "Assumptions" },
          ]}
        />
        <Button variant="ghost" size="sm" icon="close" title="Close settings" onClick={onClose} />
      </header>
      <div className="thin-scroll min-h-0 flex-1 overflow-y-auto">
        {tab === "ideas" ? (
          <Ideas cfg={cfg} getDay={getDay} onApply={onChange} />
        ) : tab === "plan" ? (
          <>
            <Group title="Operating hours">
              <Hours cfg={cfg} onChange={onChange} />
            </Group>
            <Group title="Staffing" hint={`About ${hours.toFixed(0)} paid hours, ${money(wage)} with super at ${dayInfo(cfg.day).long} rates.`}>
              <Roster cfg={cfg} onChange={onChange} />
              <Owner cfg={cfg} onChange={onChange} />
            </Group>
            <Group title="Pricing" hint="Including GST. Raise prices and some people buy less or go elsewhere.">
              <Prices cfg={cfg} onChange={onChange} />
            </Group>
            <Group title="The shop">
              <Tables cfg={cfg} onChange={onChange} />
              <MachineSize cfg={cfg} onChange={onChange} />
              <Pastries cfg={cfg} onChange={onChange} />
            </Group>
          </>
        ) : (
          <>
            <Group title="Day">
              <Segmented label="Day of the week" size="sm" value={cfg.day} onChange={(v) => onChange({ ...cfg, day: v })} options={DAYS.map((d) => ({ value: d.key, label: d.short }))} />
            </Group>
            <Group title="Trading conditions" hint="Things you cannot control. Change them to stress-test a plan.">
              <Conditions cfg={cfg} onChange={onChange} />
            </Group>
            <Group title="Fixed costs">
              <Row label="Rent" sub="Per week, before GST">
                <Stepper label="weekly rent" value={cfg.rentWeekly} min={600} max={3000} step={50} format={(v) => money(v)} onChange={(v) => onChange({ ...cfg, rentWeekly: v })} />
              </Row>
              <Row label="Other bills" sub="Power, insurance, software, cleaning">
                <Stepper label="other weekly bills" value={cfg.otherFixedWeekly} min={600} max={3000} step={50} format={(v) => money(v)} onChange={(v) => onChange({ ...cfg, otherFixedWeekly: v })} />
              </Row>
            </Group>
            <div className="px-4 py-4">
              <button onClick={onSources} className="inline-flex items-center gap-1.5 text-[12.5px] text-char underline decoration-oat underline-offset-2 hover:text-ink">
                Where the numbers come from
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

// ------------------------------------------------- clicked-object settings

const HOTSPOT_TITLE: Record<HotspotId, string> = {
  machine: "Espresso machine",
  register: "Register",
  pastry: "Pastry case",
  kitchen: "Kitchen",
  menu: "Menu prices",
  tables: "Seating",
  door: "Opening hours",
  street: "Trading conditions",
};

/** The handful of settings that belong to the thing that was clicked. */
export function HotspotCard({ id, cfg, onChange, onClose, onMore }: Props & { id: HotspotId; onClose: () => void; onMore: () => void }) {
  const p = { cfg, onChange };
  return (
    <div className="w-[300px] rounded-2xl border border-line bg-paper shadow-[0_12px_40px_-12px_rgba(42,41,39,0.35)]">
      <header className="flex items-center justify-between border-b border-line py-2 pl-4 pr-2">
        <h3 className="text-[13.5px] font-semibold">{HOTSPOT_TITLE[id]}</h3>
        <Button variant="ghost" size="sm" icon="close" title="Close" onClick={onClose} />
      </header>
      <div className="space-y-3 px-4 py-3.5">
        {id === "machine" && (
          <>
            <MachineSize {...p} />
            <Roster {...p} roles={["barista"]} />
            <Prices {...p} items={["coffee"]} />
          </>
        )}
        {id === "register" && (
          <>
            <Owner {...p} />
            <Roster {...p} roles={["foh"]} />
          </>
        )}
        {id === "pastry" && (
          <>
            <Pastries {...p} />
            <Prices {...p} items={["pastry"]} />
          </>
        )}
        {id === "kitchen" && (
          <>
            <Roster {...p} roles={["kitchen"]} />
            <Prices {...p} items={["meal"]} />
          </>
        )}
        {id === "menu" && <Prices {...p} />}
        {id === "tables" && <Tables {...p} />}
        {id === "door" && <Hours {...p} />}
        {id === "street" && <Conditions {...p} />}
      </div>
      <footer className="border-t border-line px-4 py-2">
        <button onClick={onMore} className="text-[12px] text-char underline decoration-oat underline-offset-2 hover:text-ink">
          All settings
        </button>
      </footer>
    </div>
  );
}
