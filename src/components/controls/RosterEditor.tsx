"use client";

import { useMemo, useState } from "react";

import { Button, Card, Stepper, Tabs } from "@/components/ui";
import { EM_DASH, formatHours } from "@/lib/format";
import {
  DAYPARTS,
  DAYPART_LABELS,
  DAYPART_WINDOWS,
  DAYS_PER_WEEK,
  DAY_TYPES,
  DAY_TYPE_LABELS,
  PARAMETER_BOUNDS,
  STAFF_ROLES,
  STAFF_ROLE_LABELS,
  isPathLocked,
  openHoursInDaypart,
} from "@/lib/model";
import type { DayType, Daypart, ParameterPath, StaffRole } from "@/lib/model";
import { useAppStore } from "@/store/appStore";
import { selectDraftResult } from "@/store/selectors";

import { LeverNote } from "./LeverNote";
import { LockButton } from "./LockButton";
import { ResetLink } from "./ResetLink";
import type { ParameterPatchApi } from "./useParameterPatch";
import { useParameterPatch } from "./useParameterPatch";
import {
  compactTime,
  lockStateFor,
  patchForPaths,
  rosterCellPath,
  rosterDayPatch,
  rosterDayPath,
  rosterPathsForDay,
  rosterPatch,
  toggleLock,
} from "./leverPatches";

const GRID_COLUMNS = "minmax(78px, 0.9fr) repeat(3, minmax(94px, 1fr))";

function RosterCell({
  day,
  daypart,
  role,
  closed,
  locks,
  patch,
}: {
  day: DayType;
  daypart: Daypart;
  role: StaffRole;
  closed: boolean;
  locks: readonly ParameterPath[];
  patch: ParameterPatchApi;
}) {
  const value = useAppStore((state) => state.draft.params.roster[day][daypart][role]);
  const baseline = useAppStore((state) => state.baseline.params.roster[day][daypart][role]);

  const path = rosterCellPath(day, daypart, role);
  const locked = isPathLocked(path, locks);
  const bounds = PARAMETER_BOUNDS.headcount[role];
  const label = `${STAFF_ROLE_LABELS[role]}, ${DAY_TYPE_LABELS[day]} ${DAYPART_LABELS[
    daypart
  ].toLowerCase()}`;

  return (
    <div className="flex flex-col gap-1">
      <Stepper
        label={closed ? `${label} (doors shut)` : label}
        value={value}
        min={bounds.min}
        max={bounds.max}
        baselineValue={baseline}
        disabled={closed || locked}
        onChange={(next) => patch.apply(rosterPatch(day, daypart, role, next), [path])}
      />
      {/* The baseline headcount as a ghost, so a moved cell says what it moved from. */}
      <span className="caption text-center" style={{ minHeight: 15, margin: 0 }}>
        {value === baseline ? "" : <span className="num">was {baseline}</span>}
      </span>
    </div>
  );
}

