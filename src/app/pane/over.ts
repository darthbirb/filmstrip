/** What lies over the picture in full screen: a bar across the window, on the theme's own ground. */
export const OVER = "absolute inset-x-0 z-1 bg-panel";

/**
 * How a bar comes and goes. A layer of its own, always, so the picture under it is neither laid out
 * nor drawn again as it moves. DECISIONS.md "Full screen".
 */
export const SLIDES =
  "will-change-[translate] transition-[translate] duration-(--motion-size) ease-out motion-reduce:transition-none";

/** The same for what stands on the picture clear of the edges, which has nowhere to slide from. */
export const FADES =
  "will-change-[opacity] transition-opacity duration-(--motion-size) ease-out motion-reduce:transition-none";
