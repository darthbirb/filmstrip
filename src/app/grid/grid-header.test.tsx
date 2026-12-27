import { flushSync } from "react-dom";
import { beforeAll, beforeEach, expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-react";

import { withoutGlyphs } from "../../dev/words";
import { createFolder } from "../../ipc/commands";
import { loadIndex, resetIndex } from "../navigation/index-store";
import { getPlace, type Place, setPlace } from "../place";
import { getPreferences, updatePreferences } from "../preferences";
import { resetSearches, runSearch } from "../search/results";
import { resetFolderDetail } from "./folder-detail";
import { GridHeader } from "./GridHeader";

// Against the dev mock: Trips (4) in Pictures (1) holds Cairo (6), whose three files
// gain a folder beside them here. The index asks by id, so a path may call them what a test needs.

const at = (...titles: string[]): Place => ({
  kind: "folder",
  sourceId: 1,
  path: titles.map((title, index) => {
    const fromEnd = titles.length - index;
    return { id: fromEnd === 1 ? 6 : fromEnd === 2 ? 4 : index === 0 ? 1 : 100 + index, title };
  }),
});
const CAIRO = at("Pictures", "Trips", "Cairo");
const DEEP = at("Pictures", "Trips", "Egypt", "Cairo", "Khan el-Khalili", "Rooftops");
const NAME = "Weekend in the old town, day two";
const LONG = at("Pictures", "Trips", NAME);

// The four sizes the header is read at, in rem, each between two of the steps it takes.
const WIDE = 46;
const SPLIT = 29.5;
const NARROW = 24;
const LEAST = 14.5;

beforeAll(async () => {
  await createFolder(6, "Day 1");
});

beforeEach(async () => {
  await page.viewport(1200, 800);
  updatePreferences({ sort: undefined, tile: undefined });
  resetFolderDetail();
  resetSearches();
  resetIndex();
  await loadIndex();
});

async function renderHeader(place: Place, rem = WIDE) {
  setPlace(place);
  const screen = await render(
    <div className="flex h-toolbar" style={{ width: `${rem}rem` }}>
      <GridHeader />
    </div>,
  );
  if (place.kind === "folder") await expect.poll(() => read().name).toBe(place.path.at(-1)?.title);
  return screen;
}

const frame = () => document.querySelector(".h-toolbar") as HTMLElement;
const resize = async (rem: number) => {
  frame().style.width = `${rem}rem`;
  await settled();
};
// One frame for the observer to measure, one for what it decided to be drawn.
const settled = () =>
  new Promise<void>((resolve) =>
    requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(resolve))),
  );
const box = (element: Element) => element.getBoundingClientRect();

/** The row on screen, never the copy it is measured by. */
function part(selector: string) {
  return [...frame().querySelectorAll<HTMLElement>(selector)].find(
    (element) => !element.closest("[inert]"),
  );
}
const button = (name: string) =>
  [...frame().querySelectorAll<HTMLElement>("button")].find(
    (one) =>
      !one.closest("[inert], [popover]") &&
      (one.getAttribute("aria-label") ?? withoutGlyphs(one.textContent)).startsWith(name),
  );
const nameOf = () => part('[aria-current="location"]') as HTMLElement;

/** What the header shows, in the words a person would say it in. */
function read() {
  const word = (name: string) => {
    const label = button(name)?.querySelector("[data-piece$=Word]");
    return label ? box(label).width > 2 : false;
  };
  const count = part("[data-piece=count]")?.textContent ?? "";
  const name = nameOf();
  return {
    name: name?.textContent,
    steps: [...frame().querySelectorAll("nav li > button")]
      .filter((step) => !step.closest("[inert]"))
      .map((step) => step.textContent),
    folded: button("Folders Above") !== undefined,
    separator: part("[data-piece=separator]") !== undefined,
    tileWord: word("Tile Size"),
    sortWord: word("Sort"),
    count,
    whole: name ? name.scrollWidth <= name.clientWidth : false,
    carets: (button("Tile Size")?.querySelectorAll("[data-icon=caret-down]").length ?? 0) > 0,
    reverse: button("Reverse") !== undefined,
  };
}
type Shown = ReturnType<typeof read>;

let swept: { rem: number; shown: Shown }[] | undefined;

/** The long name's header at every width from wide to its least, read once for every step's test. */
async function sweep() {
  if (swept) return swept;
  await renderHeader(LONG, 60);
  const seen: { rem: number; shown: Shown }[] = [];
  for (let rem = 60; rem >= LEAST; rem -= 0.25) {
    await resize(rem);
    seen.push({ rem, shown: read() });
  }
  swept = seen;
  return seen;
}

