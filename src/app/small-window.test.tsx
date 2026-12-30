import { afterEach, beforeEach, expect, test } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-react";
import { asReleased, LEAST } from "../dev/least";
import { App } from "./App";
import { checkAll, clearChecked } from "./grid/selection";
import { loadIndex, resetIndex } from "./navigation/index-store";
import { setPlace } from "./place";
import { updatePreferences } from "./preferences";

// The rows round the grid at the least the window goes to. DECISIONS.md "The window".

const root = document.documentElement;

beforeEach(async () => {
  resetIndex();
  await loadIndex();
  clearChecked();
});

afterEach(() => {
  root.style.fontSize = "";
  updatePreferences({ hidden: undefined });
});

const box = (element: Element) => element.getBoundingClientRect();
const header = (name: string) =>
  page.getByRole("button", { name }).element().closest(".h-header") as Element;

for (const [width, height, size, tall, left] of [
  [640, 480, 16, { bar: 48, header: 58, ticks: 62 }, 200],
  [640, 480, 32, { bar: 72, header: 88, ticks: 88 }, 160],
  [...LEAST[0], { bar: 36, header: 44, ticks: 44 }, 160],
  [...LEAST[1], { bar: 72, header: 88, ticks: 88 }, 64],
  [...LEAST[2], { bar: 48, header: 58, ticks: 62 }, 300],
] as const) {
  test(`at ${size}px in ${width} by ${height} the rows round the grid hold what is in them, and leave it room`, async () => {
    await page.viewport(width, height);
    asReleased();
    updatePreferences({ hidden: { nav: false, pane: true } });
    // After the preferences, which set the root's size themselves.
    root.style.fontSize = `${size}px`;
    setPlace({
      kind: "folder",
      sourceId: 1,
      path: [
        { id: 1, title: "Pictures" },
        { id: 4, title: "Trips" },
      ],
    });
    await render(<App />);
    await expect.element(page.getByRole("button", { name: "hotel.jpg" })).toBeInTheDocument();
    checkAll();
    const ticks = page.getByRole("toolbar", { name: "Selection" });
    await expect
      .poll(() => ticks.elements().length && box(ticks.element()).height)
      .toBe(tall.ticks);
    await expect
      .poll(() => box(ticks.element()).bottom)
      .toBeLessThanOrEqual(box(page.getByRole("main").element()).bottom + 0.1);

    const bar = page.getByRole("banner").element();
    const place = page.getByRole("navigation", { name: "Location" }).element();
    const row = page.getByRole("main").element().firstElementChild as Element;
    expect(row.contains(place)).toBe(true);
    const outline = 2;
    expect(box(bar).height).toBe(tall.bar);
    expect(box(row).height + outline).toBe(tall.header);
    const nav = width === 640 && size === 16 ? "Hide Navigation" : "Show Navigation";
    for (const name of [nav, "Show Pane"]) {
      expect(box(header(name)).height, name).toBe(tall.header);
      expect(box(header(name)).bottom, name).toBeCloseTo(box(row).bottom + outline, 1);
    }
    for (const holder of [bar, row, ticks.element()]) {
      for (const button of holder.querySelectorAll("button, input[type=search]")) {
        if (button.closest("[inert], [popover]")) continue;
        expect(box(button).top, button.outerHTML).toBeGreaterThanOrEqual(box(holder).top - 0.1);
        expect(box(button).bottom, button.outerHTML).toBeLessThanOrEqual(box(holder).bottom + 0.1);
      }
    }
    const word = page.getByRole("banner").getByText("Search", { exact: true }).element();
    expect(word.scrollWidth).toBeLessThanOrEqual(word.clientWidth);

    const grid = document.querySelector("[data-drop=grid]") as HTMLElement;
    expect(box(grid).height).toBeGreaterThan(left);
  });
}
