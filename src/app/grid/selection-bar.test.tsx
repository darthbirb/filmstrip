import { beforeEach, expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-react";
import { failCommand } from "../../dev/mock";
import { recording } from "../../dev/recording";
import { rowKeys, withoutGlyphs } from "../../dev/words";
import { folderItems, trashItems, undoLast } from "../../ipc/commands";
import { formatBytes } from "../../lib/format";
import { setFavourites } from "../favourites";
import { getNews, setNews } from "../navigation/foot-slot";
import { loadIndex, resetIndex } from "../navigation/index-store";
import { MovePickerHost } from "../pane/move-picker";
import { getPaneItem, showInPane } from "../pane/pane-store";
import { type Place, setPlace } from "../place";
import { showReport } from "../undo/report-store";
import { Grid } from "./Grid";
import { SelectionBar } from "./SelectionBar";
import { checkAll, clearChecked, getSelection, keepChecked } from "./selection";

// Against the dev mock: Cairo (6) holds felucca.mp4, pyramid.jpg and sphinx.jpg, 2.4 MB each.

const CAIRO: Place = {
  kind: "folder",
  sourceId: 1,
  path: [
    { id: 1, title: "Pictures" },
    { id: 4, title: "Trips" },
    { id: 6, title: "Cairo" },
  ],
};

beforeEach(async () => {
  while (await undoLast()) {}
  setNews(null);
  showReport(null);
  resetIndex();
  await loadIndex();
  setPlace(CAIRO);
  clearChecked();
  showInPane(null);
  // Through the app's own store, which remembers what was set before the index reads it again.
  setFavourites(await folderItems(6), false);
});

async function renderGrid(width = 900) {
  await page.viewport(1200, 800);
  render(
    <>
      <div style={{ display: "flex", flexDirection: "column", width, height: 600 }}>
        <div style={{ flex: 1, minHeight: 0 }}>
          <Grid mode="uniform" />
        </div>
        <SelectionBar />
      </div>
      <MovePickerHost />
    </>,
  );
  await expect.element(page.getByRole("button", { name: "sphinx.jpg" })).toBeVisible();
}

const box = (name: string) => page.getByRole("checkbox", { name: `Select ${name}` });
const bar = () => page.getByRole("toolbar", { name: "Selection" });
// The bar draws its line twice, once out of sight to measure it; the one on screen is the last.
const said = (text: string) => bar().getByText(text, { exact: true }).last();
// A glyph is a character of its own, from the font's private area; the words are the rest.
const words = (element: Element) =>
  element.getAttribute("aria-label") ?? withoutGlyphs(element.textContent);
const idOf = async (name: string) =>
  (await folderItems(6)).find((row) => row.diskName === name)?.id ?? -1;

test("checking files brings the bar, with their count and size, and × puts it away", async () => {
  await renderGrid(1000);
  await userEvent.click(box("pyramid.jpg"));
  await userEvent.click(box("sphinx.jpg"));

  await expect.element(said("2 selected")).toBeVisible();
  await expect.element(said(`, ${formatBytes(4_800_000)}`)).toBeVisible();
  await expect.element(bar().getByRole("button", { name: "Delete 2 Files" })).toBeVisible();

  await userEvent.click(bar().getByRole("button", { name: "Clear Selection" }));
  expect(getSelection().ids).toEqual([]);
  // It folds away, and the grid has its height back.
  const folds = () =>
    document
      .querySelector("[aria-label=Selection]")
      ?.closest("[data-open]")
      ?.getAttribute("data-open");
  await expect.poll(folds).toBe("false");
});

test("Select All on the bar takes every file in the place", async () => {
  await renderGrid(1000);
  await userEvent.click(box("pyramid.jpg"));
  await userEvent.click(bar().getByRole("button", { name: "Select All" }));
  await expect.element(said("3 selected")).toBeVisible();
});

test("Move to… moves the whole set, and the files that went leave it", async () => {
  await renderGrid();
  const ids = [await idOf("pyramid.jpg"), await idOf("sphinx.jpg")];
  await userEvent.click(box("pyramid.jpg"));
  await userEvent.click(box("sphinx.jpg"));
  await recording(async (calls) => {
    await userEvent.click(bar().getByRole("button", { name: "Move to…" }));
    await userEvent.click(page.getByRole("option", { name: /^Trips/ }));
    await expect
      .poll(() => calls.find(([cmd]) => cmd === "move_items")?.[1])
      .toEqual({
        itemIds: ids,
        folderId: 4,
      });
  });
  await expect.poll(() => getSelection().ids).toEqual([]);
});

test("Favourite on a mixed set makes every one a favourite, then offers to take it off all", async () => {
  await renderGrid();
  const [pyramid, sphinx] = [await idOf("pyramid.jpg"), await idOf("sphinx.jpg")];
  setFavourites([{ id: pyramid }], true);
  await expect
    .poll(async () => (await folderItems(6)).find((row) => row.id === pyramid)?.favorite)
    .toBe(true);
  await userEvent.click(box("pyramid.jpg"));
  await userEvent.click(box("sphinx.jpg"));
  await recording(async (calls) => {
    await userEvent.click(bar().getByRole("button", { name: "Favourite", exact: true }));
    expect(calls.find(([cmd]) => cmd === "set_item_favorite")?.[1]).toEqual({
      itemIds: [pyramid, sphinx],
      favorite: true,
    });
  });
  await expect.element(bar().getByRole("button", { name: "Remove Favourite" })).toBeVisible();
});

test("a Favourite that fails on one checked file names it at the foot, and the star goes back", async () => {
  await renderGrid();
  await userEvent.click(box("pyramid.jpg"));
  failCommand("set_item_favorite", { kind: "permissionDenied" });
  try {
    await userEvent.click(bar().getByRole("button", { name: "Favourite", exact: true }));
    await expect.poll(getNews).toEqual({
      kind: "failed",
      line: "Could not favourite pyramid.jpg. Windows refused access.",
    });
    await expect
      .element(bar().getByRole("button", { name: "Favourite", exact: true }))
      .toBeVisible();
  } finally {
    failCommand("set_item_favorite", null);
  }
});

test("Copy puts the whole set on the clipboard", async () => {
  await renderGrid();
  const ids = [await idOf("sphinx.jpg"), await idOf("felucca.mp4")];
  await userEvent.click(box("sphinx.jpg"));
  await userEvent.click(box("felucca.mp4"));
  await recording(async (calls) => {
    await userEvent.click(bar().getByRole("button", { name: "Copy" }));
    expect(calls.find(([cmd]) => cmd === "copy_items")?.[1]).toEqual({ itemIds: ids });
  });
});

test("deleting a set the pane was showing part of moves the pane past the last one gone", async () => {
  await renderGrid();
  showInPane(await idOf("felucca.mp4"), CAIRO);
  await userEvent.click(box("felucca.mp4"));
  await userEvent.click(box("pyramid.jpg"));
  await userEvent.click(bar().getByRole("button", { name: "Delete 2 Files" }));
  const sphinx = await idOf("sphinx.jpg");
  await expect.poll(getPaneItem).toBe(sphinx);
  await expect.poll(() => getSelection().ids).toEqual([]);
});

test("in the Trash the bar holds the way back and nothing else", async () => {
  const ids = [await idOf("pyramid.jpg"), await idOf("sphinx.jpg")];
  await trashItems(ids, 0);
  setPlace({ kind: "trash" });
  await renderGrid();
  await userEvent.click(box("pyramid.jpg"));
  await userEvent.click(box("sphinx.jpg"));

  await expect.element(bar().getByRole("button", { name: "Restore to…" })).toBeVisible();
  expect(
    bar()
      .getByRole("button", { name: /Favourite|Copy|Delete|Move to/ })
      .elements(),
  ).toEqual([]);
  await recording(async (calls) => {
    await userEvent.click(bar().getByRole("button", { name: "Restore", exact: true }));
    await expect
      .poll(() => calls.find(([cmd]) => cmd === "restore_items")?.[1])
      .toEqual({
        itemIds: ids,
        folderId: null,
      });
  });
});

test("at the grid's narrowest the count, Move to… and × stay, and the rest wait behind More", async () => {
  await renderGrid(320);
  await userEvent.click(box("felucca.mp4"));
  await userEvent.keyboard("{Control>}a{/Control}");

  await expect.element(said("3 selected")).toBeVisible();
  await expect.element(bar().getByRole("button", { name: "More" }).last()).toBeVisible();
  const shown = bar()
    .getByRole("button")
    .elements()
    .filter((button) => !button.closest("[inert]"))
    .map(words);
  expect(shown).toEqual(["Move to…", "More", "Clear Selection"]);

  await userEvent.click(bar().getByRole("button", { name: "More" }).last());
  expect(menuRows()).toEqual([
    "Select All",
    "Favourite",
    "Tag…",
    "Copy",
    "Export…",
    "Delete 3 Files",
  ]);
  expect(rowKeys(page.getByRole("menu").element())).toEqual({
    "Select All": "Ctrl+A",
    Copy: "Ctrl+C",
    "Delete 3 Files": "Delete",
  });
});

test("a narrow bar cannot be scrolled sideways, so its count is never carried out of sight", async () => {
  await renderGrid(320);
  await userEvent.click(box("felucca.mp4"));
  await userEvent.keyboard("{Control>}a{/Control}");
  await expect.element(said("3 selected")).toBeVisible();

  const row = bar().element();
  const left = () => said("3 selected").element().getBoundingClientRect().left;
  expect(left()).toBeGreaterThanOrEqual(row.getBoundingClientRect().left);
  const shown = left();
  for (const button of row.querySelectorAll("button")) {
    button.scrollIntoView({ inline: "end" });
    expect([row.scrollLeft, left()], words(button)).toEqual([0, shown]);
  }
});

const tile = (name: string) => page.getByRole("button", { name, exact: true });
const menuRows = () =>
  page
    .getByRole("menuitem")
    .elements()
    .map((row) => row.querySelector(".truncate")?.textContent);

test("right-clicking a checked tile opens the set's menu, counted, with the verbs a set has", async () => {
  await renderGrid();
  const ids = [await idOf("pyramid.jpg"), await idOf("sphinx.jpg")];
  await userEvent.click(box("pyramid.jpg"));
  await userEvent.click(box("sphinx.jpg"));
  await userEvent.click(tile("sphinx.jpg"), { button: "right" });

  await expect.element(page.getByRole("menu", { name: "2 Files" })).toBeVisible();
  expect(menuRows()).toEqual([
    "Favourite",
    "Tag…",
    "Move to…",
    "Copy",
    "Copy as Path",
    "Export…",
    "Delete 2 Files",
  ]);
  await recording(async (calls) => {
    await userEvent.click(page.getByRole("menuitem", { name: "Delete 2 Files" }));
    await expect
      .poll(() => calls.find(([cmd]) => cmd === "trash_items")?.[1])
      .toEqual({ itemIds: ids, asked: 0 });
  });
});

test("Copy as Path on the set's menu copies every checked file's path", async () => {
  await renderGrid();
  const ids = [await idOf("pyramid.jpg"), await idOf("felucca.mp4")];
  await userEvent.click(box("pyramid.jpg"));
  await userEvent.click(box("felucca.mp4"));
  await userEvent.click(tile("pyramid.jpg"), { button: "right" });

  await recording(async (calls) => {
    await userEvent.click(page.getByRole("menuitem", { name: "Copy as Path" }));
    await expect
      .poll(() => calls.find(([cmd]) => cmd === "copy_item_paths")?.[1])
      .toEqual({ itemIds: ids });
  });
});

test("right-clicking a tile with no check opens its own menu, and the set stays checked", async () => {
  await renderGrid();
  await userEvent.click(box("pyramid.jpg"));
  await userEvent.click(tile("felucca.mp4"), { button: "right" });

  await expect.element(page.getByRole("menu", { name: "felucca.mp4" })).toBeVisible();
  expect(menuRows()[0]).toBe("Full Screen");
  expect(getSelection().ids).toEqual([await idOf("pyramid.jpg")]);
});

test("in the Trash the set's menu holds the way back under its count", async () => {
  await trashItems([await idOf("pyramid.jpg"), await idOf("sphinx.jpg")], 0);
  setPlace({ kind: "trash" });
  await renderGrid();
  await userEvent.click(box("pyramid.jpg"));
  await userEvent.click(box("sphinx.jpg"));
  await userEvent.click(tile("pyramid.jpg"), { button: "right" });

  await expect.element(page.getByRole("menu", { name: "2 Files" })).toBeVisible();
  expect(menuRows()).toEqual(["Restore", "Restore to…"]);
});

/** As many ticked files as a library holds, which no grid here has to draw. */
function tickMany(count: number, trashed: boolean) {
  const listed = Array.from({ length: count }, (_, n) => ({
    id: 900_000 + n,
    folderId: 6,
    sizeBytes: 2_400_000,
    favorite: false,
    thumb: null,
    trashedAt: trashed ? 1 : null,
  })) as unknown as Parameters<typeof keepChecked>[0];
  keepChecked(listed);
  checkAll();
}

// One frame for the observer to measure, one for what it decided to be drawn.
const framed = () =>
  new Promise<void>((resolve) =>
    requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(resolve))),
  );
