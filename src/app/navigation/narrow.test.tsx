import { afterEach, beforeEach, expect, test } from "vitest";
import { cdp, page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-react";

import { asReleased } from "../../dev/least";
import { settled } from "../../dev/places";
import { recording } from "../../dev/recording";
import { createFolder, listSources, undoLast } from "../../ipc/commands";
import { App } from "../App";
import { type Place, setPlace } from "../place";
import { updatePreferences } from "../preferences";
import { loadIndex, resetIndex } from "./index-store";
import { openFolders, setOpenFolders } from "./open-folders";

// Against the dev mock: Pictures holds People and Trips, Trips holds Cairo, and Archive is away.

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
  // Narrower than the panel goes, so it opens at its least.
  updatePreferences({ widths: { nav: 10, pane: 20 }, hidden: undefined });
  setPlace(CAIRO);
  resetIndex();
  await loadIndex();
  setOpenFolders(new Set());
  openFolders([1, 4]);
});

afterEach(() => {
  updatePreferences({ widths: undefined, hidden: undefined });
  document.documentElement.style.fontSize = "";
});

const box = (element: Element) => element.getBoundingClientRect();
const nameIn = (row: Element) =>
  [...row.querySelectorAll<HTMLElement>("span")].find(
    (one) => one.textContent === row.getAttribute("aria-label")?.replace(/ offline| 3 waiting/, ""),
  ) as HTMLElement;

/** What scrolls a folded rail's squares. */
function scrollerOf(square: Element) {
  let at = square.parentElement;
  while (at && getComputedStyle(at).overflowY !== "auto") at = at.parentElement;
  if (!at) throw new Error("nothing scrolls the rail's squares");
  return at;
}

/** This browser's scrollbars take no room, so padding stands in for one: ten pixels and its line. */
const SCROLLBARS = [0, 12];
const innerRight = (scroller: HTMLElement) =>
  box(scroller).left +
  scroller.clientWidth -
  Number.parseFloat(getComputedStyle(scroller).paddingRight);

/** Every part of a row inside it, and every row inside a panel with nothing to scroll to sideways. */
function expectContained(scroller: HTMLElement) {
  expect(scroller.scrollWidth).toBe(scroller.clientWidth);
  const right = innerRight(scroller);
  for (const row of scroller.querySelectorAll('[role="treeitem"]')) {
    const name = row.getAttribute("aria-label") ?? "";
    expect(box(row).right, name).toBeLessThanOrEqual(right);
    for (const part of row.querySelectorAll("*")) {
      expect(box(part).left, name).toBeGreaterThanOrEqual(box(row).left - 0.1);
      expect(box(part).right, name).toBeLessThanOrEqual(box(row).right + 0.1);
    }
  }
}

test("in the narrowest panel a folder three deep still says its name, inside its row", async () => {
  await page.viewport(1280, 720);
  const screen = await render(<App />);
  const tree = screen.getByRole("tree", { name: "Places" });
  const cairo = tree.getByRole("treeitem", { name: "Cairo" });
  await expect.element(cairo).toBeVisible();
  await settled();
  const scroller = tree.element().parentElement as HTMLElement;
  expect(box(screen.getByRole("navigation", { name: "Navigation" }).element()).width).toBe(192);

  const name = nameIn(cairo.element());
  expect(name.scrollWidth).toBeLessThanOrEqual(name.clientWidth);
  expectContained(scroller);
});

for (const rem of [16, 32]) {
  test(`in the narrowest panel at ${rem / 0.16}% a folder four deep stands further in than each above it`, async () => {
    const khan = (await createFolder(6, "Khan el-Khalili")).folderId;
    await createFolder(khan, "Rooftops at dusk");
    await loadIndex();
    openFolders([1, 4, 6, khan]);
    document.documentElement.style.fontSize = `${rem}px`;
    await page.viewport(1800, 1000);
    const screen = await render(<App />);
    const row = (name: string) => screen.getByRole("treeitem", { name, exact: true });
    await expect.element(row("Rooftops at dusk")).toBeInTheDocument();
    await Promise.all([...document.fonts].map((face) => face.load()));
    const scroller = screen.getByRole("tree").element().parentElement as HTMLElement;
    const full = 1.125 * rem;
    for (const taken of SCROLLBARS) {
      scroller.style.paddingRight = `${taken}px`;
      await settled();
      const [first = 0, second = 0, third = 0, fourth = 0] = [
        "Trips",
        "Cairo",
        "Khan el-Khalili",
        "Rooftops at dusk",
      ].map((name) => box(nameIn(row(name).element())).left);
      expect(second - first).toBeCloseTo(full, 0);
      expect(third - second).toBeCloseTo(full, 0);
      expect(fourth - third).toBeGreaterThan(full / 2);
    }
  });
}

