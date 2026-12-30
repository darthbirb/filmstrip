import { afterEach, beforeEach, expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-react";
import { faint } from "../dev/ink";
import { asReleased, LEAST } from "../dev/least";
import { SOURCES } from "../dev/mock/library";
import { settled } from "../dev/places";
import { recording } from "../dev/recording";
import { overlapping, past, slides } from "../dev/room";
import type { FolderNode } from "../ipc/bindings/FolderNode";
import type { SourceSummary } from "../ipc/bindings/SourceSummary";
import type { Stayed } from "../ipc/bindings/Stayed";
import { App } from "./App";
import { setBandOpen } from "./grid/folder-detail";
import { loadIndex, resetIndex } from "./navigation/index-store";
import { type Place, setPlace } from "./place";
import { updatePreferences } from "./preferences";
import { resetSearches } from "./search/results";
import { showReport } from "./undo/report-store";

// Every empty place in the real window at each size it is held to, with the longest names.
// DECISIONS.md "The window".

const LONG = "a-name-that-goes-on-and-on-and-on-and-on-and-on-and-on-and-on";
const EVERY = [...SOURCES];
const has = (...sources: SourceSummary[]) => SOURCES.splice(0, SOURCES.length, ...sources);
const PICTURES: Place = { kind: "folder", sourceId: 1, path: [{ id: 1, title: LONG }] };
const INSIDE = Array.from(
  { length: 14 },
  (_, at): FolderNode => ({
    id: 100 + at,
    title: at % 5 === 1 ? LONG : `Folder ${at}`,
    childCount: 0,
    itemCount: 0,
    allCount: 0,
    favorite: false,
  }),
);
const STAYED: Stayed = {
  kind: "file",
  id: 1,
  name: `${LONG}.jpg`,
  at: { kind: "folder", folderId: 4, path: [LONG] },
  reason: { kind: "nameTaken", place: LONG, name: LONG, folder: false },
};

const PLACES: [string, string, Place][] = [
  ["a folder of folders", "No Pictures Here", PICTURES],
  [
    "an empty folder",
    "This Folder Is Empty",
    { ...PICTURES, path: [...PICTURES.path, { id: 100, title: "Folder 0" }] },
  ],
  ["the Trash", "Trash Is Empty", { kind: "trash" }],
  ["the Sorting Box", "Nothing to Sort", { kind: "sorting" }],
  [
    "a search",
    "Nothing Matched",
    { kind: "search", query: `path:Pictures/Trips ${LONG} ${LONG}`, back: PICTURES },
  ],
  [
    "a source that is away",
    "Archive is offline",
    { kind: "folder", sourceId: 3, path: [{ id: 3, title: "Archive" }] },
  ],
];
const SIZES = [
  [1280, 800, 16],
  [960, 600, 16],
  [640, 480, 16],
  [1280, 800, 32],
  [960, 600, 32],
  [640, 480, 32],
  ...LEAST,
] as const;

const root = document.documentElement;
beforeEach(async () => {
  resetSearches();
  resetIndex();
  await loadIndex();
});
afterEach(() => {
  root.style.fontSize = "";
  delete root.dataset.theme;
  setBandOpen(false);
  showReport(null);
  updatePreferences({ hidden: undefined });
  has(...EVERY);
  setPlace(null);
});

const answer = (cmd: string, args: unknown) => {
  if (["folder_items", "sorting_items", "trash_listing"].includes(cmd)) return [];
  if (cmd !== "folder_children") return undefined;
  return (args as { folderId: number }).folderId === 1 ? INSIDE : undefined;
};
const box = (element: Element) => element.getBoundingClientRect();
const grid = () => document.querySelector("[data-drop=grid]") as HTMLElement;
const title = (words: string) => page.getByRole("main").getByText(words, { exact: true });

/** That the control with the keyboard and its ring are in sight in the grid. */
const held = () => {
  const [one, edge] = [box(document.activeElement as Element), box(grid())];
  return one.top - 6 >= edge.top - 0.5 && one.bottom + 6 <= edge.bottom + 0.5;
};

for (const [width, height, size] of SIZES) {
  for (const list of ["open", "folded"]) {
    test(`at ${width} by ${height}, ${size / 0.16}%, the folder list ${list}, every empty place is whole`, async () => {
      await page.viewport(width, height);
      await recording(async () => {
        updatePreferences({ hidden: { nav: list === "folded", pane: true } });
        setPlace(PICTURES);
        await render(<App />);
        // After the preferences, which set the root's size themselves.
        root.style.fontSize = `${size}px`;
        for (const [name, words, place] of PLACES) {
          setPlace(place);
          await expect.element(title(words)).toBeInTheDocument();
          await settled();
          expect(past(grid()), name).toEqual([]);
          expect(slides(grid()), name).toEqual([]);
          expect(overlapping(grid()), name).toEqual([]);
          grid().scrollTop = 0;
          const glyph = title(words).element().parentElement?.querySelector(".glyph") as Element;
          expect(box(glyph).top, name).toBeGreaterThanOrEqual(box(grid()).top);

          for (const button of grid().querySelectorAll("button")) {
            button.focus();
            await expect.poll(held, { message: `${name}: ${button.textContent}` }).toBe(true);
          }
        }
      }, answer);
    });
  }
}

test("with a folder's details open and a message over it, an empty place still scrolls from its top", async () => {
  await recording(async () => {
    updatePreferences({ hidden: { nav: true, pane: true } });
    setPlace(PICTURES);
    setBandOpen(true);
    await render(<App />);
    showReport({ sentence: "2 files stayed", rows: [STAYED, { ...STAYED, id: 2 }] });
    for (const [width, height, size] of [[640, 480, 16], [640, 480, 32], ...LEAST] as const) {
      await page.viewport(width, height);
      root.style.fontSize = `${size}px`;
      await expect.element(page.getByText("2 files stayed")).toBeInTheDocument();
      await expect.element(title("No Pictures Here")).toBeInTheDocument();
      await settled();
      expect(box(grid()).height).toBeGreaterThanOrEqual(32);
      expect(past(grid())).toEqual([]);
      grid().scrollTop = 0;
      const glyph = grid().querySelector(".glyph") as Element;
      expect(box(glyph).top).toBeGreaterThanOrEqual(box(grid()).top);
    }
  }, answer);
});

for (const [width, height, size] of SIZES) {
  test(`at ${width} by ${height}, ${size / 0.16}%, the first launch is whole, its ways ringed in sight`, async () => {
    asReleased();
    has();
    resetIndex();
    setPlace(null);
    await loadIndex();
    await page.viewport(width, height);
    updatePreferences({ hidden: undefined });
    await render(<App />);
    root.style.fontSize = `${size}px`;
    await expect.element(page.getByRole("main").getByRole("button").first()).toBeInTheDocument();
    await settled();
    const shown = grid().querySelector(".relative > .flex") as Element;
    expect(past(grid())).toEqual([]);
    expect(overlapping(shown)).toEqual([]);
    expect(grid().scrollHeight).toBe(grid().clientHeight);
    for (const way of shown.querySelectorAll("button")) {
      way.focus();
      expect(held(), way.textContent ?? "").toBe(true);
    }
  });
}

test("every empty place can be read in every theme, its button under the pointer too", async () => {
  await page.viewport(1280, 800);
  await recording(async () => {
    updatePreferences({ hidden: { nav: false, pane: false } });
    setPlace(PICTURES);
    await render(<App />);
    for (const theme of ["dark", "light", "black"]) {
      root.dataset.theme = theme;
      for (const [name, words, place] of PLACES) {
        setPlace(place);
        await expect.element(title(words)).toBeVisible();
        const button = grid().querySelector("button");
        if (button) await userEvent.hover(button);
        await settled();
        expect(faint(grid()), `${name} in ${theme}`).toEqual([]);
        expect(faint(page.getByRole("complementary", { name: "Pane" }).element())).toEqual([]);
      }
    }
  }, answer);
});
