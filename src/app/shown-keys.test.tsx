import { beforeEach, expect, test } from "vitest";
import { type Locator, page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-react";

import { recording } from "../dev/recording";
import { rowKeys } from "../dev/words";
import { folderItems, undoLast } from "../ipc/commands";
import { App } from "./App";
import { clearChecked } from "./grid/selection";
import { setNews } from "./navigation/foot-slot";
import { loadIndex, resetIndex } from "./navigation/index-store";
import { setOpenFolders } from "./navigation/open-folders";
import { getFullScreen, setFullScreen } from "./pane/full-screen";
import { addToPane, showInPane } from "./pane/pane-store";
import { getPlace, type Place, setPlace } from "./place";
import { updatePreferences } from "./preferences";

// Against the dev mock: Cairo (6) holds felucca.mp4, pyramid.jpg and sphinx.jpg.

const CAIRO: Place = {
  kind: "folder",
  sourceId: 1,
  path: [
    { id: 1, title: "Pictures" },
    { id: 4, title: "Trips" },
    { id: 6, title: "Cairo" },
  ],
};
const FILE_KEYS = { Copy: "Ctrl+C", "Copy as Path": "Ctrl+Shift+C", Delete: "Delete" };

beforeEach(async () => {
  while (await undoLast()) {}
  setNews(null);
  updatePreferences({ details: false, hidden: { nav: false, pane: false } });
  resetIndex();
  await loadIndex();
  setOpenFolders(new Set([1, 4]));
  setPlace(CAIRO);
  clearChecked();
  setFullScreen(false);
  showInPane(null);
});

const idOf = async (name: string) =>
  (await folderItems(6)).find((row) => row.diskName === name)?.id ?? -1;

const grid = () => page.getByRole("grid", { name: "Files" });
const tile = (name: string) => grid().getByRole("button", { name, exact: true });
const check = (name: string) =>
  userEvent.click(grid().getByRole("checkbox", { name: `Select ${name}` }));
const pane = () => page.getByRole("complementary", { name: "Pane" });
const paneBar = () => page.getByRole("toolbar", { name: "Actions" });
const setBar = () => page.getByRole("toolbar", { name: "Selection" });

async function opened(shown?: string) {
  await page.viewport(1500, 900);
  if (shown) showInPane(await idOf(shown), CAIRO);
  await render(<App />);
  await expect.element(tile("sphinx.jpg")).toBeVisible();
}

/** The keys at the ends of the rows of the menu a right-click there opens. */
async function keysOn(target: Locator) {
  await target.click({ button: "right" });
  const menu = page.getByRole("menu");
  await expect.element(menu).toBeVisible();
  return rowKeys(menu.element());
}

/** What a button's tooltip says with the pointer on it. */
async function tip(button: Locator) {
  await userEvent.unhover(button);
  await userEvent.hover(button);
  return button.element().getAttribute("title");
}

test("the menu of the tile the pane shows ends its rows in their keys, each named by its label alone", async () => {
  await opened("sphinx.jpg");
  expect(await keysOn(tile("sphinx.jpg"))).toEqual({ ...FILE_KEYS, Rename: "F2" });
  const row = page.getByRole("menuitem", { name: "Copy as Path", exact: true });
  await expect.element(row).toHaveAttribute("aria-keyshortcuts", "Control+Shift+C");
});

test("a tile right-clicked while others are checked has only F2, since the keys act on those", async () => {
  await opened("sphinx.jpg");
  await check("felucca.mp4");
  await check("pyramid.jpg");
  expect(await keysOn(tile("sphinx.jpg"))).toEqual({ Rename: "F2" });
  await userEvent.keyboard("{Escape}");

  const itemIds = [await idOf("felucca.mp4"), await idOf("pyramid.jpg")];
  await recording(async (calls) => {
    await userEvent.keyboard("{Delete}");
    await expect.poll(() => calls).toContainEqual(["trash_items", { itemIds, asked: 0 }]);
  });
});

test("a tile the pane does not show has only F2, from the pointer and from the menu key", async () => {
  await opened("sphinx.jpg");
  expect(await keysOn(tile("pyramid.jpg"))).toEqual({ Rename: "F2" });
  await userEvent.keyboard("{Escape}");
  await expect.element(tile("pyramid.jpg")).toHaveFocus();
  await userEvent.keyboard("{Shift>}{F10}{/Shift}");
  await expect.element(page.getByRole("menu")).toBeVisible();
  expect(rowKeys(page.getByRole("menu").element())).toEqual({ Rename: "F2" });
});

test("the checked set's menu and bar have the keys that act on it", async () => {
  await opened();
  await check("felucca.mp4");
  await check("pyramid.jpg");
  expect(await keysOn(tile("pyramid.jpg"))).toEqual({
    Copy: "Ctrl+C",
    "Copy as Path": "Ctrl+Shift+C",
    "Delete 2 Files": "Delete",
  });
  await userEvent.keyboard("{Escape}");

  const button = (name: string) => setBar().getByRole("button", { name, exact: true });
  expect(await tip(button("Select All"))).toBe("Select All · Ctrl+A");
  expect(await tip(button("Copy"))).toBe("Copy · Ctrl+C");
  expect(await tip(button("Delete 2 Files"))).toBe("Delete 2 Files · Delete");
  expect(await tip(button("Clear Selection"))).toBe("Clear Selection · Esc");
});

test("the picture's menu and a filmstrip frame's have no F2, which neither answers to", async () => {
  await opened("sphinx.jpg");
  const strip = page.getByRole("listbox", { name: "Filmstrip" });
  expect(await keysOn(strip.getByRole("option", { name: "sphinx.jpg" }))).toEqual(FILE_KEYS);
  await userEvent.keyboard("{Escape}");
  await expect.element(page.getByRole("menu")).not.toBeInTheDocument();
  expect(await keysOn(pane().getByRole("img", { name: "sphinx.jpg" }))).toEqual(FILE_KEYS);
});

test("in full screen the way out names Esc, in the picture's menu and on its button", async () => {
  await opened("sphinx.jpg");
  const full = pane().getByRole("button", { name: "Full Screen", exact: true });
  expect(await tip(full)).toBe("Full Screen");
  await full.click();
  const leave = pane().getByRole("button", { name: "Exit Full Screen", exact: true });
  expect(await tip(leave)).toBe("Exit Full Screen · Esc");
  expect(await keysOn(pane().getByRole("img", { name: "sphinx.jpg" }))).toEqual({
    "Exit Full Screen": "Esc",
    ...FILE_KEYS,
  });
  await userEvent.keyboard("{Escape}");
  await expect.element(page.getByRole("menu")).not.toBeInTheDocument();
  await userEvent.keyboard("{Escape}");
  expect(getFullScreen()).toBe(false);
});

test("the pane's bar and its ⋯ drop their keys while other files are checked, asked each time", async () => {
  await opened("sphinx.jpg");
  const copy = paneBar().getByRole("button", { name: "Copy", exact: true });
  const remove = paneBar().getByRole("button", { name: "Delete", exact: true });
  const more = paneBar().getByRole("button", { name: "More" });
  const menuKeys = async () => {
    await more.click();
    await expect.element(page.getByRole("menu", { name: "More" })).toBeVisible();
    const keys = rowKeys(page.getByRole("menu", { name: "More" }).element());
    await userEvent.keyboard("{Escape}");
    return keys;
  };
  expect(await tip(copy)).toBe("Copy · Ctrl+C");
  expect(await tip(remove)).toBe("Delete · Delete");
  expect(await menuKeys()).toEqual({ "Copy as Path": "Ctrl+Shift+C" });

  await check("pyramid.jpg");
  expect(await tip(copy)).toBe("Copy");
  expect(await tip(remove)).toBe("Delete");
  expect(await menuKeys()).toEqual({});

  clearChecked();
  expect(await tip(remove)).toBe("Delete · Delete");
  expect(await menuKeys()).toEqual({ "Copy as Path": "Ctrl+Shift+C" });
});

test("a file among several in the pane has no key for any act on it", async () => {
  await opened("sphinx.jpg");
  addToPane([await idOf("pyramid.jpg")], CAIRO);
  expect(await keysOn(pane().getByRole("button", { name: "sphinx.jpg", exact: true }))).toEqual({});
});

test("a question or an open popover that has the keyboard takes the keys off the tooltips", async () => {
  await opened("sphinx.jpg");
  const remove = paneBar().getByRole("button", { name: "Delete", exact: true });
  const auto = document.createElement("div");
  auto.popover = "auto";
  document.body.append(auto);
  try {
    auto.showPopover();
    expect(await tip(remove)).toBe("Delete");
    auto.hidePopover();
    expect(await tip(remove)).toBe("Delete · Delete");
  } finally {
    auto.remove();
  }
});

test("the way back from a search names Esc until something is checked, which Esc clears first", async () => {
  await opened();
  setPlace({ kind: "search", query: "sphinx", back: CAIRO });
  const back = page.getByRole("button", { name: "Back to Cairo", exact: true });
  await expect.element(tile("sphinx.jpg")).toBeVisible();
  expect(await tip(back)).toBe("Back to Cairo · Esc");
  await check("sphinx.jpg");
  expect(await tip(back)).toBe("Back to Cairo");
  await userEvent.keyboard("{Escape}");
  expect(getPlace()?.kind).toBe("search");
  expect(await tip(back)).toBe("Back to Cairo · Esc");
  await userEvent.keyboard("{Escape}");
  expect(getPlace()).toEqual(CAIRO);
});

test("a folder's row has F2 and no key for its Delete or its Paste", async () => {
  await opened();
  expect(await keysOn(page.getByRole("treeitem", { name: /^Cairo / }))).toEqual({ Rename: "F2" });
});

/** Every tooltip on the page as the pointer would find it. */
function tooltips() {
  for (const element of document.querySelectorAll<HTMLElement>("[title]")) {
    element.dispatchEvent(new PointerEvent("pointermove", { bubbles: true }));
  }
  return [...document.querySelectorAll<HTMLElement>("[title]")].map((element) => element.title);
}

test("no tooltip says Escape: the key is written Esc", async () => {
  await opened("sphinx.jpg");
  await check("sphinx.jpg");
  const whileChecked = tooltips();
  expect(whileChecked).toContain("Clear Selection · Esc");
  clearChecked();
  setFullScreen(true);
  await expect.poll(tooltips).toContain("Exit Full Screen · Esc");
  const inFullScreen = tooltips();
  setFullScreen(false);
  setPlace({ kind: "search", query: "sphinx", back: CAIRO });
  await expect.poll(tooltips).toContain("Back to Cairo · Esc");
  for (const said of [...whileChecked, ...inFullScreen, ...tooltips()]) {
    expect(said).not.toContain("Escape");
  }
});