const drawn = (element: Element) =>
  !element.closest("[inert], [popover]") && element.checkVisibility({ visibilityProperty: true });

for (const [where, trashed, verb] of [
  ["the library", false, "Move to…"],
  ["the Trash", true, "Restore"],
] as const) {
  test(`with 128,000 files ticked in ${where} the bar holds its count, a verb and × at every width`, async () => {
    const root = document.documentElement;
    try {
      for (const size of [16, 32]) {
        root.style.fontSize = `${size}px`;
        await page.viewport(1400, 900);
        const screen = await render(
          <div data-testid="column" style={{ width: 1400 }}>
            <SelectionBar />
          </div>,
        );
        tickMany(128_000, trashed);
        await expect.poll(() => bar().elements().length).toBe(1);
        const column = screen.getByTestId("column").element() as HTMLElement;
        // From the widest a window here can be to the grid's least at 200%, a scrollbar's room less.
        for (let rem = 1400 / size; rem >= 12; rem -= rem > 30 ? 2.5 : 0.25) {
          column.style.width = `${rem * size}px`;
          await framed();
          const row = bar().element().getBoundingClientRect();
          const buttons = [...bar().element().querySelectorAll("button")].filter(drawn);
          const count = [...bar().element().querySelectorAll('[data-piece="count"]')].find(drawn);
          const pieces = [count as Element, ...buttons].map((one) => one.getBoundingClientRect());
          const at = `${rem}rem at ${size}px`;
          expect(pieces[0]?.left, at).toBeGreaterThanOrEqual(row.left);
          for (const [index, piece] of pieces.entries()) {
            const edge = pieces[index + 1]?.left ?? row.right - 3;
            expect(piece.right, at).toBeLessThanOrEqual(edge + 0.1);
          }
          expect(count?.textContent, at).toMatch(/^128,000 selected/);
          const names = buttons.map(words);
          expect(names, at).toContain(verb);
          expect(names.at(-1), at).toBe("Clear Selection");
        }
        clearChecked();
        await screen.unmount();
      }
    } finally {
      root.style.fontSize = "";
    }
  });
}

