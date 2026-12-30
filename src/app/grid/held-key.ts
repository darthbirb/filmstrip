import { MOVES } from "./keys";

/**
 * Calls `settle` once, when the key with this code is let go. Sooner when any key but a move is
 * pressed, so what that key acts on is settled first, or when the window loses the focus, as the
 * release is then never heard. Returns what to call to forget it.
 */
export function whenReleased(code: string, settle: () => void) {
  const stop = () => {
    window.removeEventListener("keyup", onKeyUp, true);
    window.removeEventListener("keydown", onKeyDown, true);
    window.removeEventListener("blur", done);
  };
  const done = () => {
    stop();
    settle();
  };
  const onKeyUp = (event: KeyboardEvent) => {
    if (event.code === code) done();
  };
  const onKeyDown = (event: KeyboardEvent) => {
    if (!MOVES.has(event.key)) done();
  };
  window.addEventListener("keyup", onKeyUp, true);
  window.addEventListener("keydown", onKeyDown, true);
  window.addEventListener("blur", done);
  return stop;
}
