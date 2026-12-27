/** The popover on top, or `null` when none is open. */
export const onTop = () =>
  [...document.querySelectorAll<HTMLElement>("[popover]:popover-open")].at(-1) ?? null;

/** Every transition and animation run to its end. */
export const settled = () =>
  Promise.all(
    document.getAnimations().map((animation) => animation.finished.catch(() => undefined)),
  );

/** Notes where the popover on top stands in each frame it is seen in; returns the places it took. */
export function watchPlaces() {
  const places = new Set<string>();
  let live = true;
  const look = () => {
    const open = onTop();
    if (open && getComputedStyle(open).visibility === "visible") {
      // Its place in the layout: on screen it is still growing.
      places.add(`${open.offsetLeft}, ${open.offsetTop}`);
    }
    if (live) requestAnimationFrame(look);
  };
  look();
  return () => {
    live = false;
    return [...places];
  };
}
