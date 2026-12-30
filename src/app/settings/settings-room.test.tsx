import { afterEach, beforeEach, expect, test } from "vitest";
import { page } from "vitest/browser";
import { faint } from "../../dev/ink";
import { LEAST } from "../../dev/least";
import { broken, cutOff, overlapping, past, shortened, slides, touching } from "../../dev/room";
import {
  button,
  calm,
  dialog,
  LONG,
  putBack,
  STATES,
  type State,
  section,
  standing,
} from "../../dev/settings-states";

// Every section of Settings in each window and text size: nothing cut, touching or out of reach.
// DESIGN.md "Components".

const root = document.documentElement;
const box = (element: Element) => element.getBoundingClientRect();

beforeEach(calm);
afterEach(putBack);

/** What scrolls in the section and has more in it than it shows. */
const scrollers = () =>
  [section(), ...section().querySelectorAll<HTMLElement>("*")].filter(
    (one) =>
      ["auto", "scroll"].includes(getComputedStyle(one).overflowY) &&
      one.scrollHeight > one.clientHeight + 1,
  );

/** Words that are the app's own, which are never cut: its buttons, its settings and its answers. */
const cutWords = () =>
  [...dialog().querySelectorAll("[data-label], [data-words], [data-setting]")]
    .filter((one) => !one.closest("[inert]") && shortened(one))
    .map((one) => one.textContent);

const SIZES = [
  [1280, 800, 16],
  [1280, 800, 32],
  [960, 600, 16],
  [960, 600, 32],
  [640, 480, 16],
  ...LEAST,
] as const;

for (const state of STATES) {
  test(`${state.what}: nothing is cut, touching or out of reach at any size`, async () => {
    const wrong: Record<string, string[]> = {};
    for (const [width, height, size] of SIZES) {
      calm();
      await page.viewport(width, height);
      root.style.fontSize = `${size}px`;
      await standing(state, () => {
        wrong[`${width} by ${height}, ${size / 0.16}%`] = troubles(state, size);
      });
    }
    expect(Object.entries(wrong).filter(([, found]) => found.length > 0)).toEqual([]);
  });
}

const least = (one: string) => one.replace(/ class="[^"]*"/, "").slice(0, 160);

function troubles(state: State, size: number) {
  const seen = section();
  const found: string[] = [];
  if (state.asks) {
    // Its ring and its shadow too.
    const cancel = box(button("Cancel").element());
    for (let up = button("Cancel").element().parentElement; up; up = up.parentElement) {
      if (up === dialog()) break;
      if (getComputedStyle(up).overflowY === "visible") continue;
      if (cancel.top - 6 < box(up).top || cancel.bottom + 6 > box(up).bottom) {
        found.push(`Cancel is out of sight in ${up.className}`);
      }
    }
  }
  found.push(...faint(dialog()).map((one) => `faint: ${one}`));
  for (const one of scrollers()) one.scrollTop = 0;
  found.push(
    ...past(seen).map((one) => `past the side: ${one}`),
    ...slides(dialog()).map((one) => `slides: ${one}`),
    ...overlapping(seen).map((one) => `over: ${one}`),
    ...touching(seen).map((one) => `touching: ${one}`),
    ...cutOff(dialog()).map((one) => `cut off: ${one}`),
    ...cutWords().map((one) => `cut words: ${one}`),
    ...[...seen.querySelectorAll("[data-asked] p")]
      .flatMap(broken)
      .filter((word) => !LONG.includes(word))
      .map((one) => `broken: ${one}`),
    ...scrollers()
      .filter((one) => one.clientHeight < size * 3.5)
      .map((one) => `scrolls in only ${one.clientHeight}px: ${one.className}`),
  );
  // Scrolled to the end, the last thing in it is whole.
  for (const one of scrollers()) one.scrollTop = one.scrollHeight;
  const last = [...seen.querySelectorAll("button, p")]
    .filter((one) => one.checkVisibility({ visibilityProperty: true }))
    .at(-1) as Element;
  if (box(last).bottom + 6 > box(dialog()).bottom) found.push(`out of reach: ${last.textContent}`);
  return found.map(least);
}

for (const [width, height, size] of LEAST) {
  test(`all that Remove Source loses is said beside a scrollbar in ${width} by ${height} at ${size / 0.16}%`, async () => {
    await page.viewport(width, height);
    root.style.fontSize = `${size}px`;
    await standing(STATES.find((one) => one.asks) as State, async () => {
      // This browser's scrollbars take no room, so theirs is taken for them.
      const scroller = scrollers()[0] as HTMLElement;
      scroller.style.paddingRight = `calc(${getComputedStyle(scroller).paddingRight} + 10px)`;
      const said = page.getByText(/covers and destination keys\./).element();
      expect([past(section()), slides(dialog()), cutWords(), broken(said)]).toEqual([
        [],
        [],
        [],
        [],
      ]);
      expect(said.scrollWidth).toBeLessThanOrEqual(said.clientWidth);
    });
  });
}

test("in the narrowest section a key's × stays at the end of its line", async () => {
  await page.viewport(624, 326);
  root.style.fontSize = "32px";
  await standing(STATES.find((one) => one.what === "Destination Keys") as State, () => {
    const dismiss = box(button("Remove Key 1").element());
    const folder = box(button(/^Lisbon/).element());
    expect(dismiss.bottom).toBeLessThanOrEqual(folder.top);
    expect(Math.abs(dismiss.right - folder.right)).toBeLessThan(2);
  });
});