// Each step in the order the sheet gives, as what is no longer there once it is taken.
const ORDER: [string, (shown: Shown) => boolean][] = [
  ["the tile size's word", (shown) => !shown.tileWord],
  ["the source, into the … step", (shown) => !shown.steps.includes("Pictures")],
  ["the folder just above, after it", (shown) => !shown.steps.includes("Trips")],
  ["the count of all below", (shown) => !shown.count.includes("in all")],
  ["the sort's word", (shown) => !shown.sortWord],
  ["the folder's own count", (shown) => shown.count === ""],
  ["the end of its name", (shown) => !shown.whole],
  ["the separator after … and the carets", (shown) => !shown.separator && !shown.carets],
  ["Reverse, into the sort's menu", (shown) => !shown.reverse],
];

test("the header gives way in one order, the folder's name after every word beside it", async () => {
  const seen = await sweep();
  // The widest header each thing is missing from.
  const went = ORDER.map(([step, gone]) => ({
    step,
    rem: seen.find(({ shown }) => gone(shown))?.rem ?? 0,
  }));
  expect(went.filter(({ rem }) => rem === 0)).toEqual([]);
  expect([...went].sort((a, b) => b.rem - a.rem).map(({ step }) => step)).toEqual(
    ORDER.map(([step]) => step),
  );
  // Gone, a thing stays gone as the header narrows on.
  for (const [step, gone] of ORDER) {
    const first = seen.findIndex(({ shown }) => gone(shown));
    expect(
      seen.slice(first).every(({ shown }) => gone(shown)),
      step,
    ).toBe(true);
  }
});

for (const [step, [what, gone]] of ORDER.entries()) {
  test(`step ${step + 1}: ${what} goes only once the ones before it have`, async () => {
    const seen = await sweep();
    const first = seen.find(({ shown }) => gone(shown));
    expect(first, "it goes").toBeDefined();
    for (const [, before] of ORDER.slice(0, step)) expect(before(first?.shown as Shown)).toBe(true);
    const last = seen[seen.findIndex(({ shown }) => gone(shown)) - 1];
    for (const [, after] of ORDER.slice(step)) expect(after(last?.shown as Shown)).toBe(false);
  });
}

const PLACES: [string, Place][] = [
  ["a short name", CAIRO],
  ["a deep path", DEEP],
  ["a long name", LONG],
  ["the Sorting Box", { kind: "sorting" }],
  ["the Trash", { kind: "trash" }],
];

for (const [what, place] of PLACES) {
  test(`${what}: nothing overlaps at any width, and a cut name keeps 4.5rem`, async () => {
    await renderHeader(place, 60);
    for (let rem = 60; rem >= LEAST; rem -= 0.5) {
      await resize(rem);
      const row = box(frame());
      const pieces = [
        ...[...frame().querySelectorAll<HTMLElement>("button")].filter(
          (one) => !one.closest("[inert], [popover]"),
        ),
        nameOf(),
        ...(part("[data-piece=count]") ? [part("[data-piece=count]") as HTMLElement] : []),
      ]
        .map(box)
        .sort((a, b) => a.left - b.left);
      for (const [index, piece] of pieces.entries()) {
        const edge = pieces[index + 1]?.left ?? row.right;
        expect(piece.right, `at ${rem}rem`).toBeLessThanOrEqual(edge + 0.1);
      }
      if (!read().whole) expect(box(nameOf()).width).toBeGreaterThanOrEqual(4.5 * 16 - 0.1);
    }
  });
}

test("wider again, what went comes back", async () => {
  await renderHeader(LONG, 60);
  const down: Shown[] = [];
  for (let rem = 60; rem >= LEAST; rem -= 2) {
    await resize(rem);
    down.push(read());
  }
  const up: Shown[] = [];
  for (let rem = 60 - 2 * (down.length - 1); rem <= 60; rem += 2) {
    await resize(rem);
    up.unshift(read());
  }
  expect(up).toEqual(down);
});

test("a short name keeps what a long one has to give up", async () => {
  await renderHeader(CAIRO, SPLIT);
  expect(read()).toMatchObject({ steps: [], count: "3 here", sortWord: true, whole: true });
  setPlace(LONG);
  await expect.poll(read).toMatchObject({ steps: [], count: "", sortWord: false });
  await resize(NARROW);
  setPlace(CAIRO);
  await expect
    .poll(read)
    .toMatchObject({ count: "3 here", sortWord: false, whole: true, carets: true, reverse: true });
  await resize(LEAST);
  expect(read()).toMatchObject({ whole: true, separator: false, carets: false, reverse: false });
});

