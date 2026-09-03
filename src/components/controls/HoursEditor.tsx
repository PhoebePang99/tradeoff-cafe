"use client";

import { Card, Toggle } from "@/components/ui";
import { formatHours, formatTime, formatTimeRange } from "@/lib/format";
import {
  DAYPARTS,
  DAYPART_LABELS,
  DAYS_PER_WEEK,
  DAY_TYPES,
  DAY_TYPE_LABELS,
  PARAMETER_BOUNDS,
  isPathLocked,
  openHoursInDaypart,
} from "@/lib/model";
import type { DayType, ParameterBounds } from "@/lib/model";
import { useAppStore } from "@/store/appStore";

import { LeverNote } from "./LeverNote";
import { LockButton } from "./LockButton";
import { ResetLink } from "./ResetLink";
import {
  hoursPatch,
  hoursPath,
  hoursPathsForDay,
  lockReasonFor,
  lockStateFor,
  patchForPaths,
  toggleLock,
} from "./leverPatches";
import { useParameterPatch } from "./useParameterPatch";

interface TimeOption {
  value: number;
  label: string;
}

/** Every quarter-hour the model admits, built once. */
function buildTimeOptions(bounds: ParameterBounds): TimeOption[] {
  const options: TimeOption[] = [];
  for (let value = bounds.min; value <= bounds.max + 1e-9; value += bounds.step) {
    const rounded = Number(value.toFixed(2));
    options.push({ value: rounded, label: formatTime(rounded) });
  }
  return options;
}

const OPEN_OPTIONS = buildTimeOptions(PARAMETER_BOUNDS.openAt);
const CLOSE_OPTIONS = buildTimeOptions(PARAMETER_BOUNDS.closeAt);

/** Reads naturally inside a toggle label: "Open on weekdays". */
const DAY_PHRASE: Record<DayType, string> = {
  weekday: "on weekdays",
  saturday: "on Saturday",
  sunday: "on Sunday",
};

function TimeSelect({
  label,
  ariaLabel,
  value,
  options,
  onChange,
  disabled,
}: {
  label: string;
  ariaLabel: string;
  value: number;
  options: readonly TimeOption[];
  onChange: (next: number) => void;
  disabled: boolean;
}) {
  return (
    <label className="flex min-w-0 flex-col gap-1">
      <span className="caption">{label}</span>
      <select
        className="input num"
        aria-label={ariaLabel}
        value={value}
        disabled={disabled}
        onChange={(event) => onChange(Number(event.target.value))}
        // `.input` is unlayered CSS, so its 12/16 padding cannot be trimmed with
        // a utility class.
        style={{ padding: "8px 10px", fontSize: 15 }}
      >
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </label>
  );
}

