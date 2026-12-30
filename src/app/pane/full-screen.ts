import { useEffect, useLayoutEffect, useSyncExternalStore } from "react";
import { flushSync } from "react-dom";

import { autoPopoverOpen } from "../../ui/Menu";
import type { Key } from "../../ui/tooltip";
import { escapeCloses, escapeKey } from "../escape";
import { keyIsFree } from "../key-free";
import { fillWindow } from "./full-window";
import { getPaneItem, getPaneSet } from "./pane-store";
import { focusPicture, focusStage, forgetPictureFocus, regainFocus } from "./picture-focus";

// Full screen is a state of the pane, not a place you navigate to: leaving puts the pane back in
// whatever state it was in, docked or folded. DECISIONS.md "Full screen".
let full = false;
/** What had the focus as full screen was entered, for a pane folded again on the way out. */
let before: HTMLElement | null = null;
const listeners = new Set<() => void>();

export function getFullScreen() {
  return full;
}

/** Entering puts the focus on the picture, whichever way it was entered, so the arrows step at once. */
export function setFullScreen(next: boolean) {
  if (full === next) return;
  full = next;
  const shown = getPaneItem();
  if (full) {
    const at = document.activeElement;
    before = at instanceof HTMLElement && at !== document.body ? at : null;
  }
  if (!full) forgetPictureFocus();
  else if (shown !== null && getPaneSet().length === 1) focusPicture(shown);
  fillWindow(next);
  for (const listener of listeners) listener();
}

/** Leaves at once, for what is about to take the focus somewhere full screen hides. */
export function leaveFullScreen() {
  if (full) flushSync(() => setFullScreen(false));
}

export function useFullScreen() {
  return useSyncExternalStore(subscribe, getFullScreen);
}

/**
 * Escape leaves, wherever the focus is, unless an open menu, list or dialog keeps the press. It
 * claims the press, so a later listener does not act on it too.
 */
export function useEscapeLeavesFullScreen() {
  const shown = useFullScreen();
  useEffect(() => {
    if (!shown) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || autoPopoverOpen()) return;
      if (document.querySelector("dialog[open]") || escapeCloses() !== "fullScreen") return;
      event.preventDefault();
      setFullScreen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [shown]);
}

/**
 * F11 goes in while the pane has something to show, and always out. The press is claimed even when
 * it does nothing, or a browser would fill the screen itself; held down, it acts once.
 */
export function useFullScreenKey(showing: boolean) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "F11") return;
      const free = keyIsFree(event);
      event.preventDefault();
      if (!free || event.repeat || !(full || showing)) return;
      setFullScreen(!full);
    };
    // On its way down, since a field keeps every press in it to itself.
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [showing]);
}

/** The key the button in the pane's header ends in: Esc on the way out, while the next press would leave. */
export function fullScreenKey(): Key {
  return (full ? escapeKey("fullScreen") : null) ?? "F11";
}

/** What the pane shows has the focus in full screen, and leaving gives back one that would fall to the page. */
export function useFullScreenFocus() {
  const shown = useFullScreen();
  useLayoutEffect(() => {
    if (shown) {
      if (getPaneSet().length !== 1) focusStage();
      return;
    }
    const now = document.activeElement;
    const back = before;
    before = null;
    // The stage takes no focus in the docked pane, though it keeps for a moment one it had.
    const stage = now instanceof HTMLElement && now.matches("[data-stage]");
    if (stage) now.blur();
    if (back?.isConnected && (stage || !now || now === document.body || now.closest("[inert]"))) {
      back.focus({ preventScroll: true });
    }
  }, [shown]);
  // On every render, since what goes with the file before it may be what had the focus.
  useEffect(() => {
    if (shown) regainFocus();
  });
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
