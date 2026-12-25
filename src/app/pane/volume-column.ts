import { autoPopoverOpen } from "../../ui/Menu";

let close: (() => void) | null = null;

/** The video plate's volume column says how it closes as it opens, and nothing once it has. */
export function holdVolume(next: (() => void) | null) {
  close = next;
}

export function volumeOpen() {
  return close !== null;
}

// Added at load, so it runs before the capture listeners effects add: selection's and search's
// act on Escape too, and a listener added as the column opens would come after them.
window.addEventListener(
  "keydown",
  (event) => {
    if (event.key !== "Escape" || !close || autoPopoverOpen()) return;
    event.preventDefault();
    event.stopPropagation();
    close();
  },
  true,
);
