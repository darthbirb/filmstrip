import { getFullScreen } from "./full-screen";
import { focusPicture } from "./picture-focus";

// Only a focus that fell to the page is taken back; any focus that moves on purpose drops the request.
// A frame or a tile given the focus is held until the focus moves on, as its list may drop it yet.
let wanted:
  | { name: string }
  | { frame: HTMLElement | null }
  | { inGrid: HTMLElement | null }
  | null = null;

const STRIP = '[role="listbox"][aria-label="Filmstrip"]';
const GRID = '[data-drop="grid"]';

const onFocusIn = (event: FocusEvent) => {
  if (wanted && "frame" in wanted && event.target === wanted.frame) return;
  if (wanted && "inGrid" in wanted && event.target === wanted.inGrid) return;
  drop();
};

function drop() {
  wanted = null;
  document.removeEventListener("focusin", onFocusIn);
}

/** No focus is asked of the next bar. */
export function forgetActFocus() {
  drop();
}

function lost() {
  const now = document.activeElement;
  return now === null || now === document.body;
}

/**
 * The act takes its file's bar with it, so the same button on the next bar takes the focus, or
 * failing that the strip's frame or the picture. DECISIONS.md "The pane".
 */
export function keepFocusThrough(name: string, act: Promise<unknown>) {
  const from = document.activeElement;
  drop();
  wanted = { name };
  document.addEventListener("focusin", onFocusIn);
  void act.finally(() => {
    if (wanted && "name" in wanted && document.activeElement !== from && !lost()) drop();
  });
}

/** A bar just drawn for this file answers a request: its button of that name, else the strip. */
export function answerOnBar(bar: HTMLElement, shown: number) {
  if (wanted === null || !("name" in wanted)) return;
  if (!lost()) return drop();
  const { name } = wanted;
  const button = [...bar.querySelectorAll("button")].find((one) => nameOf(one) === name);
  if (button) {
    drop();
    button.focus();
    // On a bar out of sight in full screen it cannot take it.
    if (getFullScreen() && lost()) focusPicture(shown);
    return;
  }
  wanted = { frame: null };
  if (!bar.parentElement?.querySelector(STRIP)) answerOnStrip(null, shown);
}

/**
 * The strip answers what its bar could not: the frame shown takes the focus once drawn, or the
 * picture when the strip runs through a place the file has left, or goes. A frame that took it and
 * then left with the file hands it on the same way.
 */
export function answerOnStrip(
  frame: HTMLElement | null,
  outside: number | null,
  shown: number | null = outside,
) {
  if (wanted === null || !("frame" in wanted)) return;
  if (wanted.frame?.isConnected) return;
  if (!lost()) return drop();
  if (frame) {
    wanted = { frame };
    frame.focus({ preventScroll: true });
    if (getFullScreen() && lost() && shown !== null) {
      drop();
      focusPicture(shown);
    }
  } else if (outside !== null) {
    drop();
    focusPicture(outside);
  }
}

/** A pane with no file left is about to leave full screen, and the grid has the focus after it. */
export function keepFocusForGrid() {
  drop();
  wanted = { frame: null };
  document.addEventListener("focusin", onFocusIn);
}

/** A pane left with no file hands the focus to the grid. */
export function answerOnEmpty() {
  if (wanted === null || "inGrid" in wanted) return;
  if (!lost()) return drop();
  wanted = { inGrid: null };
  const grid = document.querySelector<HTMLElement>(GRID);
  if (grid) answerOnGrid(grid);
}

/**
 * The grid answers what an emptied pane could not: its tile in the tab order takes the focus, or
 * the grid itself when it has none; and again once its list drops the tile that took it.
 */
export function answerOnGrid(grid: HTMLElement) {
  if (wanted === null || !("inGrid" in wanted)) return;
  if (wanted.inGrid?.isConnected) return;
  if (!lost()) return drop();
  const tile = grid.querySelector<HTMLElement>('[data-item][tabindex="0"]') ?? grid;
  wanted = { inGrid: tile };
  tile.focus();
}

function nameOf(button: HTMLButtonElement) {
  const label = button.getAttribute("aria-label");
  if (label !== null) return label;
  return [...button.childNodes]
    .filter((node) => !(node instanceof Element && node.getAttribute("aria-hidden") === "true"))
    .map((node) => node.textContent)
    .join("")
    .trim();
}
