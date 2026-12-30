import { afterEach, expect, test } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-react";
import { colour, faint } from "../dev/ink";
import { LEAST } from "../dev/least";
import { DragGhost } from "./DragGhost";

// What is dragged says what letting go will do, wherever the pointer is. DESIGN.md "Components".

const THEMES = ["dark", "light", "black"];
const LONG = "a-name-that-goes-on-and-on-and-on-and-on-and-on-and-on-and-on";
const root = document.documentElement;

afterEach(() => {
  delete root.dataset.theme;
  root.style.fontSize = "";
});

const ghost = () => document.querySelector(".fixed[aria-hidden=true]") as HTMLElement;
const at = (x: number, y: number, label = "Move 3 files to Lisbon", refused = false) => (
  <DragGhost x={x} y={y} stacked refused={refused} label={label} />
);

test("it is flat, outlined as what lies over the window is, and its words can be read", async () => {
  await render(at(100, 100, "Archive is offline", true));
  for (const theme of THEMES) {
    root.dataset.theme = theme;
    const { boxShadow, borderTopColor, borderTopWidth, backgroundColor } = getComputedStyle(
      ghost(),
    );
    expect([boxShadow, borderTopColor, borderTopWidth, backgroundColor], theme).toEqual([
      "none",
      colour("line"),
      "2px",
      colour("card"),
    ]);
    expect(faint(ghost()), theme).toEqual([]);
  }
});

for (const [width, height, size] of [
  [1280, 800, 16],
  [1280, 800, 32],
  [640, 480, 16],
  [640, 480, 32],
  ...LEAST,
] as const) {
  test(`in ${width} by ${height} at ${size}px text it is whole at every edge, and off the pointer`, async () => {
    await page.viewport(width, height);
    root.style.fontSize = `${size}px`;
    const screen = await render(at(0, 0));
    for (const label of ["Move 3 files to Lisbon", `Move 1,204 files to ${LONG}`]) {
      for (const x of [0, width / 2, width - 1]) {
        for (const y of [0, height / 2, height - 1]) {
          await screen.rerender(at(x, y, label));
          const box = ghost().getBoundingClientRect();
          const where = `${label} at ${x}, ${y}`;
          expect(box.left, where).toBeGreaterThanOrEqual(0);
          expect(box.top, where).toBeGreaterThanOrEqual(0);
          expect(box.right, where).toBeLessThanOrEqual(width);
          expect(box.bottom, where).toBeLessThanOrEqual(height);
          const over = x > box.left && x < box.right && y > box.top && y < box.bottom;
          expect(over, where).toBe(false);
          const words = ghost().lastElementChild as HTMLElement;
          expect(words.textContent).toBe(label);
          expect(words.scrollWidth, where).toBeLessThanOrEqual(words.clientWidth + 1);
        }
      }
    }
  });
}
