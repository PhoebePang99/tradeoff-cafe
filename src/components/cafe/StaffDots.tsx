import { STAFF_ROLES } from "@/lib/model/types";
import type { StaffRole } from "@/lib/model/types";
import { formatCount } from "@/lib/format";
import type { CellView } from "./board-data";
import { BONE, CHAR, INK, ROLE_GLYPH, STRETCHED_UTILISATION } from "./marks";

const DOT = 13;
const MAX_DOTS = 6;

/** One person on shift. The ink rises up the circle with how busy they were. */
function Dot({ level, stretched }: { level: number; stretched: boolean }) {
  const fill = Math.max(0, Math.min(1, level)) * 100;
  return (
    <span
      aria-hidden="true"
      className="inline-block shrink-0 rounded-full"
      style={{
        width: DOT,
        height: DOT,
        border: `${stretched ? 1.75 : 1}px solid ${INK}`,
        background: `linear-gradient(to top, ${INK} 0 ${fill}%, ${BONE} ${fill}% 100%)`,
      }}
    />
  );
}

/** A person the baseline had here, drawn hollow like every other baseline mark. */
function GhostDot() {
  return (
    <span
      aria-hidden="true"
      className="inline-block shrink-0 rounded-full"
      style={{
        width: DOT - 3,
        height: DOT - 3,
        border: `1px dashed ${CHAR}`,
        background: "transparent",
      }}
    />
  );
}

export interface StaffDotsProps {
  cell: CellView;
  ghost?: CellView;
}

/**
 * Who is on, and how hard the shift ran. An empty circle is somebody with time
 * on their hands; a solid one is somebody who did not stop. The heavier rim
 * marks a role that is effectively flat out, which is where the next lost
 * customer comes from.
 */
export function StaffDots({ cell, ghost }: StaffDotsProps) {
  const roles: StaffRole[] = STAFF_ROLES.filter(
    (role) => cell.staffing[role] > 0 || (ghost ? ghost.staffing[role] > 0 : false),
  );
  const total = STAFF_ROLES.reduce((sum, role) => sum + cell.staffing[role], 0);

  return (
    <div>
      <div className="flex items-baseline justify-between gap-2">
        <span className="caption" style={{ fontSize: 9.5 }}>
          Staff on
        </span>
        <span className="num" style={{ fontSize: 11, lineHeight: 1.2 }}>
          {total > 0 ? (
            `${formatCount(total)} on shift`
          ) : (
            <span style={{ color: "var(--char)" }}>nobody rostered</span>
          )}
        </span>
      </div>

      {roles.length === 0 ? (
        <p className="mt-1 text-[11px]" style={{ color: CHAR }}>
          No one rostered in this session.
        </p>
      ) : (
        <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1.5">
          {roles.map((role) => {
            const count = Math.round(cell.staffing[role]);
            const ghostCount = ghost ? Math.round(ghost.staffing[role]) : count;
            const shown = Math.min(count, MAX_DOTS);
            const ghostShown = ghost && ghostCount !== count ? Math.min(ghostCount, MAX_DOTS) : 0;
            const stretched = cell.utilisation[role] >= STRETCHED_UTILISATION;

            return (
              <span key={role} className="flex items-center gap-1">
                <span
                  className="num"
                  style={{ fontSize: 10, color: CHAR, width: 9 }}
                  aria-hidden="true"
                >
                  {ROLE_GLYPH[role]}
                </span>
                {Array.from({ length: shown }, (_, index) => (
                  <Dot key={index} level={cell.utilisation[role]} stretched={stretched} />
                ))}
                {count > MAX_DOTS ? (
                  <span className="num" style={{ fontSize: 10 }}>
                    +{count - MAX_DOTS}
                  </span>
                ) : null}
                {count === 0 ? (
                  <span className="num" style={{ fontSize: 10, color: CHAR }}>
                    none
                  </span>
                ) : null}
                {ghostShown > 0
                  ? Array.from({ length: ghostShown }, (_, index) => <GhostDot key={`g${index}`} />)
                  : null}
              </span>
            );
          })}
        </div>
      )}
    </div>
  );
}
