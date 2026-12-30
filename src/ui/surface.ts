// What lies over the window, the pieces laid in it, and the boxes in Settings. DESIGN.md "Components".

export const SURFACE = "overlay inset-auto m-0 flex-col gap-px p-1.5 open:flex";

/**
 * Against the button it opens from, at the button's start or its end, growing from there. The far
 * sides' margins are its shadow's: the browser counts them when it decides whether it fits.
 */
export const UNDER = {
  start: "mt-tile-gap mr-(--drop) mb-(--drop) origin-top-left",
  end: "mt-tile-gap mb-(--drop) ml-(--drop) origin-top-right",
};
export const OVER = {
  start: "mt-(--drop) mr-(--drop) mb-tile-gap origin-bottom-left",
  end: "mt-(--drop) mb-tile-gap ml-(--drop) origin-bottom-right",
};

const ROW =
  "focus-ring-inset focus-visible:ground-chosen flex h-control w-full shrink-0 items-center gap-2 whitespace-nowrap rounded-nested px-2 text-left text-ui hover:ground-chosen";

/** One thing that can be chosen, whatever it is chosen from. */
export const OPTION = `${ROW} font-semibold`;

/** The choice already made, which ends in `Tick`. */
export const CHOSEN = `${ROW} ground-chosen font-extrabold`;

export const HEADING = "m-0 flex h-chip shrink-0 items-center px-2 text-fg text-heading";

/** Over one group of rows, quieter than what the whole is called. */
export const SUBHEADING = "m-0 flex h-chip shrink-0 items-center px-2 text-eyebrow text-fg-dim";

/** Flat on the ground it is on, round one thing or one list: a source, a key, the tags. */
export const BOX = "overflow-clip rounded-overlay border-(length:--outline) border-line bg-panel";

/** What a row in a box says or asks under itself, its line stopping short of the box's edges. */
export const UNDER_ROW = "narrow:mx-2 mx-3 border-rule border-t-(length:--outline) pt-2.75 pb-3";

export const RULE = "mx-2 my-1.25 h-(--outline) shrink-0 rounded-full border-0 bg-rule";
