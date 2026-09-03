import type { ReactNode } from "react";

import { formatMinutes } from "@/lib/format";
import { BONE, CHAR, DOTTED_RULE, HATCH_INK, INK, OAT, TRACK } from "./marks";

export interface BoardLegendProps {
  toleranceMinutes: number;
  /** Adds the "outline = baseline" note only when the overlay is actually on. */
  showBaseline: boolean;
}

function Item({ mark, title, children }: { mark: ReactNode; title: string; children: string }) {
  return (
    <div className="flex min-w-0 items-start gap-2.5">
      <span className="mt-[3px] flex shrink-0 items-center" style={{ width: 44 }} aria-hidden="true">
        {mark}
      </span>
      <span className="min-w-0">
        <span className="block text-[12px] font-medium leading-tight">{title}</span>
        <span className="block text-[11.5px] leading-snug" style={{ color: CHAR }}>
          {children}
        </span>
      </span>
    </div>
  );
}

/**
 * The board is only memorable if it is readable without a manual, so every
 * encoding is spelled out once, in the owner's words, with the actual mark
 * beside it rather than a colour swatch.
 */
export function BoardLegend({ toleranceMinutes, showBaseline }: BoardLegendProps) {
  return (
    <div
      className="grid gap-x-6 gap-y-3 sm:grid-cols-2"
      style={{ borderTop: `1px solid ${OAT}`, paddingTop: 14 }}
    >
      <Item
        title="Customers"
        mark={
          <span className="flex w-full overflow-hidden" style={{ ...TRACK, height: 11, borderRadius: 3 }}>
            <span style={{ width: "62%", background: INK }} />
            <span style={{ width: "24%", ...HATCH_INK, borderLeft: `1px solid ${INK}` }} />
          </span>
        }
      >
        {"Everyone who walked in. Solid is served; hatched is the people who left."}
      </Item>

      <Item
        title="Queue and wait"
        mark={
          <span className="flex w-full flex-col gap-[3px]">
            <svg width="44" height="11" viewBox="0 0 44 11" aria-hidden="true" focusable="false">
              <polyline
                points="0,9 8,6 16,2 24,4 32,8 44,9"
                fill="none"
                stroke={INK}
                strokeWidth="1.4"
                strokeLinejoin="round"
              />
            </svg>
            <span className="relative block" style={{ ...TRACK, height: 6, borderRadius: 2 }}>
              <span className="absolute inset-y-0 left-0" style={{ width: "45%", background: INK }} />
              <span
                className="absolute"
                style={{ left: "62%", top: -1.5, bottom: -1.5, width: 2, background: INK }}
              />
              <span
                className="absolute"
                style={{ left: "86%", top: -2.5, bottom: -2.5, width: 1, ...DOTTED_RULE }}
              />
            </span>
          </span>
        }
      >
        {`The line is the queue through the session. Under it, the bar is the average wait and the solid tick the worst one; the dotted mark is where people give up — about ${formatMinutes(toleranceMinutes)}.`}
      </Item>

      <Item
        title="Staff on shift"
        mark={
          <span className="flex items-center gap-1">
            {[0, 0.5, 1].map((level, index) => (
              <span
                key={index}
                className="inline-block rounded-full"
                style={{
                  width: 12,
                  height: 12,
                  border: `${level === 1 ? 1.75 : 1}px solid ${INK}`,
                  background: `linear-gradient(to top, ${INK} 0 ${level * 100}%, ${BONE} ${level * 100}% 100%)`,
                }}
              />
            ))}
          </span>
        }
      >
        {"One dot per person rostered — B barista, F front of house, K kitchen. The fuller the dot, the busier they were; a heavy rim means flat out."}
      </Item>

      <Item
        title="Prepared and wasted"
        mark={
          <span className="flex w-full overflow-hidden" style={{ ...TRACK, height: 8, borderRadius: 2 }}>
            <span style={{ width: "70%", background: CHAR }} />
            <span style={{ width: "20%", ...HATCH_INK, borderLeft: `1px solid ${INK}` }} />
          </span>
        }
      >
        {"What each group made. Solid is sold; hatched is what went in the bin."}
      </Item>

      {showBaseline ? (
        <Item
          title="Your baseline"
          mark={
            <span className="relative block w-full" style={{ height: 8 }}>
              <span
                className="absolute inset-y-0 left-0"
                style={{ width: "78%", border: `1px solid ${CHAR}`, borderRadius: 2 }}
              />
              <span className="absolute inset-y-0" style={{ left: "52%", width: 1, background: CHAR }} />
            </span>
          }
        >
          {"Hollow outlines and dashed lines are today's café, drawn on the same scale underneath."}
        </Item>
      ) : null}
    </div>
  );
}
