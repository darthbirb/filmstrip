import { afterEach, beforeEach, expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-react";

import { colour, faint } from "../dev/ink";
import { settled } from "../dev/places";
import { overlapping, past } from "../dev/room";
import { FolderCard } from "./FolderCard";

// A folder a search found: the card lifts, and the picture on it never moves. DESIGN.md "Components".

const none = () => undefined;
const THEMES = ["dark", "light", "black"];
const LONG = "a-name-that-goes-on-and-on-and-on-and-on-and-on-and-on-and-on";
const PICTURE = "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7";
const root = document.documentElement;

// Wider than the widest card: hovering can scroll a page that is narrower, and the card with it.
beforeEach(() => page.viewport(800, 600));
afterEach(() => {
  delete root.dataset.theme;
  root.style.fontSize = "";
});

const box = (element: Element) => element.getBoundingClientRect();
const place = (element: Element) => {
  const { left, top, width, height } = box(element);
  return [left, top, width, height];
};

const card = (width = 500) => (
  <div style={{ width, padding: 20 }}>
    <FolderCard
      title={width < 500 ? LONG : "Cairo"}
      count={41_236}
      above={["Pictures", "Trips"]}
      matched={{ kind: "label", key: "location", value: width < 500 ? LONG : "cairo" }}
      cover={PICTURE}
      onOpen={none}
      onScope={none}
    />
  </div>
);
const open = () => page.getByRole("button", { name: /^(Cairo|a-name)/ });
const glass = () => page.getByRole("button", { name: /^Search in/ });

test("the card lifts and goes down onto its shadow, and its picture and its glass stay where they are", async () => {
  const screen = await render(card());
  const picture = screen.container.querySelector("img") as Element;
  const still = [picture, picture.parentElement as Element, glass().element()];
  const button = open().element();
  const [at, rest] = [still.map(place), place(button)];
  await userEvent.hover(open());
  await settled();
  expect(place(button)).toEqual([(rest[0] ?? 0) - 1, (rest[1] ?? 0) - 1, rest[2], rest[3]]);
  expect(still.map(place)).toEqual(at);

  const down: unknown[] = [];
  button.addEventListener("pointerup", () => {
    down.push(getComputedStyle(button).transform, ...still.map(place));
  });
  await userEvent.click(open(), { delay: 200 });
  expect(down).toEqual(["matrix(1, 0, 0, 1, 3, 3)", ...at]);
});

test("the picture is outlined in the line's black, and a click on it is a click on the card", async () => {
  let opened = 0;
  const screen = await render(
    <FolderCard
      title="Cairo"
      count={3}
      above={[]}
      matched={{ kind: "tag", value: "dawn" }}
      cover={PICTURE}
      onOpen={() => {
        opened += 1;
      }}
      onScope={none}
    />,
  );
  const frame = screen.container.querySelector("img")?.parentElement as Element;
  for (const theme of THEMES) {
    root.dataset.theme = theme;
    const { borderTopColor, borderTopWidth, boxShadow } = getComputedStyle(frame);
    expect([borderTopColor, borderTopWidth, boxShadow], theme).toEqual([
      colour("line"),
      "2px",
      "none",
    ]);
  }
  const { left, top, width, height } = box(frame);
  const under = document.elementFromPoint(left + width / 2, top + height / 2);
  expect(under?.closest("button")).toBe(open().element());
  (under as HTMLElement).click();
  expect(opened).toBe(1);
});

test("what it says can be read at rest and under the pointer, and the glass shows it is lit", async () => {
  const screen = await render(card());
  await expect
    .element(open())
    .toHaveAccessibleName(/^Cairo in Pictures › Trips , 41,236 files Label location cairo$/);
  for (const theme of THEMES) {
    root.dataset.theme = theme;
    for (const control of [open(), glass()]) {
      await userEvent.unhover(glass());
      await settled();
      expect(faint(screen.container), theme).toEqual([]);
      await userEvent.hover(control);
      await settled();
      expect(faint(screen.container), theme).toEqual([]);
    }
    expect(getComputedStyle(glass().element()).backgroundColor, theme).toBe(colour("chosen"));
  }
});

test("the keyboard's ring stands clear of the card's shadow, and the glass is its next stop", async () => {
  await render(card());
  await userEvent.tab();
  expect(document.activeElement).toBe(open().element());
  const { outlineOffset, outlineColor } = getComputedStyle(open().element());
  expect(Number.parseFloat(outlineOffset)).toBeGreaterThan(3);
  expect(outlineColor).toBe(colour("focus"));
  await userEvent.tab();
  expect(document.activeElement).toBe(glass().element());
});

for (const [width, size] of [
  [300, 16],
  [240, 16],
  [400, 32],
] as const) {
  test(`with no room for its width, ${width}px at ${size}px text, nothing on it touches or is cut off`, async () => {
    root.style.fontSize = `${size}px`;
    const screen = await render(card(width));
    const whole = open().element();
    expect(past(whole)).toEqual([]);
    const [button, name, count] = [
      box(glass().element()),
      box(screen.getByText(LONG).first().element()),
      box(screen.getByText("41,236 files").element()),
    ];
    const picture = box(screen.container.querySelector("img") as Element);
    expect(count.right).toBeLessThanOrEqual(box(whole).right);
    for (const words of [name, count]) {
      const beside = words.left >= picture.right || words.top >= picture.bottom;
      const clear = words.right <= button.left || words.top >= button.bottom;
      expect([beside, clear]).toEqual([true, true]);
    }
    expect(picture.right).toBeLessThanOrEqual(button.left);
    expect(name.width).toBeGreaterThan(size * 4);
    expect(overlapping(screen.container)).toHaveLength(1);
  });
}
