import { beforeEach, expect, test } from "vitest";
import { type Locator, page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-react";

import { settled } from "../dev/places";
import { cutOff } from "../dev/room";
import { folderItems, listSources, undoLast } from "../ipc/commands";
import { App } from "./App";
import { setBandOpen } from "./grid/folder-detail";
import { clearChecked } from "./grid/selection";
import { deleteFolderAsking } from "./navigation/delete-folder";
import { setNews } from "./navigation/foot-slot";
import { loadIndex, resetIndex } from "./navigation/index-store";
import { setOpenFolders } from "./navigation/open-folders";
import { setFullScreen } from "./pane/full-screen";
import { showInPane } from "./pane/pane-store";
import { type Place, setPlace } from "./place";
import { updatePreferences } from "./preferences";
import { showReport } from "./undo/report-store";

// A shadow and a ring stand outside what they belong to, so a parent that clips has to leave them
// room. DECISIONS.md "The look". Against the dev mock: Cairo (6) holds sphinx.jpg.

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
  updatePreferences({ details: false, hidden: { nav: false, pane: false } });
  resetIndex();
  await loadIndex();
  setOpenFolders(new Set([1, 4]));
  setPlace(CAIRO);
  setBandOpen(false);
  clearChecked();
  setFullScreen(false);
  showInPane(null);
});

const button = (name: string | RegExp) => page.getByRole("button", { name });
const check = (name: string) =>
  userEvent.click(page.getByRole("checkbox", { name: `Select ${name}` }));

async function opened(width = 1500) {
  await page.viewport(width, 900);
  await render(<App />);
  await expect.element(button("sphinx.jpg")).toBeVisible();
}

async function expectRoom(shown: Locator) {
  await expect.element(shown.first()).toBeVisible();
  await settled();
  expect(document.querySelectorAll(".raise").length).toBeGreaterThan(4);
  expect(cutOff()).toEqual([]);
}

test("nothing in the window cuts off a raised control's shadow or ring", async () => {
  await opened();
  await expectRoom(button("Reverse · Oldest First"));
  setBandOpen(true);
  await expectRoom(button("Add Label…"));
  setBandOpen(false);
  showInPane((await folderItems(6))[0]?.id ?? null, CAIRO);
  updatePreferences({ details: true });
  await expectRoom(button("Add Tag…"));
});

test("nor the ring of a step in the folder band's Path", async () => {
  await opened();
  setBandOpen(true);
  await expectRoom(button("Add Label…"));
  const step = page
    .getByRole("definition")
    .getByRole("button", { name: "Trips", exact: true })
    .first()
    .element() as HTMLElement;
  await userEvent.keyboard("{Shift}");
  step.focus();
  expect(step.matches(":focus-visible")).toBe(true);
  const { outlineOffset, outlineWidth } = getComputedStyle(step);
  const reach = Number.parseFloat(outlineOffset) + Number.parseFloat(outlineWidth);
  const band = step.closest(".overflow-y-auto") as HTMLElement;
  expect(step.getBoundingClientRect().top - reach).toBeGreaterThanOrEqual(
    band.getBoundingClientRect().top,
  );
});

test("nor in a message over the grid, a question, or a line at the foot", async () => {
  await opened(1000);
  try {
    setNews({ kind: "done", line: "Moved 3 files to Lisbon.", batchId: "a" });
    void deleteFolderAsking({ id: 4, name: "Trips" }, await listSources());
    await expectRoom(button("Delete Files Too"));
    showReport({ sentence: "3 of 5 files moved to Lisbon", retry: async () => false, rows: [] });
    await expectRoom(button("Hide Files"));
    await expectRoom(button("Undo"));
  } finally {
    await userEvent.keyboard("{Escape}");
    showReport(null);
    setNews(null);
  }
});

test("nor in the ticked bar, its tag sheet or its More", async () => {
  await opened();
  await check("sphinx.jpg");
  await expectRoom(button("Clear Selection"));
  await button("Tag…").click();
  await expectRoom(page.getByRole("combobox", { name: /^Add Tag to/ }));
  await userEvent.keyboard("{Escape}");
  await page.viewport(800, 700);
  await expectRoom(button("Clear Selection"));
});

test("nor in any section of Settings", async () => {
  await opened();
  await button("Settings").click();
  const dialog = page.getByRole("dialog", { name: "Settings" });
  await expect.element(dialog).toBeVisible();
  // What each section draws once what it lists has been read.
  const read: Record<string, Locator> = {
    Appearance: button(/^Interface Size/),
    Sources: button(/^Move Its Files To/),
    "Destination Keys": button("Choose Folder…").first(),
    Tags: button("More for egypt"),
    Backups: button(/^Backups to Keep/),
    Trash: dialog.getByText(/^Deleted files go to the Windows Recycle Bin/),
  };
  const sections = [...dialog.element().querySelectorAll<HTMLElement>("nav button")];
  expect(sections.map((section) => section.querySelector(".truncate")?.textContent)).toEqual(
    Object.keys(read),
  );
  for (const [name, shown] of Object.entries(read)) {
    await dialog.getByRole("navigation").getByRole("button", { name }).click();
    await expect.element(shown).toBeVisible();
    await settled();
    expect(cutOff(dialog.element()), name).toEqual([]);
  }
});
