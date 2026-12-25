import { useSyncExternalStore } from "react";

// The file whose plate had no room for its extension, which leads the header's figures instead.
let led: number | null = null;
const listeners = new Set<() => void>();

function lead(next: number | null) {
  if (led === next) return;
  led = next;
  for (const listener of listeners) listener();
}

/** The header's figures for this file begin with its extension; returns what to call when they stop. */
export function leadHeader(itemId: number) {
  lead(itemId);
  return () => {
    if (led === itemId) lead(null);
  };
}

export function useHeaderExtension() {
  return useSyncExternalStore(subscribe, () => led);
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
