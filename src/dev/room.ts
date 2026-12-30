import { restingBox } from "../ui/Still";

// For tests: what has no room where it stands, measured as the browser laid it out.

const box = (element: Element) => element.getBoundingClientRect();

/**
 * What is drawn past either side of `within`: a word, a control or a picture. The upright before a
 * line of figures hangs out of it, cut off.
 */
export function past(within: Element) {
  const edge = box(within);
  return [...within.querySelectorAll("*")]
    .filter((one) => !one.closest("[inert], [popover], .sr-only"))
    .filter((one) => one.checkVisibility({ visibilityProperty: true }))
    .filter((one) => {
      const { left, right, width } = box(one);
      return (
        width > 0 &&
        ((left < edge.left - 0.5 && !one.closest("[data-hangs]")) || right > edge.right + 0.5)
      );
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

/** Every box inside `within` that something could scroll sideways, but for a name cut short and a field. */
export const slides = (within: Element) =>
  [within, ...within.querySelectorAll("*")]
    .filter((one) => !one.matches(".sr-only, input"))
    .filter((one) => getComputedStyle(one).textOverflow !== "ellipsis")
    .filter((one) => {
      const was = one.scrollLeft;
      one.scrollLeft = 1000;
      const slid = one.scrollLeft !== was;
      one.scrollLeft = was;
      return slid;
    })
    .map((one) => `${one.tagName} ${one.className} ${one.textContent?.slice(0, 40)}`);

const px = (name: string) =>
  Number.parseFloat(getComputedStyle(document.documentElement).getPropertyValue(name));

/** Half a pixel lost to a hairline shows on no screen. */
const SLACK = 0.6;

/** Each visible raised control whose shadow or focus ring something round it would cut off. */
export function cutOff(within: Element = document.body) {
  const ring = px("--focus-gap") + px("--focus-width");
  const cut: string[] = [];
  for (const control of within.querySelectorAll<HTMLElement>(".raise, .split, .field")) {
    if (control.closest("[inert]") || !control.checkVisibility({ visibilityProperty: true })) {
      continue;
    }
    const field = control.matches(".field") && !control.matches(".raise");
    const inField = control.matches(".focus-ring-field");
    if (field && !inField) continue;
    const room = inField ? px("--focus-gap-field") + px("--focus-width") : ring;
    // At rest, wherever a test before left the pointer.
    const at = restingBox(control);
    if (at.width === 0) continue;
    const free = { x: true, y: true };
    for (let up = control.parentElement; up; up = up.parentElement) {
      const { overflowX, overflowY } = getComputedStyle(up);
      const edge = box(up);
      // What a scroller holds off its far end is not cut off, only not scrolled to yet.
      const wide = up.scrollWidth > up.clientWidth;
      const tall = up.scrollHeight > up.clientHeight;
      const short = [
        free.x && overflowX !== "visible" && at.left - room < edge.left - SLACK && "left",
        free.x &&
          overflowX !== "visible" &&
          !wide &&
          at.right + room > edge.right + SLACK &&
          "right",
        free.y && overflowY !== "visible" && at.top - room < edge.top - SLACK && "top",
        free.y &&
          overflowY !== "visible" &&
          !tall &&
          at.bottom + room > edge.bottom + SLACK &&
          "bottom",
      ].filter(Boolean);
      if (short.length > 0) {
        const name = control.getAttribute("aria-label") ?? control.textContent;
        cut.push(`${name}: ${short.join(", ")} by <${up.tagName} class="${up.className}">`);
      }
      if (wide && overflowX !== "visible") free.x = false;
      if (tall && overflowY !== "visible") free.y = false;
      if (up.matches("dialog, [popover]")) break;
    }
  }
  return cut;
}

/** Short words drawn on more than one line. */
export function broken(within: Element) {
  const walker = document.createTreeWalker(within, NodeFilter.SHOW_TEXT);
  const split: string[] = [];
  while (walker.nextNode()) {
    const text = walker.currentNode.nodeValue ?? "";
    for (const word of text.matchAll(/[\p{L}’“”]+/gu)) {
      const range = document.createRange();
      range.setStart(walker.currentNode, word.index);
      range.setEnd(walker.currentNode, word.index + word[0].length);
      if (new Set([...range.getClientRects()].map((one) => Math.round(one.top))).size > 1) {
        split.push(word[0]);
      }
    }
  }
  return split;
}

/** What stands on its own in `within`: a control whole, or words with everything in them. */
function standing(within: Element) {
  const own = (one: Element) =>
    one.matches("button, label, input, .field") ||
    [...one.childNodes].some((node) => node.nodeType === 3 && node.nodeValue?.trim());
  return [...within.querySelectorAll("*")]
    .filter((one) => !one.closest("[inert], [popover], .sr-only, .absolute"))
    .filter((one) => one.checkVisibility({ visibilityProperty: true }) && own(one))
    .filter((one) => {
      for (let up = one.parentElement; up && up !== within; up = up.parentElement) {
        if (own(up)) return false;
      }
      return true;
    });
}

/** Pairs in `within` that lie on one another, or stand side by side closer than `least`. */
export function touching(within: Element, least = 4) {
  const all = standing(within)
    .map((one) => seen(one, within))
    .filter((each) => each.right - each.left > 0.5 && each.bottom - each.top > 0.5);
  return all.flatMap((a, index) =>
    all
      .slice(index + 1)
      .filter((b) => Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1)
      .filter((b) => Math.min(a.right, b.right) - Math.max(a.left, b.left) > 0.5 - least)
      .map((b) => `${a.name?.slice(0, 40)} by ${b.name?.slice(0, 40)}`),
  );
}
