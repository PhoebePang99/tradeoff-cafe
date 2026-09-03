import { formatCount } from "@/lib/format";
import { share } from "./board-data";
import type { CellView } from "./board-data";
import { GhostBar } from "./GhostBar";
import { HATCH_INK, INK, TRACK } from "./marks";

export interface CustomersBarProps {
  cell: CellView;
  /** Same square in the baseline, when the ghost overlay is on. */
  ghost?: CellView;
  /** Busiest cell on the board, so every bar is read against one ruler. */
  scale: number;
}

/**
 * Everyone who walked up to the counter on a typical day of this type. The
 * solid run is the people who were served; the hatched tail is the people who
 * left. Loss is a texture, not a colour, so it survives a black-and-white print
 * and never reads as "red = bad".
 */
export function CustomersBar({ cell, ghost, scale }: CustomersBarProps) {
  const servedPct = share(cell.served, scale);
  const lostPct = share(cell.lost, scale);
  const nobody = cell.arrivals < 0.5;

  return (
    <div>
      <div className="flex items-baseline justify-between gap-2">
        <span className="caption" style={{ fontSize: 9.5 }}>
          Customers
        </span>
        {/*
          Two readings, two unbreakable words: in a square this narrow the line
          has to be allowed to wrap, but it may never wrap *at* the separator and
          leave a stranded "·" leading the second line. So the dot travels with
          "served", and "N lost" drops whole to the next line, still right-aligned
          under it.
        */}
        <span
          className="num flex flex-wrap items-baseline justify-end gap-x-1.5"
          style={{ fontSize: 11, lineHeight: 1.2 }}
        >
          {nobody ? (
            <span className="whitespace-nowrap" style={{ color: "var(--char)" }}>
              nobody in
            </span>
          ) : (
            <>
              <span className="whitespace-nowrap">
                {`${formatCount(cell.served)} served`}
                {cell.lost >= 0.5 ? (
                  <span aria-hidden="true" style={{ color: "var(--char)" }}>
                    {" ·"}
                  </span>
                ) : null}
              </span>
              {cell.lost >= 0.5 ? (
                <span className="whitespace-nowrap" style={{ color: "var(--char)" }}>
                  {`${formatCount(cell.lost)} lost`}
                </span>
              ) : null}
            </>
          )}
        </span>
      </div>

      <div
        className="relative mt-1 overflow-hidden"
        style={{ ...TRACK, height: 14, borderRadius: 3 }}
      >
        <div className="flex h-full">
          <div
            style={{
              width: `${servedPct}%`,
              minWidth: cell.served >= 0.5 ? 2 : 0,
              background: INK,
            }}
          />
          <div
            style={{
              width: `${lostPct}%`,
              minWidth: cell.lost >= 0.5 ? 2 : 0,
              ...HATCH_INK,
              borderLeft: lostPct > 0 && servedPct > 0 ? `1px solid ${INK}` : undefined,
            }}
          />
        </div>
      </div>

      {ghost ? (
        <GhostBar
          className="mt-[3px]"
          totalPct={share(ghost.arrivals, scale)}
          markPct={share(ghost.served, scale)}
        />
      ) : null}
    </div>
  );
}
