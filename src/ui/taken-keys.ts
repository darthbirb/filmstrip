import type { KeyboardEvent } from "react";

import type { Key } from "./tooltip";

/** Has a control take these keys while it has the focus, and marks it so `keyTaken` can tell. */
export function takeKeys(keys: readonly string[], act: () => void) {
  return {
    "data-takes": keys.join(" "),
    onKeyDown: (event: KeyboardEvent) => {
      if (!keys.includes(event.key)) return;
      event.preventDefault();
      act();
    },
  };
}

/** Whether what has the focus takes this key for itself, so it does nothing elsewhere. */
export function keyTaken(key: Key, focus: Element | null = document.activeElement) {
  return focus instanceof HTMLElement && (focus.dataset.takes?.split(" ").includes(key) ?? false);
}