test("the count is flat words with a line after it, and nothing on the bar but its buttons is raised", async () => {
  await renderGrid(1000);
  await userEvent.click(box("pyramid.jpg"));
  await expect.element(said("1 selected")).toBeVisible();
  const count = [...bar().element().querySelectorAll('[data-piece="count"]')].find(drawn);
  expect(count?.textContent).toMatch(/^1 selected/);
  for (const one of [count, ...(count?.querySelectorAll("*") ?? [])] as Element[]) {
    const { boxShadow, borderTopWidth, cursor } = getComputedStyle(one);
    expect([boxShadow, borderTopWidth, cursor]).toEqual(["none", "0px", "auto"]);
  }
  expect(count?.closest("button")).toBeNull();
  const line = count?.querySelector('[data-piece="rule"] > span') as Element;
  expect(line.getBoundingClientRect().width).toBe(2);
  const { height } = bar().element().getBoundingClientRect();
  expect(height).toBe(62);
});

test("in the Trash's narrowest bar Restore to… waits behind More, and opens from there", async () => {
  await trashItems([await idOf("pyramid.jpg"), await idOf("sphinx.jpg")], 0);
  setPlace({ kind: "trash" });
  await renderGrid(328);
  await userEvent.click(box("pyramid.jpg"));
  await userEvent.click(bar().getByRole("button", { name: "More" }).last());
  expect(menuRows()).toEqual(["Select All", "Restore to…"]);
  await userEvent.click(page.getByRole("menuitem", { name: "Restore to…" }));
  await expect.element(page.getByRole("option", { name: /^Trips/ }).first()).toBeVisible();
});
