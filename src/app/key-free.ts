import { autoPopoverOpen } from "../ui/Menu";
import { keyTaken } from "../ui/taken-keys";
import type { AskKey } from "../ui/tooltip";

const FIELD = "input, textarea, select, [contenteditable]";
const SURFACE = "[role=menu], [popover], [data-question]";

type Options = {
  /** Leaves Ctrl, Alt, Shift and the Windows key for the caller to judge. */
  modifiers?: boolean;
};

/** Whether something open has the keys: a popover, or the menu or question the focus is in. */
export function surfaceHasKeys(focus: Element | null = document.activeElement) {
  return autoPopoverOpen() || Boolean(focus?.closest(SURFACE));
}

/**
 * Whether a key is the app's: nothing took it first, no modifier is held, and no field, menu,
 * popover, question or dialog has it.
 */
export function keyIsFree(event: KeyboardEvent, { modifiers = false }: Options = {}) {
  if (event.defaultPrevented) return false;
  if (!modifiers && (event.ctrlKey || event.altKey || event.metaKey || event.shiftKey)) {
    return false;
  }
  const target = event.target instanceof Element ? event.target : null;
  if (target?.closest(FIELD) || surfaceHasKeys(target)) return false;
  return document.querySelector("dialog[open]") === null;
}

/**
 * A tooltip's key, and none while something open has the keys or the control with the focus takes
 * that one. A field that has the focus takes none off what is shown elsewhere. DESIGN.md "Words".
 */
export function whileFree(ask: AskKey): AskKey {
  return (button) => {
    const key = surfaceHasKeys() ? null : ask(button);
    return key && keyTaken(key) ? null : key;
  };
}
