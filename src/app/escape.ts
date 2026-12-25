import type { Key } from "../ui/tooltip";
import { dragging } from "./grid/drag";
import { getSelection } from "./grid/selection";
import { getFullScreen } from "./pane/full-screen";
import { volumeOpen } from "./pane/volume-column";
import { getPlace } from "./place";

type Closes = "volume" | "drag" | "fullScreen" | "selection" | "search";

/**
 * Which of these Escape closes next, once no field, menu or question has the key. A panel open over
 * the grid is not among them: it closes itself, on the same press as a set or a search.
 */
export function escapeCloses(): Closes | null {
  if (volumeOpen()) return "volume";
  if (dragging()) return "drag";
  if (getFullScreen()) return "fullScreen";
  if (getSelection().ids.length > 0) return "selection";
  return getPlace()?.kind === "search" ? "search" : null;
}

/** Esc, while the next press would close this. */
export function escapeKey(closes: Closes): Key | null {
  return escapeCloses() === closes ? "Esc" : null;
}
