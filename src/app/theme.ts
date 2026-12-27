import type { Theme } from "../ipc/bindings/Theme";
import { dressWindow } from "../ipc/commands";
import { unasked } from "./failure";

export const THEMES: readonly Theme[] = ["system", "dark", "light", "black"];
export const DEFAULT_THEME: Theme = "dark";

const root = document.documentElement;
const light = window.matchMedia("(prefers-color-scheme: light)");
const still = window.matchMedia("(prefers-reduced-motion: reduce)");
let chosen: Theme = DEFAULT_THEME;

// Windows changed its own setting, or the window has just been told to follow it again.
light.addEventListener("change", () => {
  if (chosen === "system") wearTheme(chosen);
});

/**
 * Puts a theme on the page and on the window around it. It cross-fades from the one already there,
 * as one picture of the page over another; with none there yet, nothing fades. DECISIONS.md "The look".
 */
export function wearTheme(theme: Theme) {
  chosen = theme;
  void dressWindow(theme).catch(unasked);
  const worn = root.dataset.theme;
  if (worn === undefined || worn === inForce() || still.matches) put();
  else document.startViewTransition(put).ready.catch(unasked);
}

function put() {
  root.dataset.theme = inForce();
}

function inForce() {
  if (chosen !== "system") return chosen;
  return light.matches ? "light" : "dark";
}