function DayHours({ day }: { day: DayType }) {
  const hours = useAppStore((state) => state.draft.params.hours[day]);
  const baseline = useAppStore((state) => state.baseline.params.hours[day]);
  const baselineParams = useAppStore((state) => state.baseline.params);
  const locks = useAppStore((state) => state.locks);
  const setLocks = useAppStore((state) => state.setLocks);
  const mustOpen = useAppStore((state) => state.ownerConstraints.mustOpen);
  const { rejections, apply } = useParameterPatch();

  const paths = hoursPathsForDay(day);
  const lockState = lockStateFor(hoursPath(day), locks);
  // Each control asks about its own leaf, so an agent's lock on the closing time
  // alone does not freeze the whole day.
  const [openPath, openAtPath, closeAtPath] = paths;
  const openLocked = isPathLocked(openPath, locks);
  const openAtLocked = isPathLocked(openAtPath, locks);
  const closeAtLocked = isPathLocked(closeAtPath, locks);
  const label = DAY_TYPE_LABELS[day];
  const days = DAYS_PER_WEEK[day];
  const rejection = paths.map((path) => rejections[path]).find(Boolean);
  const changed =
    hours.open !== baseline.open ||
    hours.openAt !== baseline.openAt ||
    hours.closeAt !== baseline.closeAt;
  const promisedOpen = mustOpen?.includes(day) ?? false;
  // The sample ships with Saturday locked, so that padlock has to say why.
  const lockReason = lockReasonFor(hoursPath(day), locks);

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
        {/* h4 is outside the slab-serif rule in globals.css, so it stays DM Sans. */}
        <h4
          className="flex items-baseline gap-2"
          style={{ margin: 0, fontSize: 15, fontWeight: 700 }}
        >
          {label}
          <span className="caption">{days > 1 ? `×${days} days` : "×1 day"}</span>
        </h4>
        <div className="flex items-center gap-3">
          {changed ? (
            <ResetLink
              target={`${label.toLowerCase()} hours`}
              onClick={() => apply(patchForPaths(paths, baselineParams), paths)}
              disabled={lockState === "locked"}
            />
          ) : null}
          <LockButton
            state={lockState}
            target={`${label.toLowerCase()} hours`}
            onToggle={() => setLocks(toggleLock(hoursPath(day), locks))}
          />
        </div>
      </div>

      <Toggle
        label={`Open ${DAY_PHRASE[day]}`}
        checked={hours.open}
        disabled={openLocked}
        size="sm"
        onChange={(next) => apply(hoursPatch(day, { open: next }), paths)}
      />

      {hours.open ? (
        <div className="grid grid-cols-2 gap-3">
          <TimeSelect
            label="Opens"
            ariaLabel={`${label} opening time`}
            value={hours.openAt}
            options={OPEN_OPTIONS}
            disabled={openAtLocked}
            onChange={(next) => apply(hoursPatch(day, { openAt: next }), paths)}
          />
          <TimeSelect
            label="Closes"
            ariaLabel={`${label} closing time`}
            value={hours.closeAt}
            options={CLOSE_OPTIONS}
            disabled={closeAtLocked}
            onChange={(next) => apply(hoursPatch(day, { closeAt: next }), paths)}
          />
        </div>
      ) : null}

      {/* Which cells of the week this day actually reaches. */}
      <div className="flex flex-wrap items-center gap-1.5">
        {DAYPARTS.map((daypart) => {
          const open = openHoursInDaypart(hours, daypart);
          return (
            <span
              key={daypart}
              className={open > 0 ? "tag" : "tag tag-soft"}
              style={{ fontSize: 12 }}
            >
              {DAYPART_LABELS[daypart]}
              <span className="num">{open > 0 ? formatHours(open) : "closed"}</span>
            </span>
          );
        })}
      </div>

      <p className="caption" style={{ margin: 0 }}>
        <span className="num">
          {baseline.open
            ? `now ${formatTimeRange(baseline.openAt, baseline.closeAt)}`
            : "now closed"}
        </span>
      </p>

      {rejection ? <LeverNote tone="refused">{rejection.reason}</LeverNote> : null}

      {!rejection && lockState !== "unlocked" ? (
        <LeverNote>
          {lockState === "locked"
            ? "These hours are locked — unlock them to change the day."
            : "Part of this day is locked; the greyed-out control cannot move until you unlock it."}
          {lockReason ? ` ${lockReason}` : ""}
        </LeverNote>
      ) : null}

      {!hours.open && promisedOpen ? (
        <LeverNote>
          Your non-negotiables say the café must be open {DAY_PHRASE[day]}; every run of this
          scenario will flag it.
        </LeverNote>
      ) : null}
    </div>
  );
}

export interface HoursEditorProps {
  className?: string;
}

export function HoursEditor({ className }: HoursEditorProps) {
  return (
    <Card eyebrow="Trading hours" title="When the doors are open" className={className}>
      <p className="text-[13px] leading-snug text-char" style={{ margin: "0 0 20px" }}>
        Times move in 15-minute steps between 6 am and 5 pm — the window the demand model covers.
        The tags show how much of each daypart a day still reaches, so you can see which parts of
        the week a change touches.
      </p>
      <div className="flex flex-col gap-6">
        {DAY_TYPES.map((day, index) => (
          <div key={day} className={index === 0 ? undefined : "hairline-soft pt-6"}>
            <DayHours day={day} />
          </div>
        ))}
      </div>
    </Card>
  );
}