test("a longer name's header is never drawn before what it pushes out has gone", async () => {
  await renderHeader(CAIRO, SPLIT);
  expect(read()).toMatchObject({ sortWord: true, whole: true });
  flushSync(() => setPlace(LONG));
  expect(read()).toMatchObject({ name: NAME, sortWord: false });
});

test("the … step's menu holds the folders that folded and no others, the source first", async () => {
  const screen = await renderHeader(DEEP, WIDE);
  await expect.poll(() => read().steps).toEqual(["Cairo", "Khan el-Khalili"]);
  const step = screen.getByRole("button", { name: "Folders Above" });
  await expect.element(step).toHaveAttribute("title", "Folders Above");
  expect(box(step.element()).width).toBe(26);

  await step.click();
  const rows = () => screen.getByRole("menuitem").elements();
  expect(rows().map((row) => row.querySelector(".truncate")?.textContent)).toEqual([
    "Pictures",
    "Trips",
    "Egypt",
  ]);
  expect(rows().map((row) => row.querySelector(".glyph")?.getAttribute("data-icon"))).toEqual([
    "hard-drives",
    "folder",
    "folder",
  ]);
  expect(rows().map((row) => row.getAttribute("aria-keyshortcuts"))).toEqual([null, null, null]);

  await expect.element(screen.getByRole("menuitem", { name: "Pictures" })).toHaveFocus();
  await userEvent.keyboard("{End}");
  await expect.element(screen.getByRole("menuitem", { name: "Egypt" })).toHaveFocus();
  await userEvent.keyboard("{Escape}");
  await expect.element(step).toHaveFocus();

  await userEvent.keyboard("{ArrowDown}");
  await expect.element(screen.getByRole("menuitem", { name: "Pictures" })).toHaveFocus();
  await userEvent.keyboard("{ArrowDown}{Enter}");
  expect(getPlace()).toEqual({
    kind: "folder",
    sourceId: 1,
    path: [
      { id: 1, title: "Pictures" },
      { id: 101, title: "Trips" },
    ],
  });
});

test("a step left beside the … one goes to its own folder", async () => {
  await renderHeader(DEEP, WIDE);
  await expect.poll(() => read().steps).toEqual(["Cairo", "Khan el-Khalili"]);
  await userEvent.click(button("Khan el-Khalili") as HTMLElement);
  const place = getPlace();
  expect(place?.kind === "folder" && place.path.at(-1)?.title).toBe("Khan el-Khalili");
});

test("a source has nothing above it, so no … step at any width", async () => {
  await renderHeader({ kind: "folder", sourceId: 1, path: [{ id: 1, title: "Pictures" }] }, WIDE);
  for (const rem of [WIDE, SPLIT, NARROW, LEAST]) {
    await resize(rem);
    expect(read().folded).toBe(false);
  }
});

test("Details follows the name, points at the band it opens and is its one tab stop", async () => {
  const screen = await renderHeader(CAIRO, WIDE);
  const details = screen.getByRole("button", { name: "Details" });
  const glyph = () => details.element().querySelector(".glyph")?.getAttribute("data-icon");
  expect(box(details.element()).left).toBeGreaterThanOrEqual(box(nameOf()).right);
  expect([box(details.element()).width, box(details.element()).height]).toEqual([26, 26]);
  expect(glyph()).toBe("caret-down");

  (button("Trips") as HTMLElement).focus();
  await userEvent.tab();
  await expect.element(details).toHaveFocus();
  await userEvent.keyboard("{Enter}");
  await expect.element(details).toHaveAttribute("aria-expanded", "true");
  expect(glyph()).toBe("caret-up");
  await userEvent.tab();
  expect(document.activeElement).toBe(button("Sort"));
});

test("a click anywhere on a folder's header opens the band, but not one on a step back", async () => {
  const screen = await renderHeader(CAIRO, SPLIT);
  const details = screen.getByRole("button", { name: "Details" });
  await userEvent.click(nameOf());
  await expect.element(details).toHaveAttribute("aria-expanded", "true");
  await userEvent.click(part("[data-piece=count]") as HTMLElement);
  await expect.element(details).toHaveAttribute("aria-expanded", "false");

  await screen.getByRole("button", { name: "Folders Above" }).click();
  await expect.element(details).toHaveAttribute("aria-expanded", "false");
  await screen.getByRole("menuitem", { name: "Trips" }).click();
  expect(read().name).toBe("Trips");
  await expect.element(details).toHaveAttribute("aria-expanded", "false");
});