test("however deep it is, a folder keeps three rem of its name, and its indent gives way", async () => {
  let parent = 6;
  for (const name of ["Khan el-Khalili", "Rooftops at dusk", "The long way back", "Everything"])
    parent = (await createFolder(parent, name)).folderId;
  await loadIndex();
  openFolders([1, 4, 6, parent - 3, parent - 2, parent - 1]);
  await page.viewport(1280, 720);
  const screen = await render(<App />);
  const deepest = screen.getByRole("treeitem", { name: "Everything" });
  await expect.element(deepest).toBeVisible();
  await settled();
  expect(box(nameIn(deepest.element())).width).toBeGreaterThanOrEqual(48);
  expectContained(
    screen.getByRole("tree", { name: "Places" }).element().parentElement as HTMLElement,
  );
});

for (const [zoom, rem] of [
  ["100%", 16],
  ["200%", 32],
] as const) {
  test(`in the narrowest panel at ${zoom} the Sorting Box's count is whole however many files wait`, async () => {
    const sources = await listSources();
    document.documentElement.style.fontSize = `${rem}px`;
    await page.viewport(1800, 1000);
    for (const waiting of [128, 1_280, 36_410, 128_000]) {
      await recording(
        async () => {
          resetIndex();
          await loadIndex();
          const screen = await render(<App />);
          const said = waiting.toLocaleString("en-US");
          const row = screen.getByRole("treeitem", { name: `Sorting Box ${said} waiting` });
          await expect.element(row).toBeVisible();
          const scroller = screen.getByRole("tree").element().parentElement as HTMLElement;
          expect(box(scroller).width).toBe(12 * rem - 2);
          const count = row.getByText(said, { exact: true }).element();
          const name = row.getByText("Sorting Box", { exact: true }).element();
          for (const taken of SCROLLBARS) {
            scroller.style.paddingRight = `${taken}px`;
            await settled();
            expectContained(scroller);
            expect(count.scrollWidth).toBeLessThanOrEqual(count.clientWidth);
            expect(box(name).right).toBeLessThanOrEqual(box(count).left);
          }
          await screen.unmount();
        },
        (cmd) =>
          cmd === "list_sources"
            ? sources.map((one) => (one.kind === "sorting" ? { ...one, itemCount: waiting } : one))
            : undefined,
      );
    }
  });
}

test("a name being edited keeps three rem however deep it is, and why it is taken stays in the panel", async () => {
  const long = "Averylongnamewithnowhereinittobreak";
  let parent = 6;
  for (const name of ["Khan el-Khalili", "Rooftops at dusk"])
    parent = (await createFolder(parent, name)).folderId;
  const deep = (await createFolder(parent, "Everything")).folderId;
  await createFolder(parent, long);
  await loadIndex();
  openFolders([1, 4, 6, parent - 1, parent]);
  await page.viewport(1280, 720);
  const screen = await render(<App />);
  const row = screen.getByRole("treeitem", { name: "Everything" });
  const scroller = screen.getByRole("tree").element().parentElement as HTMLElement;
  const field = screen.getByRole("textbox", { name: "Rename Everything" });
  await row.click();
  await userEvent.keyboard("{F2}");
  await expect.element(field).toBeVisible();
  await userEvent.keyboard(`${long}{Enter}`);
  await expect.element(field).toHaveAccessibleDescription(new RegExp(`folder named ${long}`));
  const why = document.getElementById(`folder-${deep}-taken`) as HTMLElement;
  const words = document.createRange();
  words.selectNodeContents(why);
  for (const taken of SCROLLBARS) {
    scroller.style.paddingRight = `${taken}px`;
    await settled();
    expect(box(field.element()).width).toBeGreaterThanOrEqual(48);
    expectContained(scroller);
    for (const line of words.getClientRects())
      expect(line.right).toBeLessThanOrEqual(innerRight(scroller));
  }
});