function RosterDay({ day }: { day: DayType }) {
  const hours = useAppStore((state) => state.draft.params.hours[day]);
  const dayRoster = useAppStore((state) => state.draft.params.roster[day]);
  const baselineParams = useAppStore((state) => state.baseline.params);
  const weekdayRoster = useAppStore((state) => state.draft.params.roster.weekday);
  const locks = useAppStore((state) => state.locks);
  const setLocks = useAppStore((state) => state.setLocks);
  const result = useAppStore(selectDraftResult);
  const patch = useParameterPatch();

  const paths = useMemo(() => rosterPathsForDay(day), [day]);
  const dayPath = rosterDayPath(day);
  const lockState = lockStateFor(dayPath, locks);
  const dayLocked = lockState === "locked";
  const label = DAY_TYPE_LABELS[day];
  const days = DAYS_PER_WEEK[day];
  const rejection = paths.map((path) => patch.rejections[path]).find(Boolean);
  const dayChanged = DAYPARTS.some((daypart) =>
    STAFF_ROLES.some(
      (role) => dayRoster[daypart][role] !== baselineParams.roster[day][daypart][role],
    ),
  );

  /**
   * Straight off the last run: each cell's `staffHours` is a weekly total, so
   * `cell.days` turns it back into one day of this type. Nothing is recomputed
   * here — the engine decided how many hours the roster actually bought.
   */
  const rostered = useMemo(() => {
    if (!result) return null;
    let weekly = 0;
    let cellDays = 0;
    for (const cell of result.meanCells) {
      if (cell.dayType !== day) continue;
      cellDays = cell.days;
      for (const role of STAFF_ROLES) weekly += cell.staffHours[role];
    }
    if (cellDays === 0) return null;
    return { weekly, perDay: weekly / cellDays, days: cellDays };
  }, [result, day]);

  return (
    <div
      role="tabpanel"
      id={`roster-panel-${day}`}
      aria-labelledby={`tab-${day}`}
      className="flex flex-col gap-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
        <p className="caption" style={{ margin: 0 }}>
          Headcount on shift {days > 1 ? `· each of ${days} weekdays` : "· one day a week"}
        </p>
        <div className="flex items-center gap-3">
          {dayChanged ? (
            <ResetLink
              target={`the ${label.toLowerCase()} roster`}
              onClick={() => patch.apply(patchForPaths(paths, baselineParams), paths)}
              disabled={dayLocked}
            />
          ) : null}
          <LockButton
            state={lockState}
            target={`the ${label.toLowerCase()} roster`}
            onToggle={() => setLocks(toggleLock(dayPath, locks))}
          />
        </div>
      </div>

      <div className="overflow-x-auto">
        <div style={{ minWidth: 360 }}>
          <div
            className="grid items-end gap-x-2 gap-y-1"
            style={{ gridTemplateColumns: GRID_COLUMNS }}
          >
            <span />
            {DAYPARTS.map((daypart) => {
              const window = DAYPART_WINDOWS[daypart];
              const openHours = openHoursInDaypart(hours, daypart);
              return (
                <div key={daypart} className="flex flex-col items-center gap-0.5 pb-1 text-center">
                  <span className="text-[13px] font-bold">{DAYPART_LABELS[daypart]}</span>
                  <span className="caption num" style={{ margin: 0 }}>
                    {compactTime(window.start)}–{compactTime(window.end)}
                  </span>
                  <span
                    className={openHours > 0 ? "tag" : "tag tag-soft"}
                    style={{ fontSize: 11, padding: "1px 8px" }}
                  >
                    <span className="num">{openHours > 0 ? formatHours(openHours) : "closed"}</span>
                  </span>
                </div>
              );
            })}

            {STAFF_ROLES.map((role) => (
              <div key={role} className="contents">
                <span className="self-start pt-2 text-[13px] font-medium leading-tight">
                  {STAFF_ROLE_LABELS[role]}
                </span>
                {DAYPARTS.map((daypart) => (
                  <RosterCell
                    key={daypart}
                    day={day}
                    daypart={daypart}
                    role={role}
                    closed={openHoursInDaypart(hours, daypart) === 0}
                    locks={locks}
                    patch={patch}
                  />
                ))}
              </div>
            ))}
          </div>
        </div>
      </div>

      {rejection ? <LeverNote tone="refused">{rejection.reason}</LeverNote> : null}

      {lockState !== "unlocked" ? (
        <LeverNote>
          {dayLocked
            ? `This roster is locked. Unlock it to change who is on shift on ${label.toLowerCase()}.`
            : "Some of these shifts are locked; the greyed-out steppers cannot move until you unlock them."}
        </LeverNote>
      ) : null}

      {!hours.open ? (
        <LeverNote>
          The café is closed on {label.toLowerCase()}, so nobody is rostered and nobody is paid.
          Open the day under Trading hours to staff it.
        </LeverNote>
      ) : DAYPARTS.some((daypart) => openHoursInDaypart(hours, daypart) === 0) ? (
        <LeverNote>
          Greyed-out columns fall outside {label.toLowerCase()} trading hours — staffing them would
          cost nothing and serve nobody.
        </LeverNote>
      ) : null}

      <div className="hairline-soft flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 pt-3">
        <span className="caption" style={{ margin: 0 }}>
          Staff hours from the last run
        </span>
        {rostered ? (
          <span className="num text-[14px]">
            {formatHours(rostered.perDay)}
            <span className="text-char">{days > 1 ? " a day" : ` a ${label.toLowerCase()}`}</span>
            {days > 1 ? (
              <>
                {" · "}
                {formatHours(rostered.weekly)}
                <span className="text-char"> across {days} weekdays</span>
              </>
            ) : null}
          </span>
        ) : (
          <span className="num text-[14px] text-char">{EM_DASH}</span>
        )}
      </div>

      {day !== "weekday" ? (
        <div>
          <Button
            variant="secondary"
            size="sm"
            disabled={dayLocked}
            onClick={() => patch.apply(rosterDayPatch(day, weekdayRoster), paths)}
          >
            Copy the weekday roster here
          </Button>
        </div>
      ) : null}
    </div>
  );
}

export interface RosterEditorProps {
  className?: string;
}

export function RosterEditor({ className }: RosterEditorProps) {
  const [day, setDay] = useState<DayType>("weekday");

  return (
    <Card eyebrow="Roster" title="Who is on shift" className={className}>
      <p className="text-[13px] leading-snug text-char" style={{ margin: "0 0 16px" }}>
        Three roles across three parts of the day. Add people where the queue builds and the wait
        falls; take them off where the room is empty and the wage bill does.
      </p>

      <Tabs
        ariaLabel="Roster day type"
        value={day}
        onChange={(next) => setDay(next as DayType)}
        size="sm"
        stretch
        className="mb-5"
        items={DAY_TYPES.map((candidate) => ({
          id: candidate,
          label:
            DAYS_PER_WEEK[candidate] > 1
              ? `${DAY_TYPE_LABELS[candidate]} ×${DAYS_PER_WEEK[candidate]}`
              : DAY_TYPE_LABELS[candidate],
          panelId: `roster-panel-${candidate}`,
        }))}
      />

      {/* Remounting per tab keeps every cell subscribed to its own day only. */}
      <RosterDay key={day} day={day} />
    </Card>
  );
}
