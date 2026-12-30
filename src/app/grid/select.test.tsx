import { mockIPC } from "@tauri-apps/api/mocks";
import { beforeEach, expect, onTestFinished, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-react";

import type { ItemRow } from "../../ipc/bindings/ItemRow";
import { libraryChanged } from "../library";
import { getFullScreen, setFullScreen, useEscapeLeavesFullScreen } from "../pane/full-screen";
import { getPaneItem, showInPane } from "../pane/pane-store";
import { setPlace } from "../place";
import { Grid } from "./Grid";
import { clearChecked, getSelection } from "./selection";

function rows(count: number, folderId = 1): ItemRow[] {
  return Array.from({ length: count }, (_, n) => ({
    id: folderId * 100 + n + 1,
    uuid: `item-${folderId}-${n}`,
    folderId,
    diskName: `item-${n}.png`,
    ext: "png",
    kind: "image",
    sizeBytes: 1,
    mtime: 0,
    width: 800,
    height: 600,
    durationMs: null,
    favorite: false,
    thumb: null,
    scrub: null,
  }));
}

let held: Record<number, ItemRow[]> = {};

function serve() {
  held = { 1: rows(6, 1), 2: rows(3, 2), 3: rows(400, 3) };
  mockIPC(
    (cmd, args) =>
      cmd === "folder_items" ? held[(args as { folderId: number }).folderId] : undefined,
    { shouldMockEvents: true },
  );
}

const inFolder = (id: number) =>
  setPlace({ kind: "folder", sourceId: 1, path: [{ id, title: `Folder ${id}` }] });

async function renderGrid() {
  await page.viewport(1000, 700);
  render(
    <div style={{ width: 1000, height: 600 }}>
      <Grid mode="uniform" />
    </div>,
  );
  await expect.element(page.getByRole("button", { name: "item-5.png" })).toBeVisible();
}

const tile = (n: number) => page.getByRole("button", { name: `item-${n}.png` });
const box = (n: number) => page.getByRole("checkbox", { name: `Select item-${n}.png` });
const shownBoxes = () =>
  [...document.querySelectorAll<HTMLInputElement>("figure input[type=checkbox]")].filter(
    (input) => getComputedStyle(input.parentElement as HTMLElement).opacity === "1",
  ).length;

beforeEach(() => {
  serve();
  inFolder(1);
  clearChecked();
  showInPane(101, null);
  setFullScreen(false);
});

test("the box checks a file and the pane keeps what it shows; then every tile shows its box", async () => {
  await renderGrid();
  // Only the box under the pointer shows while nothing is checked.
  await userEvent.hover(tile(2));
  await expect.poll(shownBoxes).toBe(1);

  await userEvent.click(box(2));
  await expect.element(box(2)).toBeChecked();
  expect(getSelection().ids).toEqual([103]);
  expect(getPaneItem()).toBe(101);
  await expect.poll(shownBoxes).toBe(6);

  await userEvent.click(box(2));
  await expect.element(box(2)).not.toBeChecked();
  // Only the box under the pointer is left.
  await expect.poll(shownBoxes).toBe(1);
});

test("a checked box is one plate and one tick: the outlined check, smaller than the box", async () => {
  await renderGrid();
  await userEvent.click(box(2));
  const input = box(2).element();
  const tick = input.nextElementSibling?.querySelector<HTMLElement>("[data-icon=check]");
  // The filled check is a square of its own, which read as a box inside the box.
  expect(tick?.classList.contains("glyph-fill")).toBe(false);
  const root = Number.parseFloat(getComputedStyle(document.documentElement).fontSize);
  expect(Number.parseFloat(getComputedStyle(tick as HTMLElement).fontSize)).toBe(root * 0.8125);
  expect(box(2).element().getBoundingClientRect().width).toBe(root * 1.5);
});

test("a plain click still shows the picture and checks nothing", async () => {
  await renderGrid();
  await userEvent.click(tile(3));
  expect(getPaneItem()).toBe(104);
  expect(getSelection().ids).toEqual([]);
});

test("Ctrl+click toggles and Shift+click takes the range, and neither moves the pane", async () => {
  await renderGrid();
  await userEvent.click(tile(1), { modifiers: ["Control"] });
  await userEvent.click(tile(4), { modifiers: ["Shift"] });
  expect(getSelection().ids).toEqual([102, 103, 104, 105]);
  await userEvent.click(tile(3), { modifiers: ["Control"] });
  expect(getSelection().ids).toEqual([102, 103, 105]);
  expect(getPaneItem()).toBe(101);
  await expect.element(box(1)).toBeChecked();
  await expect.element(box(3)).not.toBeChecked();
});

test("with nothing checked, Shift+click runs from the file in the pane", async () => {
  await renderGrid();
  await userEvent.click(tile(2), { modifiers: ["Shift"] });
  expect(getSelection().ids).toEqual([101, 102, 103]);
});

test("going to another place clears the set, and coming back finds nothing checked", async () => {
  await renderGrid();
  await userEvent.click(box(0));
  inFolder(2);
  expect(getSelection().ids).toEqual([]);
  inFolder(1);
  await expect.element(box(0)).not.toBeChecked();
});

test("a folder renamed under you is the same place, and keeps its set", async () => {
  await renderGrid();
  await userEvent.click(box(0));
  setPlace({ kind: "folder", sourceId: 1, path: [{ id: 1, title: "Renamed" }] });
  expect(getSelection().ids).toEqual([101]);
});

test("a checked file that leaves the grid leaves the set", async () => {
  await renderGrid();
  await userEvent.click(box(0));
  await userEvent.click(box(1));
  held[1] = (held[1] ?? []).filter((row) => row.id !== 102);
  await libraryChanged();
  await expect.poll(() => getSelection().ids).toEqual([101]);
});

const focused = () => (document.activeElement as HTMLElement | null)?.getAttribute("aria-label");
const tabStops = () =>
  [...document.querySelectorAll<HTMLElement>("figure button")].filter((tile) => tile.tabIndex === 0)
    .length;

test("the grid tells each tile's place among the files and whether it is checked", async () => {
  await renderGrid();
  const grid = page.getByRole("grid", { name: "Files" });
  await expect.element(grid).toHaveAttribute("aria-multiselectable", "true");
  await expect.element(grid).toHaveAttribute("aria-rowcount", "6");
  const row = (n: number) => tile(n).element().closest("[role=row]");
  expect(row(2)?.parentElement?.closest("[role=grid]")).toBe(grid.element());
  expect(tile(2).element().closest("[role=gridcell]")?.parentElement).toBe(row(2));
  expect(row(2)?.getAttribute("aria-posinset")).toBe("3");
  expect(row(2)?.getAttribute("aria-setsize")).toBe("6");
  expect(row(2)?.getAttribute("aria-rowindex")).toBe("3");
  expect(row(2)?.getAttribute("aria-selected")).toBe("false");

  await userEvent.click(box(2));
  await expect.poll(() => row(2)?.getAttribute("aria-selected")).toBe("true");
  expect(row(3)?.getAttribute("aria-selected")).toBe("false");
  expect(box(2).element().closest("[role=gridcell]")).toBe(
    tile(2).element().closest("[role=gridcell]"),
  );
});

test("the grid is one tab stop, on the tile in the pane, and beside no open pane the arrows move only the ring", async () => {
  await renderGrid();
  expect(tabStops()).toBe(1);
  expect((tile(0).element() as HTMLElement).tabIndex).toBe(0);
  (tile(0).element() as HTMLElement).focus();

  await userEvent.keyboard("{ArrowRight}{ArrowRight}");
  expect(focused()).toBe("item-2.png");
  expect(tabStops()).toBe(1);
  expect(getPaneItem()).toBe(101);
  expect(getSelection().ids).toEqual([]);
  await userEvent.keyboard("{End}");
  expect(focused()).toBe("item-5.png");
  await userEvent.keyboard("{Home}");
  expect(focused()).toBe("item-0.png");
});

test("Space checks the ringed tile, and Shift with an arrow checks from the last one checked", async () => {
  await renderGrid();
  (tile(1).element() as HTMLElement).focus();
  await userEvent.keyboard(" ");
  expect(getSelection().ids).toEqual([102]);
  expect(getPaneItem()).toBe(101);
  await userEvent.keyboard("{Shift>}{ArrowRight}{ArrowRight}{/Shift}");
  expect(getSelection().ids).toEqual([102, 103, 104]);
  expect(focused()).toBe("item-3.png");
  await userEvent.keyboard(" ");
  expect(getSelection().ids).toEqual([102, 103]);
});

test("Ctrl+A checks the whole place and Escape clears it", async () => {
  await renderGrid();
  (tile(0).element() as HTMLElement).focus();
  await userEvent.keyboard("{Control>}a{/Control}");
  expect(getSelection().ids).toEqual([101, 102, 103, 104, 105, 106]);
  await userEvent.keyboard("{Escape}");
  expect(getSelection().ids).toEqual([]);
});

test("Ctrl+A checks the tiles not yet scrolled into view too", async () => {
  await renderGrid();
  inFolder(3);
  await expect.element(tile(0)).toBeVisible();
  expect(page.getByRole("button", { name: "item-399.png" }).elements()).toHaveLength(0);
  (tile(0).element() as HTMLElement).focus();
  await userEvent.keyboard("{Control>}a{/Control}");
  expect(getSelection().ids).toEqual(rows(400, 3).map((row) => row.id));
});

function LeavesFullScreen() {
  useEscapeLeavesFullScreen();
  return null;
}

test("in full screen the first Escape leaves it, and only the next one clears", async () => {
  render(<LeavesFullScreen />);
  await renderGrid();
  await userEvent.click(box(0));
  setFullScreen(true);
  await userEvent.keyboard("{Escape}");
  expect(getFullScreen()).toBe(false);
  expect(getSelection().ids).toEqual([101]);
  await userEvent.keyboard("{Escape}");
  expect(getSelection().ids).toEqual([]);
});

test("an open auto popover closes at Escape first, with the focus outside it; a manual one never holds the selection", async () => {
  await renderGrid();
  const auto = document.createElement("div");
  auto.popover = "auto";
  const manual = document.createElement("div");
  manual.popover = "manual";
  document.body.append(auto, manual);
  onTestFinished(() => {
    auto.remove();
    manual.remove();
  });
  await userEvent.click(box(0));
  await userEvent.click(box(1));

  auto.showPopover();
  expect(auto.contains(document.activeElement)).toBe(false);
  await userEvent.keyboard("{Escape}");
  await expect.poll(() => auto.matches(":popover-open")).toBe(false);
  expect(getSelection().ids).toEqual([101, 102]);

  manual.showPopover();
  await userEvent.keyboard("{Escape}");
  expect(getSelection().ids).toEqual([]);
  expect(manual.matches(":popover-open")).toBe(true);
});

test("Ctrl+A checks nothing while an auto popover is open, with the focus outside it", async () => {
  await renderGrid();
  const auto = document.createElement("div");
  auto.popover = "auto";
  document.body.append(auto);
  onTestFinished(() => auto.remove());
  (tile(0).element() as HTMLElement).focus();

  auto.showPopover();
  expect(auto.contains(document.activeElement)).toBe(false);
  await userEvent.keyboard("{Control>}a{/Control}");
  expect(getSelection().ids).toEqual([]);
});

test("Ctrl+A in a field selects its text and checks nothing", async () => {
  await renderGrid();
  const field = document.createElement("input");
  field.value = "Cairo";
  document.body.append(field);
  field.focus();
  await userEvent.keyboard("{Control>}a{/Control}");
  expect(getSelection().ids).toEqual([]);
  field.remove();
});
