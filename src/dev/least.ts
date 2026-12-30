import { onTestFinished } from "vitest";

/**
 * The smallest pages the app is drawn in: width, height and root size. The first two are at 100% and
 * 200% on a 1920×1080 screen at 150% display scaling, the third at 100% on one that is not scaled.
 * DEVELOPMENT.md "Sizes to check".
 */
export const LEAST = [
  [480, 326, 16],
  [624, 326, 32],
  [480, 480, 16],
] as const;

/** Until this test ends, no row of readings at the window's foot, which only a dev build has. */
export function asReleased() {
  const style = document.createElement("style");
  style.textContent = "footer:has([data-testid=display-readout]) { display: none }";
  document.head.append(style);
  onTestFinished(() => style.remove());
}
