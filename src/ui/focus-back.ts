import { useCallback, useRef } from "react";

/**
 * The control a field stands in for, given the focus back once it is drawn again: `arm` as the
 * field closes with the focus in it, and `ref` on the control.
 */
export function useFocusBack() {
  const armed = useRef(false);
  const ref = useCallback((element: HTMLElement | null) => {
    if (!element || !armed.current) return;
    armed.current = false;
    element.focus();
  }, []);
  const arm = useCallback(() => {
    armed.current = true;
  }, []);
  return { ref, arm };
}

/** Gives the focus back to what a sheet hung from: the control in it that says so, or itself. */
export function focusOwner(anchor: HTMLElement) {
  const control = anchor.querySelector<HTMLElement>("[data-focus-back]");
  (control ?? anchor).focus({ preventScroll: true });
}
