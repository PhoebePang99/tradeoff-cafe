/**
 * The board's drawing vocabulary.
 *
 * Everything bad on this board is drawn, never coloured: a loss is hatched, a
 * baseline is a hollow outline, an idle person is an empty circle. There is no
 * hue in the grid at all — the only chromatic pixel on the whole surface is the
 * marigold in the "Show baseline" switch, which is a control, not data.
 */

import type { CSSProperties } from "react";

export const INK = "var(--ink)";
export const CHAR = "var(--char)";
export const OAT = "var(--oat)";
export const BONE = "var(--bone)";
export const CREAM = "var(--cream)";
export const CREAM_DEEP = "var(--cream-deep)";

/** 45° ink hatching: what was lost, or thrown out. */
export const HATCH_INK: CSSProperties = {
  backgroundImage:
    "repeating-linear-gradient(45deg, var(--ink) 0 1.5px, transparent 1.5px 4.5px)",
  backgroundColor: "var(--bone)",
};

/** The same hatch in the quieter baseline weight. */
export const HATCH_CHAR: CSSProperties = {
  backgroundImage:
    "repeating-linear-gradient(45deg, var(--char) 0 1px, transparent 1px 4px)",
  backgroundColor: "transparent",
};

/** Empty track: the room a bar could have filled. */
export const TRACK: CSSProperties = {
  backgroundColor: "var(--bone)",
  border: `1px solid ${OAT}`,
};

/** A vertical dotted rule, used for the "people give up here" mark. */
export const DOTTED_RULE: CSSProperties = {
  backgroundImage: "repeating-linear-gradient(to bottom, var(--ink) 0 2px, transparent 2px 4px)",
};

/** Single letters stand in for the roles inside a cell; the legend spells them out. */
export const ROLE_GLYPH = {
  barista: "B",
  frontOfHouse: "F",
  kitchen: "K",
} as const;

/** Three characters is all a cell can spare for a product group. */
export const GROUP_GLYPH = {
  coffee: "Cof",
  otherDrinks: "Drk",
  food: "Fd",
} as const;

/** Utilisation at or above this is drawn with a heavier ring: flat out. */
export const STRETCHED_UTILISATION = 0.8;
