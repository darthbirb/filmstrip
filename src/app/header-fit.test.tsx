import { beforeEach, expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-react";

import { App } from "./App";
import { loadIndex, resetIndex } from "./navigation/index-store";
import { type Place, setPlace } from "./place";
import { getPreferences, updatePreferences } from "./preferences";

// The whole window against the dev mock, at the least it can be and the widths it is drawn at.

const CAIRO: Place & { kind: "folder" } = {
  kind: "folder",
  sourceId: 1,
  path: [
    { id: 1, title: "Pictures" },
    { id: 4, title: "Trips" },
    { id: 6, title: "Cairo" },
  ],
};
const PLACES: [string, Place][] = [
  ["a folder", CAIRO],
  ["the Sorting Box", { kind: "sorting" }],
  ["the Trash", { kind: "trash" }],
  ["a search", { kind: "search", query: "path:Pictures/Trips/Cairo pyramid", back: CAIRO }],
];
// Width, height and interface size, as a percentage.
const WINDOWS: [number, number, number][] = [
  [1280, 800, 100],
  [1024, 700, 100],
  [800, 600, 100],
  [640, 480, 100],
  [640, 480, 200],
  [480, 326, 100],
  [480, 480, 100],
  [624, 326, 200],
];

beforeEach(async () => {
  document.documentElement.style.fontSize = "";
  updatePreferences({
    scale: 1,
    widths: undefined,
    hidden: undefined,
    sort: undefined,
    tile: undefined,
  });
  resetIndex();
  await loadIndex();
});

const box = (element: Element) => element.getBoundingClientRect();
const seen = (element: HTMLElement) =>
  element.checkVisibility({ visibilityProperty: true }) && !element.closest("[inert]");

/** The header's row, by the tile size's button, which every place has. */
function headerRow() {
  const tile = [...document.querySelectorAll<HTMLElement>("main button")].find(
    (button) => button.textContent?.startsWith("Tile Size") && seen(button),
  );
  const row = tile?.parentElement;
  if (!row) throw new Error("no header");
  return row;
}

const inWindow = (element: Element) => {
  const { left, top, right, bottom } = box(element);
  return left >= 0 && top >= 0 && right <= window.innerWidth && bottom <= window.innerHeight;
};

for (const [width, height] of [
  [640, 480],
  [624, 326],
] as const)
  test(`in ${width} × ${height} at 200% the sort's menu and a deep path's are whole or scroll inside it`, async () => {
    await page.viewport(width, height);
    updatePreferences({ scale: 2 });
    const above = Array.from({ length: 12 }, (_, n) => ({ id: 100 + n, title: `Level ${n + 1}` }));
    setPlace({ ...CAIRO, path: [...above, { id: 6, title: "Cairo" }] });
    const screen = await render(<App />);
    const main = screen.getByRole("main");
    await main.getByRole("button", { name: /^Sort: / }).click();
    const reverse = main.getByRole("button", { name: "Reverse Oldest First" });
    await expect.element(reverse).toBeVisible();
    if (height < 480) reverse.element().scrollIntoView({ block: "nearest" });
    await expect.poll(() => inWindow(reverse.element())).toBe(true);
    await reverse.click();
    expect(getPreferences().sort?.folder?.dir).toBe("asc");
    await userEvent.keyboard("{Escape}");

    await main.getByRole("button", { name: "Folders Above" }).click();
    await userEvent.keyboard("{End}");
    const last = main.getByRole("menuitem", { name: "Level 12" });
    await expect.element(last).toHaveFocus();
    await expect.poll(() => inWindow(last.element())).toBe(true);
    await userEvent.keyboard("{Home}");
    await expect
      .poll(() => inWindow(main.getByRole("menuitem", { name: "Level 1", exact: true }).element()))
      .toBe(true);
  });

for (const [width, height, size] of WINDOWS) {
  test(`the header fits a ${width} × ${height} window at ${size}%, in every place`, async () => {
    await page.viewport(width, height);
    document.documentElement.style.fontSize = `${(size * 16) / 100}px`;
    setPlace(CAIRO);
    await render(<App />);
    const main = document.querySelector("main") as HTMLElement;
    for (const [place, at] of PLACES) {
      setPlace(at);
      const over = () => {
        const buttons = [...headerRow().querySelectorAll<HTMLElement>("button")]
          .filter((button) => seen(button) && !button.closest("[popover]") && box(button).width > 0)
          .map((button) => ({ name: button.title || button.textContent, at: box(button) }))
          // A button that lies under the whole header is not beside anything.
          .filter(({ at }) => at.width < box(headerRow()).width / 2)
          .sort((a, b) => a.at.left - b.at.left);
        const edge = box(main);
        return buttons.flatMap(({ name, at }, index) => {
          const next = buttons[index + 1];
          const outside = at.left < edge.left - 0.5 || at.right > edge.right + 0.5;
          const onNext = next !== undefined && at.right > next.at.left + 0.5;
          return outside || onNext ? [name] : [];
        });
      };
      await expect.poll(over, { message: `${place}'s buttons stand clear` }).toEqual([]);

      const name = headerRow().querySelector<HTMLElement>('[aria-current="location"]');
      if (!name) continue;
      const rem = (size * 16) / 100;
      const sort = [...headerRow().querySelectorAll<HTMLElement>("button")].find(
        (button) => button.textContent?.startsWith("Sort") && seen(button),
      );
      await expect
        .poll(() => box(name).width, { message: `${place}'s name is not cut to nothing` })
        .toBeGreaterThanOrEqual(Math.min(name.scrollWidth - 1, 4.5 * rem - 0.5));
      if (sort) expect(box(name).right).toBeLessThanOrEqual(box(sort).left + 0.5);
    }
  });
}
