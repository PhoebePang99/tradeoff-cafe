import { PRODUCT_GROUPS } from "@/lib/model/types";
import type { ProductGroup } from "@/lib/model/types";
import { formatCount } from "@/lib/format";
import { activeGroups, share } from "./board-data";
import type { CellView } from "./board-data";
import { CHAR, GROUP_GLYPH, HATCH_INK, INK, TRACK } from "./marks";

export interface WasteBarsProps {
  cell: CellView;
  ghost?: CellView;
  /** The largest item count in any one group anywhere on the board. */
  scale: number;
}

/**
 * What came out of the kitchen, and what went in the bin. The solid run is sold;
 * the hatched end is waste — the same hatching used for a lost customer,
 * because it is the same idea: work paid for and not turned into a sale.
 */
export function WasteBars({ cell, ghost, scale }: WasteBarsProps) {
  const groups: ProductGroup[] = (() => {
    const active = activeGroups(cell);
    if (active.length > 0) return active;
    return ghost ? activeGroups(ghost) : [];
  })();
  const wasted = cell.itemsWastedTotal;

  return (
    <div>
      <div className="flex items-baseline justify-between gap-2">
        <span className="caption" style={{ fontSize: 9.5 }}>
          Prepared
        </span>
        {/* Sold and wasted wrap as whole readings, never leaving the separator
            to start a line on its own — see the note in `CustomersBar`. */}
        <span
          className="num flex flex-wrap items-baseline justify-end gap-x-1.5"
          style={{ fontSize: 11, lineHeight: 1.2 }}
        >
          <span className="whitespace-nowrap">
            {`${formatCount(cell.itemsSoldTotal)} sold`}
            {wasted >= 0.5 ? (
              <span aria-hidden="true" style={{ color: "var(--char)" }}>
                {" ·"}
              </span>
            ) : null}
          </span>
          {wasted >= 0.5 ? (
            <span className="whitespace-nowrap" style={{ color: "var(--char)" }}>
              {`${formatCount(wasted)} wasted`}
            </span>
          ) : null}
        </span>
      </div>

      {groups.length === 0 ? (
        <p className="mt-1 text-[11px]" style={{ color: CHAR }}>
          Nothing prepared.
        </p>
      ) : (
        <div className="mt-1 flex flex-col gap-[3px]">
          {PRODUCT_GROUPS.filter((group) => groups.includes(group)).map((group) => {
            const totals = cell.itemsPerDay[group];
            const soldPct = share(totals.sold, scale);
            const wastePct = share(totals.wasted, scale);
            const ghostTotals = ghost?.itemsPerDay[group];

            return (
              <div key={group} className="flex items-center gap-1.5">
                <span
                  className="num shrink-0 text-right"
                  style={{ fontSize: 9, color: CHAR, width: 20 }}
                  aria-hidden="true"
                >
                  {GROUP_GLYPH[group]}
                </span>
                <span className="min-w-0 flex-1">
                  <span
                    className="relative flex overflow-hidden"
                    style={{ ...TRACK, height: 7, borderRadius: 2 }}
                  >
                    <span
                      style={{
                        width: `${soldPct}%`,
                        minWidth: totals.sold >= 0.5 ? 2 : 0,
                        background: CHAR,
                      }}
                    />
                    <span
                      style={{
                        width: `${wastePct}%`,
                        minWidth: totals.wasted >= 0.5 ? 2 : 0,
                        ...HATCH_INK,
                        borderLeft: wastePct > 0 && soldPct > 0 ? `1px solid ${INK}` : undefined,
                      }}
                    />
                  </span>
                  {ghostTotals ? (
                    <span
                      className="relative mt-[2px] block"
                      style={{ height: 5 }}
                      aria-hidden="true"
                    >
                      <span
                        className="absolute inset-y-0 left-0 block"
                        style={{
                          width: `${Math.max(share(ghostTotals.sold + ghostTotals.wasted, scale), 0.6)}%`,
                          border: `1px solid ${CHAR}`,
                          borderRadius: 2,
                        }}
                      />
                      <span
                        className="absolute inset-y-0 block"
                        style={{
                          left: `calc(${share(ghostTotals.sold, scale)}% - 0.5px)`,
                          width: 1,
                          background: CHAR,
                        }}
                      />
                    </span>
                  ) : null}
                </span>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