test("only a cut name has the whole of it as its tooltip", async () => {
  await renderHeader(LONG, 60);
  await userEvent.hover(nameOf());
  expect(nameOf().title).toBe("");
  await userEvent.unhover(nameOf());
  await resize(NARROW);
  await userEvent.hover(nameOf());
  expect(nameOf().title).toBe(NAME);
});

test("in the narrowest header Reverse is a row of the sort's menu, and Random has Shuffle alone", async () => {
  const screen = await renderHeader(CAIRO, LEAST);
  await expect.poll(() => read().reverse).toBe(false);
  const sort = screen.getByRole("button", { name: /^Sort: / });
  expect([box(sort.element()).width, box(sort.element()).height]).toEqual([32, 32]);
  await sort.click();
  await screen.getByRole("button", { name: "Reverse Oldest First" }).click();
  expect(getPreferences().sort?.folder?.dir).toBe("asc");
  await expect.element(sort).toHaveAttribute("title", "Sort · Date Taken, Oldest First");

  await sort.click();
  await screen.getByRole("option", { name: "Random" }).click();
  await sort.click();
  await expect.element(screen.getByRole("button", { name: "Shuffle a new order" })).toBeVisible();
  expect(screen.getByRole("button", { name: /^Reverse/ }).elements()).toHaveLength(0);
});

test("a dropdown losing its caret or getting it back keeps its ink, and nothing in it fades", async () => {
  await renderHeader(LONG, WIDE);
  // Clear of the header, whose buttons would light up as they moved under the pointer.
  await userEvent.hover(document.documentElement, { position: { x: 600, y: 700 } });
  await new Promise((resolve) => setTimeout(resolve, 300));
  const ink = () =>
    getComputedStyle(button("Tile Size")?.querySelector(".glyph") as HTMLElement).color;
  const wide = ink();
  const moves: string[] = [];
  const record = (event: TransitionEvent) => moves.push(event.propertyName);
  document.addEventListener("transitionstart", record);
  try {
    await resize(LEAST);
    expect(read().carets).toBe(false);
    expect(ink()).toBe(wide);
    await resize(WIDE);
    expect(ink()).toBe(wide);
    expect(moves).toEqual([]);
  } finally {
    document.removeEventListener("transitionstart", record);
  }
});

test("a source that is away says offline until its count would have gone", async () => {
  const scans: Place = {
    kind: "folder",
    sourceId: 3,
    path: [
      { id: 3, title: "Archive" },
      { id: 7, title: NAME },
    ],
  };
  await renderHeader(scans, 60);
  await expect.poll(() => read().count).toBe("offline");
  await resize(NARROW);
  expect(read()).toMatchObject({ count: "", sortWord: false, folded: true });
});

test("the app's own places give up their words, then their count, and have nothing to fold", async () => {
  await renderHeader({ kind: "sorting" }, WIDE);
  await expect.poll(() => read().count).toBe("3 waiting");
  expect(read()).toMatchObject({ tileWord: true, sortWord: true });
  await resize(NARROW);
  expect(read()).toMatchObject({ count: "3 waiting", tileWord: false, sortWord: false });
  await resize(LEAST);
  expect(read()).toMatchObject({ count: "", folded: false });
});

test("a search keeps its terms and Search Everywhere, whose words go last of all", async () => {
  const query = "path:Pictures/Trips/Cairo pyramid";
  await runSearch(query);
  const screen = await renderHeader({ kind: "search", query, back: CAIRO }, WIDE);
  await expect.poll(() => read().count).toBe("1 file");
  const everywhere = () => button("Search Everywhere") as HTMLElement;
  await resize(NARROW);
  expect(withoutGlyphs(everywhere().textContent)).toBe("Search Everywhere");
  expect(read()).toMatchObject({ count: "", sortWord: false });
  await expect.element(screen.getByRole("heading")).toHaveAttribute("title", `${query} · 1 file`);

  await resize(LEAST);
  expect(everywhere().title).toBe("Search Everywhere");
  expect(box(everywhere()).width).toBe(32);
  expect(box(button("Tile Size") as HTMLElement).right).toBeLessThanOrEqual(box(frame()).right);
  await userEvent.click(everywhere());
  expect(getPlace()).toMatchObject({ kind: "search", query: "pyramid" });
});
