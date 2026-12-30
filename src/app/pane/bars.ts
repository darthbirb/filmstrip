import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { flushSync } from "react-dom";

import { autoPopoverOpen } from "../../ui/Menu";
import { dragging } from "../grid/drag";
import { getFullScreen, useFullScreen } from "./full-screen";
import { pressedByPointer } from "./last-press";
import { focusStage, regainFocus } from "./picture-focus";
import { isRenaming } from "./rename";
import { volumeOpen } from "./volume-column";

// The bars over the picture in full screen: whether they are in, and what brings them and keeps
// them there. DECISIONS.md "Full screen".
let shown = false;
let timer: ReturnType<typeof setTimeout> | undefined;
const listeners = new Set<() => void>();

type Point = { x: number; y: number; screenX: number; screenY: number };
let pointer: Point | null = null;
/** Where the pointer rested as a key entered full screen, which asks for nothing until it moves. */
let resting: Point | null = null;
/** A press that began on the bars and is still down, as one on a video's track is. */
let pressed = false;
/** A press that began on the picture, which drags it wherever it goes. */
let panning = false;

const BARS = "[data-bars]";

/** A wait's token, in milliseconds. */
export function waitFor(token: string) {
  const value = getComputedStyle(document.documentElement).getPropertyValue(token);
  return Number.parseFloat(value) || 0;
}

/**
 * How far in from the window's top or bottom a bar stands. Measured in the layout, which a bar out
 * of sight keeps.
 */
function reaches(bar: "top" | "foot") {
  return document.querySelector<HTMLElement>(`[data-bars="${bar}"]`)?.offsetHeight ?? 0;
}

function pointerAsks() {
  if (!pointer || panning) return false;
  if (pointer.y < reaches("top") || pointer.y >= window.innerHeight - reaches("foot")) return true;
  return document.elementFromPoint(pointer.x, pointer.y)?.closest(BARS) != null;
}

function keyboardAsks() {
  const focus = document.activeElement;
  return focus?.closest(BARS) != null && focus.matches(":focus-visible");
}

/** What brings the bars in, and keeps them for as long as it is so. */
const asks = () => pointerAsks() || keyboardAsks() || isRenaming();

/** What only keeps them: something opened from them, or a drag. */
const keeps = () =>
  pressed ||
  autoPopoverOpen() ||
  volumeOpen() ||
  dragging() ||
  document.querySelector("dialog[open]") !== null;

function show(next: boolean) {
  if (shown === next) return;
  shown = next;
  for (const listener of listeners) listener();
}

/** Starts the pause over, at whose end the bars go unless something still holds them. */
function wait() {
  clearTimeout(timer);
  timer = setTimeout(() => {
    if (asks() || keeps()) return wait();
    // Out of sight they are inert, and a focus in them would fall to the page.
    if (document.activeElement?.closest(BARS)) focusStage();
    else regainFocus();
    show(false);
  }, waitFor("--linger"));
}

/** Brings the bars in, for as long as a pause at least. */
export function bringBars() {
  if (!getFullScreen()) return;
  show(true);
  wait();
}

function look() {
  if (!getFullScreen()) return;
  if (asks()) bringBars();
}

function stir() {
  if (shown) wait();
  look();
}

function track(event: PointerEvent) {
  const { clientX: x, clientY: y, screenX, screenY } = event;
  if (resting && resting.screenX === screenX && resting.screenY === screenY) return;
  resting = null;
  pointer = { x, y, screenX, screenY };
  // A release the page never heard of, as one outside the window may be.
  if (event.buttons === 0) letGo();
  look();
}

function leave(event: PointerEvent) {
  if (event.relatedTarget === null) pointer = null;
}

function press(event: PointerEvent) {
  track(event);
  const on = event.target instanceof Element && event.target.closest(BARS) !== null;
  pressed = on;
  panning = !on;
}

function letGo() {
  pressed = false;
  panning = false;
}

function release() {
  letGo();
  // A press on a bar's own ground leaves the focus with nothing.
  if (getFullScreen() && !keeps()) regainFocus();
  stir();
}

// Added at load, so where the pointer rests is known as full screen is entered.
window.addEventListener("pointermove", track, true);
window.addEventListener("pointerover", track, true);
window.addEventListener("pointerout", leave, true);
window.addEventListener("pointerdown", press, true);
window.addEventListener("pointerup", release, true);
window.addEventListener("pointercancel", release, true);

let tabbed = false;
window.addEventListener(
  "keydown",
  (event) => {
    tabbed = event.key === "Tab";
  },
  true,
);

/** Whether Tab has just moved the focus off this, and it was in a bar. */
export const tabbedFromBar = (from: Element | null) =>
  tabbed && !pressedByPointer() && from?.closest(BARS) != null;

/** Tab brings them before the browser looks for where it goes next, which passes what is inert. */
function reveal(event: KeyboardEvent) {
  if (event.key !== "Tab" || event.ctrlKey || event.altKey || event.metaKey) return;
  if (!getFullScreen() || shown || keeps()) return;
  flushSync(bringBars);
}

/** Runs the bars while full screen is up: mounted once, by the pane. */
export function useFullBars() {
  const full = useFullScreen();

  useLayoutEffect(() => {
    if (!full) return;
    resting = pressedByPointer() ? null : pointer;
    if (resting) pointer = null;
    look();
    window.addEventListener("keydown", reveal, true);
    const heard = ["focusin", "focusout", "toggle", "close"];
    for (const name of heard) document.addEventListener(name, stir, true);
    return () => {
      window.removeEventListener("keydown", reveal, true);
      for (const name of heard) document.removeEventListener(name, stir, true);
      clearTimeout(timer);
      show(false);
    };
  }, [full]);
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Where the pane's bars are: in their rows, over the picture, or out of sight. */
export type Bars = "docked" | "in" | "out";

const where = (): Bars => (getFullScreen() ? (shown ? "in" : "out") : "docked");

export function useBars() {
  useFullScreen();
  return useSyncExternalStore(subscribe, where);
}

/** What stands on the picture beside the bars: in sight with them, and for a pause of its own as it changes. */
export function useWithBars(changes: unknown, token: string) {
  const bars = useBars();
  const [seen, setSeen] = useState(changes);
  const [fresh, setFresh] = useState(true);
  if (seen !== changes) {
    setSeen(changes);
    setFresh(true);
  }
  // biome-ignore lint/correctness/useExhaustiveDependencies: each change is seen for its own pause.
  useEffect(() => {
    const over = setTimeout(() => {
      if (!shown && document.activeElement?.closest(BARS)) focusStage();
      setFresh(false);
    }, waitFor(token));
    return () => clearTimeout(over);
  }, [changes, token]);
  return bars !== "out" || fresh;
}

/** How tall a bar is, for what stands clear of it: kept at the root, where the picture's plates and the messages read it. */
export function useBarRoom(name: "--bars-foot" | "--bars-details") {
  const bar = useRef<HTMLDivElement>(null);
  const full = useFullScreen();
  useLayoutEffect(() => {
    const element = bar.current;
    if (!full || !element) return;
    const root = document.documentElement;
    const measure = () => root.style.setProperty(name, `${element.offsetHeight}px`);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => {
      observer.disconnect();
      root.style.removeProperty(name);
    };
  }, [full, name]);
  return bar;
}