for (const rem of [16, 32]) {
  test(`why a name is taken breaks no word five folders deep in the narrowest panel, at ${rem / 0.16}%`, async () => {
    let parent = 6;
    for (const name of ["Khan el-Khalili", "Rooftops at dusk"])
      parent = (await createFolder(parent, name)).folderId;
    const deep = (await createFolder(parent, "Everything")).folderId;
    await createFolder(parent, "Postcards");
    await loadIndex();
    openFolders([1, 4, 6, parent - 1, parent]);
    document.documentElement.style.fontSize = `${rem}px`;
    await page.viewport(1800, 1000);
    const screen = await render(<App />);
    const field = screen.getByRole("textbox", { name: "Rename Everything" });
    await screen.getByRole("treeitem", { name: "Everything" }).click();
    await userEvent.keyboard("{F2}");
    await expect.element(field).toBeVisible();
    await userEvent.keyboard("Postcards{Enter}");
    await expect.element(field).toHaveAccessibleDescription(/a folder named Postcards/);
    await Promise.all([...document.fonts].map((face) => face.load()));
    const why = document.getElementById(`folder-${deep}-taken`) as HTMLElement;
    const scroller = screen.getByRole("tree").element().parentElement as HTMLElement;
    expect(box(scroller).width).toBe(12 * rem - 2);
    const words = why.firstChild as Text;
    for (const taken of SCROLLBARS) {
      scroller.style.paddingRight = `${taken}px`;
      await settled();
      for (const { index, 0: word } of words.data.matchAll(/\S+/g)) {
        const range = document.createRange();
        range.setStart(words, index);
        range.setEnd(words, index + word.length);
        expect([...range.getClientRects()], word).toHaveLength(1);
        expect(range.getBoundingClientRect().right, word).toBeLessThanOrEqual(innerRight(scroller));
      }
      const row = field.element().closest('[role="treeitem"]') as Element;
      expect(box(why.parentElement as Element).top).toBeCloseTo(box(row).bottom, 0);
      expect(box(why).top).toBeCloseTo(box(row).bottom, 0);
    }
  });
}

const motion = (value: "reduce" | "no-preference") =>
  cdp().send("Emulation.setEmulatedMedia", {
    features: [{ name: "prefers-reduced-motion", value }],
  });

for (const [act, rem, width, height, moves] of [
  ["New Subfolder", 16, 900, 640, "no-preference"],
  ["New Subfolder", 16, 900, 640, "reduce"],
  ["New Subfolder", 32, 1800, 1000, "no-preference"],
  ["New Subfolder", 32, 1800, 480, "no-preference"],
  ["Rename", 16, 900, 640, "no-preference"],
  ["Rename", 32, 1800, 1000, "reduce"],
] as const) {
  const how = `${act} at ${rem / 0.16}% in ${width} by ${height}${moves === "reduce" ? ", with nothing moving" : ""}`;
  test(`why a name is taken at the foot of the tree comes into sight: ${how}`, async () => {
    for (let day = 1; day <= 12; day++) await createFolder(1, `Day ${day}`);
    let parent = 6;
    for (const name of ["Khan el-Khalili", "Rooftops at dusk"])
      parent = (await createFolder(parent, name)).folderId;
    for (const name of ["Postcards", "Yellow"]) await createFolder(parent, name);
    await loadIndex();
    openFolders([1, 4, 6, parent - 1, parent]);
    document.documentElement.style.fontSize = `${rem}px`;
    await motion(moves);
    try {
      await page.viewport(width, height);
      const screen = await render(<App />);
      const scroller = screen.getByRole("tree").element().parentElement as HTMLElement;
      const [from, name] =
        act === "Rename" ? ["Yellow", "Rename Yellow"] : ["Rooftops at dusk", "Folder Name"];
      await screen.getByRole("treeitem", { name: from }).click({ button: "right" });
      await page.getByRole("menuitem", { name: act }).click();
      const field = screen.getByRole("textbox", { name });
      await expect.element(field).toHaveFocus();
      const row = field.element().closest("[data-row]") as HTMLElement;
      row.scrollIntoView({ block: "end" });
      await settled();
      expect(box(row).bottom).toBeCloseTo(box(scroller).bottom, 0);

      await userEvent.keyboard("Postcards{Enter}");
      await expect.element(field).toHaveAccessibleDescription(/a folder named Postcards/);
      await settled();
      const reason = row.nextElementSibling as HTMLElement;
      const heading = box(screen.getByRole("treeitem", { name: "Pictures" }).element());
      const view = { top: heading.bottom, bottom: box(scroller).bottom };
      const fits = box(reason).bottom - box(row).top <= view.bottom - view.top;
      expect(fits).toBe(height !== 480);
      await expect
        .poll(() => (fits ? box(reason).bottom : box(row).bottom))
        .toBeLessThanOrEqual(view.bottom + 0.5);
      expect(box(row).top).toBeGreaterThanOrEqual(view.top - 0.5);
    } finally {
      await motion("no-preference");
    }
  });
}

