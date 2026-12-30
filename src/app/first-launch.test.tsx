import { afterEach, beforeEach, expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-react";

import { asReleased, LEAST } from "../dev/least";
import { failCommand, stopWalk } from "../dev/mock";
import { SOURCES } from "../dev/mock/library";
import { holding, recording } from "../dev/recording";
import type { SourceSummary } from "../ipc/bindings/SourceSummary";
import type { Stayed } from "../ipc/bindings/Stayed";
import { App } from "./App";
import { addFolder } from "./navigation/add-source";
import { getNews, setNews } from "./navigation/foot-slot";
import { loadIndex, openIndex, resetIndex } from "./navigation/index-store";
import { getPaneFolder, getPaneItem, showFolderInPane, showInPane } from "./pane/pane-store";
import { getPlace, type Place, setPlace } from "./place";
import { getPreferences, updatePreferences } from "./preferences";
import { closeSettings, openSettings } from "./settings/settings-store";
import { showReport } from "./undo/report-store";

// The whole window against the dev mock, its sources put back after each test.
const EVERY = [...SOURCES];
const [PICTURES, INCOMING, ARCHIVE] = EVERY as [SourceSummary, SourceSummary, SourceSummary];
const has = (...sources: SourceSummary[]) => SOURCES.splice(0, SOURCES.length, ...sources);

const LEAD =
  "Add a folder of pictures and videos to start. Your files stay where they are, on this computer.";
const KEPT = "For a folder you keep. It opens in Library as it is on disk, folders and all.";
const LANDED =
  "For a folder new files land in, like Downloads. They wait in the Sorting Box until you move them.";

beforeEach(async () => {
  await page.viewport(1280, 720);
  document.documentElement.style.fontSize = "";
  updatePreferences({ widths: undefined, hidden: undefined, sort: undefined, tile: undefined });
  resetIndex();
  setPlace(null);
  setNews(null);
  showInPane(null);
  has();
});

afterEach(() => {
  closeSettings();
  stopWalk();
  has(...EVERY);
  document.documentElement.style.fontSize = "";
});

async function launch() {
  await loadIndex();
  const screen = await render(<App />);
  const main = screen.getByRole("main");
  return {
    screen,
    main,
    title: main.getByRole("paragraph").filter({ hasText: "No Sources Yet" }),
    add: main.getByRole("button", { name: "Add Source…" }),
    addSorting: main.getByRole("button", { name: "Add Sorting Source…" }),
    nav: screen.getByRole("navigation", { name: "Navigation", exact: true }),
    pane: screen.getByRole("complementary", { name: "Pane" }),
  };
}

/** Words in the grid, passing over the copy it measures itself by. */
const words = (main: Launched["main"], text: string) =>
  main.getByRole("paragraph").filter({ hasText: text });

/** What an element says, its glyphs left out. */
const said = (locator: Launched["pane"]) =>
  locator
    .element()
    .textContent?.replace(/\p{Co}/gu, "")
    .trim();
const menuOpen = () => document.querySelector('[role="menu"]:popover-open, dialog[open]') !== null;

type Launched = Awaited<ReturnType<typeof launch>>;

/** The picker answers with this folder, or with nothing, while `work` runs. */
const picking = (root: string | null, work: () => Promise<void>) =>
  recording(work, (cmd) => (cmd === "pick_folder" ? root : undefined));

const box = (element: Element) => element.getBoundingClientRect();
const at = () => {
  const place = getPlace();
  return place?.kind === "folder" ? place.path.map((crumb) => crumb.title).join("/") : place?.kind;
};

test("with no sources the grid has the two ways in, and nothing else offers what there is not", async () => {
  const { screen, main, title, add, addSorting, nav, pane } = await launch();
  await expect.element(title).toBeVisible();
  for (const line of [LEAD, KEPT, LANDED]) await expect.element(words(main, line)).toBeVisible();
  await expect.element(add).toBeEnabled();
  await expect.element(addSorting).toBeEnabled();
  expect(document.activeElement).toBe(document.body);

  // The header is a bare strip, and so is the pane.
  expect(main.getByRole("button").elements()).toHaveLength(2);
  expect(main.getByRole("navigation").elements()).toHaveLength(0);
  expect(said(pane)).toBe("");

  await expect.element(nav.getByText("The folders you add are listed here.")).toBeVisible();
  expect(nav.element().textContent).not.toContain("No Sources Yet");
  await expect.element(screen.getByRole("button", { name: "0 files" })).toBeVisible();
});

test("the app's own places are there and quiet: no count, no tab stop, no menu, nothing to open", async () => {
  const { nav } = await launch();
  const rows = nav.getByRole("treeitem");
  expect(rows.elements().map((row) => row.getAttribute("aria-label"))).toEqual([
    "Sorting Box",
    "Trash",
  ]);
  for (const row of rows.elements() as HTMLElement[]) {
    expect(row.getAttribute("aria-disabled")).toBe("true");
    expect(row.hasAttribute("tabindex")).toBe(false);
    row.click();
    row.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
  }
  expect(getPlace()).toBeNull();
  expect(menuOpen()).toBe(false);

  // Folded, the rail's two are the same.
  await nav.getByRole("button", { name: "Hide Navigation" }).click();
  for (const name of ["Sorting Box", "Trash"]) {
    await expect.element(nav.getByRole("button", { name, exact: true })).toBeDisabled();
  }
});

test("Tab reaches the two ways in order, after navigation", async () => {
  const { nav, add, addSorting } = await launch();
  (nav.getByRole("button", { name: "0 files" }).element() as HTMLElement).focus();
  const reached: Element[] = [];
  for (let press = 0; press < 4; press += 1) {
    await userEvent.tab();
    if (document.activeElement) reached.push(document.activeElement);
  }
  const ways = [add.element(), addSorting.element()];
  expect(reached.filter((element) => ways.includes(element as HTMLElement))).toEqual(ways);
});

test("until the sources are read, and when they cannot be, nothing says there are none", async () => {
  has(...EVERY);
  const seen: string[] = [];
  const watcher = new MutationObserver(() => {
    const text = document.body.textContent ?? "";
    if (text.includes("No Sources Yet") || text.includes("The folders you add")) seen.push(text);
  });
  watcher.observe(document.body, { childList: true, subtree: true, characterData: true });
  await holding("list_sources", async (held) => {
    const screen = await render(<App />);
    const opening = openIndex();
    await expect.poll(() => held.length).toBe(1);
    await expect.element(screen.getByRole("main")).toBeInTheDocument();
    const quiet = document.querySelectorAll("[aria-disabled=true], nav button:disabled");
    expect(quiet).toHaveLength(0);
    await held[0]?.answer(EVERY);
    await opening;
    await expect.element(screen.getByRole("treeitem", { name: /^Pictures$/ })).toBeVisible();
    await screen.unmount();
  });

  resetIndex();
  setPlace(null);
  failCommand("list_sources", { kind: "busy" });
  try {
    await openIndex();
    const screen = await render(<App />);
    await expect.element(screen.getByText("Could Not Open the Index")).toBeVisible();
  } finally {
    failCommand("list_sources", null);
    watcher.disconnect();
  }
  expect(seen).toEqual([]);
});

test("a library whose only source is offline is not a first launch", async () => {
  has(ARCHIVE);
  const { title, main, nav } = await launch();
  await expect.element(main.getByText("Archive is offline")).toBeVisible();
  await expect.element(title).not.toBeInTheDocument();
  await expect.element(nav.getByRole("treeitem", { name: "Trash" })).toBeVisible();
});

/** Presses a way in, waits for what it opened, and leaves the pointer off everything. */
async function addFirst(way: Launched["add"], root: string) {
  await picking(root, async () => {
    await way.click();
    await expect.poll(() => SOURCES.length).toBe(1);
    await expect.poll(getPlace).not.toBeNull();
  });
}

test("a first library source opens by itself, with an order, a size and the app's places", async () => {
  const { screen, title, add, nav, main } = await launch();
  await addFirst(add, "D:\\Holiday");
  expect(at()).toBe("Holiday");
  await expect.element(title).not.toBeInTheDocument();
  await expect.element(main.getByRole("button", { name: /^Tile Size/ })).toBeVisible();
  await expect.element(main.getByRole("button", { name: /^Sort: / })).toBeVisible();
  await expect.element(nav.getByRole("treeitem", { name: "Sorting Box" })).toBeVisible();
  await expect.element(nav.getByRole("treeitem", { name: /^Holiday/ })).toBeVisible();
  expect(nav.element().textContent).not.toContain("The folders you add");
  // The button that was pressed has gone, so the focus is where its files will be.
  await expect.poll(() => document.activeElement?.getAttribute("data-drop")).toBe("grid");
  await expect.element(screen.getByText("Nothing Chosen Yet")).toBeInTheDocument();
});

test("a first sorting source opens the Sorting Box, and a library after it does not take you away", async () => {
  const { addSorting, nav } = await launch();
  await addFirst(addSorting, "C:\\Users\\ada\\Downloads");
  expect(at()).toBe("sorting");
  const note = nav.getByText("The folders you add are listed here.");
  await expect.element(note).toBeVisible();
  await expect
    .element(nav.getByRole("treeitem", { name: "Sorting Box" }))
    .toHaveAttribute("aria-selected", "true");

  await picking("D:\\Holiday", async () => {
    await nav.getByRole("button", { name: "Add Source…" }).click();
    await expect.element(nav.getByRole("treeitem", { name: /^Holiday/ })).toBeVisible();
  });
  await expect.element(note).not.toBeInTheDocument();
  expect(at()).toBe("sorting");
});

test("a source added from navigation or Settings opens the same way", async () => {
  const { nav } = await launch();
  await addFirst(nav.getByRole("button", { name: "Add Source…" }), "D:\\Holiday");
  expect(at()).toBe("Holiday");

  has();
  await loadIndex();
  expect(getPlace()).toBeNull();
  openSettings({ section: "sources" });
  const settings = page.getByRole("dialog", { name: "Settings" });
  await addFirst(settings.getByRole("button", { name: "Add Sorting Source…" }), "D:\\Holiday");
  expect(at()).toBe("sorting");
});

test("a first source is not called empty before a walk has read it", async () => {
  has({ ...PICTURES, indexedAt: null });
  const { main } = await launch();
  setPlace({
    kind: "folder",
    sourceId: PICTURES.id,
    path: [
      { id: 1, title: "Pictures" },
      { id: 5, title: "People" },
    ],
  });
  await expect.element(main.getByRole("button", { name: /^Sort: / })).toBeVisible();
  await new Promise((resolve) => setTimeout(resolve, 200));
  await expect.element(main.getByText("This Folder Is Empty")).not.toBeInTheDocument();
  has(PICTURES);
  await loadIndex();
  await expect.element(main.getByText("This Folder Is Empty")).toBeVisible();

  const box = { ...INCOMING, id: 90, rootFolderId: 90, itemCount: 0 };
  has({ ...box, indexedAt: null });
  setPlace({ kind: "sorting" });
  await loadIndex();
  await new Promise((resolve) => setTimeout(resolve, 200));
  await expect.element(main.getByText("Nothing to Sort")).not.toBeInTheDocument();
  has(box);
  await loadIndex();
  await expect.element(main.getByText("Nothing to Sort")).toBeVisible();
});

test("a first source of folders only lists them before its walk has ended", async () => {
  has({ ...PICTURES, indexedAt: null });
  const { main } = await launch();
  await recording(
    async () => {
      setPlace({
        kind: "folder",
        sourceId: PICTURES.id,
        path: [
          { id: 1, title: "Pictures" },
          { id: 4, title: "Trips" },
        ],
      });
      await expect.element(main.getByText("No Pictures Here")).toBeVisible();
      await expect.element(main.getByRole("button", { name: /Cairo/ })).toBeVisible();
    },
    (cmd) => (cmd === "folder_items" ? [] : undefined),
  );
});

test("while the picker is open both ways wait, and cancelled they come back with the focus", async () => {
  const { title, add, addSorting, nav } = await launch();
  await holding("pick_folder", async (held) => {
    (addSorting.element() as HTMLElement).focus();
    await userEvent.keyboard("{Enter}");
    await expect.element(addSorting).toBeDisabled();
    await expect.element(add).toBeDisabled();
    await held[0]?.answer(null);
    await expect.element(add).toBeEnabled();
    await expect.element(addSorting).toHaveFocus();

    // Navigation's own + asks through the same picker.
    await nav.getByRole("button", { name: "Add Source…" }).click();
    await expect.element(add).toBeDisabled();
    await expect.element(addSorting).toBeDisabled();
    await held[1]?.answer(null);
    await expect.element(add).toBeEnabled();
  });
  await expect.element(title).toBeVisible();
  expect(getNews()).toBeNull();
});

test("a folder refused, a picker or an add that fails: said at the foot, and the two ways stay", async () => {
  const { title, add, addSorting, nav } = await launch();
  await picking("D:\\Filmstrip\\thumbs", async () => {
    await add.click();
    await expect
      .element(nav.getByText("That folder holds Filmstrip’s own files.").first())
      .toBeVisible();
  });
  await expect.element(nav.getByText("D:\\Filmstrip\\thumbs").first()).toBeVisible();
  expect(SOURCES).toHaveLength(0);
  await expect.element(title).toBeVisible();
  await expect.element(add).toBeEnabled();

  for (const [cmd, why] of [
    ["pick_folder", "Could not open the folder picker."],
    ["add_source", "Could not add Holiday."],
  ] as const) {
    setNews(null);
    failCommand(cmd, { kind: "busy" });
    try {
      await recording(
        async () => {
          await addSorting.click();
          const line = `${why} The index is busy. Try again in a moment.`;
          await expect.poll(getNews).toEqual({ kind: "failed", line });
        },
        (asked) => (asked === "pick_folder" && cmd !== asked ? "D:\\Holiday" : undefined),
      );
    } finally {
      failCommand(cmd, null);
    }
    await expect.element(title).toBeVisible();
    await expect.element(addSorting).toBeEnabled();
  }

  // Another folder picked takes the last answer's place.
  setNews({ kind: "refused", refused: { why: "appFolder", clash: null, path: "D:\\Filmstrip" } });
  await addFirst(add, "D:\\Holiday");
  await expect.poll(getNews).toBeNull();
});

test("a source added whose list then cannot be read says so with Retry, not that there are none", async () => {
  const { screen, title, add } = await launch();
  await picking("D:\\Holiday", async () => {
    failCommand("list_sources", { kind: "busy" });
    try {
      await add.click();
      await expect.element(screen.getByText("Could Not Open the Index")).toBeVisible();
      await expect.element(title).not.toBeInTheDocument();
    } finally {
      failCommand("list_sources", null);
    }
  });
  await screen.getByRole("button", { name: "Retry" }).click();
  await expect.poll(at).toBe("Holiday");
  await expect.element(screen.getByText("Could Not Open the Index")).not.toBeInTheDocument();
});

test("with other sources listed, a failed read after an add leaves them as they were", async () => {
  has(PICTURES);
  const { screen, nav } = await launch();
  await picking("D:\\Holiday", async () => {
    failCommand("list_sources", { kind: "busy" });
    try {
      await nav.getByRole("button", { name: "Add Source…" }).click();
      await expect.poll(() => SOURCES.length).toBe(2);
      await new Promise((resolve) => setTimeout(resolve, 100));
    } finally {
      failCommand("list_sources", null);
    }
  });
  await expect.element(nav.getByRole("treeitem", { name: /^Pictures/ })).toBeVisible();
  await expect.element(screen.getByText("Could Not Open the Index")).not.toBeInTheDocument();
});

test("Show in Trash, left from before the last source went, is no longer offered", async () => {
  has(PICTURES);
  const { screen, title, nav } = await launch();
  const row: Stayed = {
    kind: "file",
    id: 1,
    name: "a.jpg",
    reason: { kind: "busy" },
    at: { kind: "trash" },
  };
  setNews({ kind: "skipped", line: "Skipped 1 file.", first: 1 });
  showReport({ sentence: "1 file stayed in the Trash.", rows: [row] });
  try {
    const inFoot = nav.getByRole("button", { name: "Show in Trash" });
    const inBanner = screen.getByRole("button", { name: "Show a.jpg in Trash" });
    await expect.element(inFoot.first()).toBeVisible();
    await expect.element(inBanner).toBeVisible();
    has();
    await loadIndex();
    await expect.element(title).toBeVisible();
    await expect.element(inFoot).not.toBeInTheDocument();
    await expect.element(inBanner).not.toBeInTheDocument();
    // What happened is still said.
    await expect.element(nav.getByText("Skipped 1 file.").first()).toBeVisible();
  } finally {
    showReport(null);
  }
});

test("removing the last source in Settings comes back to it, and one of two does not", async () => {
  has(PICTURES, INCOMING);
  const { title, main, pane, nav } = await launch();
  await expect.poll(at).toBe("Pictures");
  const remove = async (name: string) => {
    openSettings({ section: "sources" });
    const settings = page.getByRole("dialog", { name: "Settings" });
    await settings.getByRole("button", { name: `Remove ${name}` }).click();
    await settings.getByRole("button", { name: "Remove Source" }).click();
    await expect
      .element(settings.getByRole("button", { name: `Remove ${name}` }))
      .not.toBeInTheDocument();
    closeSettings();
  };
  await remove("Pictures");
  // Only a sorting source is left, so the window is where its files are.
  await expect.poll(at).toBe("sorting");
  await expect.element(title).not.toBeInTheDocument();
  await expect.element(nav.getByText("The folders you add are listed here.")).toBeVisible();

  await main
    .getByRole("button", { name: /DSC_0001/ })
    .first()
    .click();
  await expect.poll(() => said(pane)).toContain("DSC_0001.jpg");
  await remove("Incoming");
  await expect.element(title).toBeVisible();
  await expect.element(nav.getByRole("treeitem", { name: "Trash", exact: true })).toBeVisible();
  await expect.poll(() => said(pane)).toBe("");
});

test("with no place at all the keys and the pointer that act on one do nothing", async () => {
  const { title, main, add } = await launch();
  await recording(async (calls) => {
    await userEvent.keyboard("{Control>}a{/Control}{Control>}v{/Control}{Delete}{F2}1{Escape}");
    await userEvent.keyboard("{Control>}c{/Control}{Control>}{Shift>}c{/Shift}{/Control}");
    const grid = main.element().querySelector('[data-drop="grid"]') as HTMLElement;
    grid.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
    const wheel = { deltaY: -400, ctrlKey: true, bubbles: true, cancelable: true };
    for (let turn = 0; turn < 3; turn += 1) grid.dispatchEvent(new WheelEvent("wheel", wheel));
    await new Promise((resolve) => setTimeout(resolve, 100));
    const acts = /delete|trash|paste|drop|move|copy|rename|add_source|clipboard/;
    expect(calls.map(([cmd]) => cmd).filter((cmd) => acts.test(cmd))).toEqual([]);
  });
  expect(getPreferences().tile).toBeUndefined();
  expect(menuOpen()).toBe(false);
  expect(getNews()).toBeNull();
  expect(getPlace()).toBeNull();
  await expect.element(title).toBeVisible();
  await expect.element(add).toBeEnabled();
});

test("a search from here finds nothing and Escape comes back; a source added under it opens", async () => {
  const { screen, title, main, nav } = await launch();
  const search = async () => {
    await userEvent.keyboard("{Control>}f{/Control}");
    await expect.element(screen.getByRole("combobox", { name: "Search" })).toHaveFocus();
    await userEvent.keyboard("giza{Enter}");
    await expect.poll(at).toBe("search");
  };
  await search();
  await expect.element(title).not.toBeInTheDocument();
  await userEvent.keyboard("{Escape}");
  await expect.element(title).toBeVisible();
  expect(getPlace()).toBeNull();

  await search();
  await addFirst(nav.getByRole("button", { name: "Add Source…" }), "D:\\Holiday");
  await expect.poll(at).toBe("Holiday");
  await expect.element(main.getByRole("button", { name: /^Tile Size/ })).toBeVisible();
});

// Width, height and text size, whether the two ways stand side by side, and what there is room for.
const WINDOWS: [number, number, number, boolean, "all" | "title" | "ways"][] = [
  [1280, 720, 16, true, "all"],
  [640, 480, 16, false, "all"],
  [640, 480, 32, false, "title"],
  [...LEAST[0], true, "title"],
  [...LEAST[1], false, "ways"],
  [...LEAST[2], false, "all"],
];
for (const [width, height, size, beside, shown] of WINDOWS) {
  const whole = shown === "all";
  test(`both ways are on screen in a ${width} × ${height} window at ${size / 0.16}%`, async () => {
    asReleased();
    await page.viewport(width, height);
    document.documentElement.style.fontSize = `${size}px`;
    const { main, title, add, addSorting } = await launch();
    await expect.element(title).toBeVisible();
    await expect.poll(() => words(main, KEPT).elements().length).toBe(whole ? 1 : 0);
    const [first, second] = [box(add.element()), box(addSorting.element())];
    if (beside) expect(second.top).toBe(first.top);
    else expect(second.top).toBeGreaterThanOrEqual(first.bottom);

    const grid = main.element().querySelector('[data-drop="grid"]') as HTMLElement;
    expect(grid.scrollHeight).toBe(grid.clientHeight);
    expect(grid.scrollWidth).toBe(grid.clientWidth);
    if (shown === "ways") expect(title.element().className).toBe("sr-only");
    else expect(box(title.element()).height).toBeGreaterThanOrEqual(1.5 * size);
    expect(box(title.element()).top).toBeGreaterThanOrEqual(box(grid).top - 1);
    expect(box(add.element()).top).toBeGreaterThanOrEqual(box(grid).top);
    expect(second.bottom).toBeLessThanOrEqual(box(grid).bottom);
    for (const way of [add, addSorting]) {
      const label = way.element().querySelector(".truncate") as HTMLElement;
      expect(label.scrollWidth).toBeLessThanOrEqual(label.clientWidth);
    }

    await expect
      .element(words(main, whole ? LEAD : "Your files stay where they are."))
      .toBeVisible();
    expect(add.element().getAttribute("title")).toBe(whole ? null : KEPT);
    expect(addSorting.element().getAttribute("title")).toBe(whole ? null : LANDED);
  });
}

test("a window made short or tall again gives up the lines and has them back", async () => {
  await page.viewport(1280, 720);
  const { main } = await launch();
  await expect.element(words(main, KEPT)).toBeVisible();
  await page.viewport(1280, 260);
  await expect.element(words(main, KEPT)).not.toBeInTheDocument();
  await page.viewport(1280, 720);
  await expect.element(words(main, KEPT)).toBeVisible();
});

test("the first source arriving moves none of the app's places, and lands where the rule was", async () => {
  const { nav } = await launch();
  const tops = () =>
    nav
      .getByRole("treeitem")
      .elements()
      .slice(0, 2)
      .map((one) => box(one).top);
  const before = tops();
  const rule = box(nav.element().querySelector("[data-rule]") as Element).top;
  has(PICTURES);
  await loadIndex();
  const pictures = nav.getByRole("treeitem", { name: "Pictures" });
  await expect.element(pictures).toBeVisible();
  expect(tops()).toEqual(before);
  expect(box(pictures.element()).top).toBeCloseTo(rule, 0);
});

test("an add under way when the window closes over it leaves the ways in usable", async () => {
  const { screen } = await launch();
  await holding("pick_folder", async (held) => {
    const adding = addFolder("library");
    await expect.poll(() => held.length).toBe(1);
    await screen.unmount();
    await held[0]?.answer(null);
    await adding;
  });
  const { add } = await launch();
  await expect.element(add).toBeEnabled();
});

test("the last source gone takes what the pane showed, a file or a folder", async () => {
  for (const show of [() => showInPane(1), () => showFolderInPane(4, PICTURES.id)]) {
    has(PICTURES);
    await loadIndex();
    show();
    has();
    await loadIndex();
    expect([getPaneItem(), getPaneFolder()]).toEqual([null, null]);
  }
});

/** Every place there is to be standing in as the last source goes. */
const STANDING: Place[] = [
  { kind: "folder", sourceId: 1, path: [{ id: 1, title: "Pictures" }] },
  { kind: "sorting" },
  { kind: "trash" },
  { kind: "search", query: "giza", back: { kind: "sorting" } },
];
for (const place of STANDING) {
  test(`the last source gone from a ${place.kind} place leaves the first launch`, async () => {
    has(PICTURES);
    const { title } = await launch();
    setPlace(place);
    has();
    await loadIndex();
    expect(getPlace()).toBeNull();
    await expect.element(title).toBeVisible();
  });
}
