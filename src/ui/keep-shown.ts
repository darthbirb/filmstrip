const show = (element: Element) => element.scrollIntoView({ block: "nearest" });

/**
 * Keeps a row in sight, and the line easing open under it, until that line is at its height. Where
 * both do not fit, the row is the one shown. Hands back what stops it.
 */
export function keepShown(row: Element, line: Element) {
  const place = () => {
    show(line);
    show(row);
  };
  const growing = new ResizeObserver(place);
  growing.observe(line);
  let live = true;
  const eased = line.getAnimations().map((animation) => animation.finished);
  void Promise.allSettled(eased).then(() => {
    growing.disconnect();
    if (live) place();
  });
  return () => {
    live = false;
    growing.disconnect();
  };
}