test("with room for it, why a name is taken stands under the name", async () => {
  updatePreferences({ widths: { nav: 20, pane: 20 } });
  await page.viewport(1280, 720);
  const screen = await render(<App />);
  const people = screen.getByRole("treeitem", { name: "People" });
  await people.click();
  await userEvent.keyboard("{F2}");
  const field = screen.getByRole("textbox", { name: "Rename People" });
  await expect.element(field).toBeVisible();
  await userEvent.keyboard("Trips{Enter}");
  await expect.element(field).toHaveAccessibleDescription(/a folder named Trips/);
  await settled();
  const why = screen.getByText("Pictures already has a folder named Trips.").element();
  expect(box(why).left).toBeCloseTo(box(field.element()).left, 0);
  expect(box(why).right).toBeCloseTo(box(field.element()).right, 0);
});

for (const [panel, width, said] of [
  ["the narrowest panel", 10, false],
  ["a panel as wide as it starts", 15.625, true],
] as const) {
  test(`in ${panel} a source that is away keeps its name, and ${said ? "says offline" : "its glyph says the rest"}`, async () => {
    updatePreferences({ widths: { nav: width, pane: 20 } });
    await page.viewport(1280, 720);
    const screen = await render(<App />);
    const archive = screen.getByRole("treeitem", { name: "Archive offline" });
    await expect.element(archive).toBeVisible();
    await settled();
    const row = archive.element();
    const name = nameIn(row);
    expect(name.scrollWidth).toBeLessThanOrEqual(name.clientWidth);
    const plug = row.querySelector('[data-icon="plugs"]');
    expect(plug?.checkVisibility()).toBe(!said);
    expect(archive.getByText("offline").element().checkVisibility()).toBe(said);
  });
}

test("a rail's count hangs over its corner, and clears the scrollbar of a rail that scrolls", async () => {
  await page.viewport(624, 326);
  document.documentElement.style.fontSize = "32px";
  const screen = await render(<App />);
  const sorting = screen.getByRole("button", { name: "Sorting Box" });
  await expect.element(sorting).toBeVisible();
  await settled();
  const count = sorting.getByText("3").element();
  const out = () => box(count).right - box(sorting.element()).right;
  expect(out()).toBeCloseTo(14, 0);

  // This browser's scrollbars take no room, so padding stands in for one, narrowing what is inside
  // the scroller. Measured in the scroller itself a real one would not count, so nothing may be.
  const scroller = scrollerOf(sorting.element());
  expect(getComputedStyle(scroller).containerType).toBe("normal");
  scroller.style.paddingRight = "10px";
  const edge = box(scroller).right - 10;
  expect(out()).toBeGreaterThan(0);
  expect(edge - box(count).right).toBeGreaterThanOrEqual(3.5);
});

test("in a short window at twice the size, the folded rail scrolls and its foot is its own", async () => {
  asReleased();
  await page.viewport(624, 326);
  document.documentElement.style.fontSize = "32px";
  const screen = await render(<App />);
  const folders = screen.getByRole("button", { name: "Show Folders" });
  await expect.element(folders).toBeInTheDocument();
  await settled();
  const list = scrollerOf(folders.element());
  const foot = list.nextElementSibling as HTMLElement;
  expect(box(foot).height).toBeGreaterThan(0);
  expect(box(list).bottom).toBeLessThanOrEqual(box(foot).top);

  expect(list.scrollWidth).toBe(list.clientWidth);
  for (const button of list.querySelectorAll("button")) {
    button.scrollIntoView({ block: "nearest" });
    const { top, bottom, left, right } = box(button);
    expect(top).toBeGreaterThanOrEqual(box(list).top - 0.5);
    expect(bottom).toBeLessThanOrEqual(box(list).bottom + 0.5);
    const middle = document.elementFromPoint((left + right) / 2, (top + bottom) / 2);
    expect(button.contains(middle), button.getAttribute("aria-label") ?? "").toBe(true);
  }
});
