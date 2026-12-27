// What lies over the window, and the pieces laid in it. DESIGN.md "Components".

export const SURFACE = "overlay inset-auto m-0 flex-col gap-px p-1.5 open:flex";

/** One thing that can be chosen, whatever it is chosen from. */
export const OPTION =
  "focus-ring-inset focus-visible:ground-chosen flex h-control w-full shrink-0 items-center gap-2 whitespace-nowrap rounded-nested px-2 text-left font-semibold text-ui hover:ground-chosen";

/** The choice already made. */
export const CHOSEN = "ground-chosen font-extrabold";

export const HEADING = "m-0 flex h-chip shrink-0 items-center px-2 text-fg text-heading";

/** Over one group of rows, quieter than what the whole is called. */
export const SUBHEADING = "m-0 flex h-chip shrink-0 items-center px-2 text-eyebrow text-fg-dim";

export const RULE = "mx-2 my-1.25 h-(--outline) shrink-0 rounded-full border-0 bg-rule";
