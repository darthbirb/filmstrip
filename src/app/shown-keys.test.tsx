import { beforeEach, expect, test } from "vitest";
import { type Locator, page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-react";

import { recording } from "../dev/recording";
import { rowKeys } from "../dev/words";
import { addItemTag, folderItems, itemTags, removeItemTag, undoLast } from "../ipc/commands";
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
/** The way into full screen, for the one file the pane shows. */
const ENTER = { "Full Screen": "F11" };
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
  await page.viewport(1700, 900);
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

const clearFocus = () => (document.activeElement as HTMLElement | null)?.blur();

/** What a button's tooltip says with the pointer on it. */
async function tip(button: Locator) {
  await userEvent.unhover(button);
  await userEvent.hover(button);
  return button.element().getAttribute("title");
}

test("the menu of the tile the pane shows ends its rows in their keys, each named by its label alone", async () => {
  await opened("sphinx.jpg");
  expect(await keysOn(tile("sphinx.jpg"))).toEqual({ ...ENTER, ...FILE_KEYS, Rename: "F2" });
  const row = page.getByRole("menuitem", { name: "Copy as Path", exact: true });
  await expect.element(row).toHaveAttribute("aria-keyshortcuts", "Control+Shift+C");
});

test("a tile right-clicked while others are checked has no file keys, since those act on them", async () => {
  await opened("sphinx.jpg");
  await check("felucca.mp4");
  await check("pyramid.jpg");
  expect(await keysOn(tile("sphinx.jpg"))).toEqual({ ...ENTER, Rename: "F2" });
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
  expect(await keysOn(strip.getByRole("option", { name: "sphinx.jpg" }))).toEqual({
    ...ENTER,
    ...FILE_KEYS,
  });
  await userEvent.keyboard("{Escape}");
  await expect.element(page.getByRole("menu")).not.toBeInTheDocument();
  expect(await keysOn(pane().getByRole("img", { name: "sphinx.jpg" }))).toEqual({
    ...ENTER,
    ...FILE_KEYS,
  });
});

test("the way into full screen names F11 and the way out Esc, in the picture's menu and on its button", async () => {
  await opened("sphinx.jpg");
  const full = pane().getByRole("button", { name: "Full Screen", exact: true });
  expect(await tip(full)).toBe("Full Screen · F11");
  await full.click();
  // The way out is in a bar, which comes in as the pointer nears an edge.
  await userEvent.hover(document.body, { position: { x: 850, y: 4 } });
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

test("a question with the focus or an open popover takes the keys off the tooltips", async () => {
  await opened("sphinx.jpg");
  const remove = paneBar().getByRole("button", { name: "Delete", exact: true });
  const auto = document.createElement("div");
  auto.popover = "auto";
  const question = document.createElement("section");
  question.dataset.question = "";
  const answer = document.createElement("button");
  question.append(answer);
  document.body.append(auto, question);
  try {
    auto.showPopover();
    expect(await tip(remove)).toBe("Delete");
    auto.hidePopover();
    expect(await tip(remove)).toBe("Delete · Delete");
    answer.focus();
    expect(await tip(remove)).toBe("Delete");
    answer.blur();
    expect(await tip(remove)).toBe("Delete · Delete");
  } finally {
    auto.remove();
    question.remove();
  }
});

test("Delete is on no tooltip while a tag that takes it has the focus, and there it takes the tag off", async () => {
  const sphinx = await idOf("sphinx.jpg");
  await addItemTag(sphinx, "dusk");
  const own = async () => (await itemTags(sphinx)).filter((tag) => tag.from === null);
  try {
    updatePreferences({ details: true });
    await opened("sphinx.jpg");
    const chip = pane().getByRole("button", { name: "dusk", exact: true });
    await expect.element(chip).toBeVisible();
    const button = (name: string) => paneBar().getByRole("button", { name, exact: true });
    expect(await tip(button("Delete"))).toBe("Delete · Delete");

    (chip.element() as HTMLElement).focus();
    expect(await tip(button("Delete"))).toBe("Delete");
    expect(await tip(button("Copy"))).toBe("Copy · Ctrl+C");
    await recording(async (calls) => {
      await userEvent.keyboard("{Delete}");
      await expect.poll(own).toEqual([]);
      expect(calls.map(([cmd]) => cmd)).not.toContain("trash_items");
    });
  } finally {
    for (const tag of await own()) await removeItemTag(sphinx, tag.tagId);
  }
});

test("Delete is off the checked set's bar while either half of a folder's own label has the focus", async () => {
  await opened();
  await page.getByRole("button", { name: "Details", exact: true }).click();
  await check("felucca.mp4");
  await check("pyramid.jpg");
  const remove = setBar().getByRole("button", { name: "Delete 2 Files", exact: true });
  const value = page.getByRole("button", { name: "Change location: cairo", exact: true });
  const key = page.getByRole("button", { name: "location", exact: true });
  for (const half of [key, value]) {
    clearFocus();
    expect(await tip(remove)).toBe("Delete 2 Files · Delete");
    (half.element() as HTMLElement).focus();
    await expect.element(half).toHaveFocus();
    expect(await tip(remove)).toBe("Delete 2 Files");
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
  expect(await keysOn(page.getByRole("treeitem", { name: /^Cairo$/ }))).toEqual({ Rename: "F2" });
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
