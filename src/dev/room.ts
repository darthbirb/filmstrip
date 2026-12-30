// For tests: what has no room where it stands, measured as the browser laid it out.

const box = (element: Element) => element.getBoundingClientRect();

/** What is drawn past either side of `within`: a word, a control or a picture. */
export function past(within: Element) {
  const edge = box(within);
  return [...within.querySelectorAll("*")]
    .filter((one) => !one.closest("[inert], [popover], .sr-only"))
    .filter((one) => one.checkVisibility({ visibilityProperty: true }))
    .filter((one) => {
      const { left, right, width } = box(one);
      return width > 0 && (left < edge.left - 0.5 || right > edge.right + 0.5);
    })
    .map((one) => `${one.tagName} ${one.textContent?.slice(0, 40)}`);
}

/** Whether any words in `within` end in an ellipsis, a hair too long for their place included. */
export function shortened(within: Element) {
  return [within, ...within.querySelectorAll("*")]
    .filter((one) => getComputedStyle(one).textOverflow === "ellipsis")
    .some((one) => {
      const words = document.createRange();
      words.selectNodeContents(one);
      return box(words as unknown as Element).width > box(one).width + 0.01;
    });
}

/** What of an element is in sight inside `within`, once each scroller between has cut it. */
function seen(one: Element, within: Element) {
  let { left, right, top, bottom } = box(one);
  for (let up = one.parentElement; up && within.contains(up); up = up.parentElement) {
    if (getComputedStyle(up).overflowY === "visible") continue;
    const edge = box(up);
    [left, right] = [Math.max(left, edge.left), Math.min(right, edge.right)];
    [top, bottom] = [Math.max(top, edge.top), Math.min(bottom, edge.bottom)];
  }
  return { left, right, top, bottom, name: one.getAttribute("aria-label") ?? one.textContent };
}

/** Pairs of buttons, boxes and radios inside `within` that lie over one another. */
export function overlapping(within: Element) {
  const all = [...within.querySelectorAll("button, label")]
    .filter((one) => !one.closest("[inert], [popover]"))
    .map((one) => ({ one, ...seen(one, within) }))
    .filter((each) => each.right > each.left && each.bottom > each.top);
  return all.flatMap((a, index) =>
    all
      .slice(index + 1)
      .filter((b) => !a.one.contains(b.one) && !b.one.contains(a.one))
      .filter(
        (b) =>
          Math.min(a.right, b.right) - Math.max(a.left, b.left) > 0.5 &&
          Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 0.5,
      )
      .map((b) => `${a.name} over ${b.name}`),
  );
}

/** Every box inside `within` that something could scroll sideways, but for a name cut short. */
export const slides = (within: Element) =>
  [within, ...within.querySelectorAll("*")]
    .filter((one) => !one.matches(".sr-only"))
    .filter((one) => getComputedStyle(one).textOverflow !== "ellipsis")
    .filter((one) => {
      const was = one.scrollLeft;
      one.scrollLeft = 1000;
      const slid = one.scrollLeft !== was;
      one.scrollLeft = was;
      return slid;
    })
    .map((one) => `${one.tagName} ${one.className} ${one.textContent?.slice(0, 40)}`);
