import { beforeEach, expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-react";

import { settled } from "../../dev/places";
import { holding, recording } from "../../dev/recording";
import { withoutGlyphs } from "../../dev/words";
import type { FolderNode } from "../../ipc/bindings/FolderNode";
import { folderItems, listSources, renameSource, undoLast } from "../../ipc/commands";
import { Grid } from "../grid/Grid";
import { loadIndex, resetIndex } from "../navigation/index-store";
import { Navigation } from "../navigation/Navigation";
import { setFullScreen } from "../pane/full-screen";
import { Pane } from "../pane/Pane";
import { PaneDetailProvider } from "../pane/pane-detail";
import { getPaneItem, showInPane } from "../pane/pane-store";
import { type Place, setPlace } from "../place";
import { Settings } from "../settings/Settings";
import { closeSettings, useSettingsRequest } from "../settings/settings-store";

// Against the dev mock: Pictures holds People and Trips › Cairo, whose three items are
// pyramid.jpg, sphinx.jpg and felucca.mp4; Archive cannot be reached.

const CAIRO: Place = {
  kind: "folder",
  sourceId: 1,
  path: [
    { id: 1, title: "Pictures" },
    { id: 4, title: "Trips" },
    { id: 6, title: "Cairo" },
  ],
};

function SettingsFromStore() {
  const request = useSettingsRequest();
  return (
    <Settings
      open={request !== null}
      onClose={closeSettings}
      section={request?.section}
      asking={request?.asking}
    />
  );
}

function Harness() {
  return (
    <PaneDetailProvider>
      <div style={{ display: "flex", width: 1300, height: 760 }}>
        <nav style={{ width: 260 }}>
          <Navigation />
        </nav>
        <div style={{ width: 640, height: 760 }}>
          <Grid mode="justified" />
        </div>
        <aside aria-label="Pane" style={{ display: "flex", flexDirection: "column", width: 400 }}>
          <Pane />
        </aside>
      </div>
      <SettingsFromStore />
    </PaneDetailProvider>
  );
}

const labels = (menu: ReturnType<Awaited<ReturnType<typeof render>>["getByRole"]>) =>
  menu
    .getByRole("menuitem")
    .elements()
    .map((row) => row.querySelector(".truncate")?.textContent);

async function menuOn(
  screen: Awaited<ReturnType<typeof render>>,
  target: ReturnType<Awaited<ReturnType<typeof render>>["getByRole"]>,
  name: string,
) {
  await target.click({ button: "right" });
  const menu = screen.getByRole("menu", { name });
  await expect.element(menu).toBeVisible();
  return menu;
}

async function inCairo(name: string) {
  const item = (await folderItems(6)).find((row) => row.diskName === name);
  if (!item) throw new Error(`the mock has no ${name} in Cairo`);
  return item;
}

beforeEach(async () => {
  // Whatever an earlier test did to the mock's library is taken back first.
  while (await undoLast()) {}
  await renameSource(1, "Pictures");
  closeSettings();
  setFullScreen(false);
  showInPane(null);
  setPlace(CAIRO);
  resetIndex();
  await loadIndex();
  await page.viewport(1400, 800);
});

test("a tile's menu is the bar's verbs in the bar's order, and opening it leaves the pane alone", async () => {
  const screen = await render(<Harness />);
  const menu = await menuOn(
    screen,
    screen.getByRole("button", { name: "pyramid.jpg" }),
    "pyramid.jpg",
  );
  expect(labels(menu)).toEqual([
    "Full Screen",
    "Favourite",
    "Move to…",
    "Show in Explorer",
    "Copy",
    "Copy as Path",
    "Open with Default App",
    "Rename",
    "Delete",
  ]);
  expect(menu.element().querySelectorAll("hr")).toHaveLength(2);
  expect(getPaneItem()).toBeNull();
});

test("Copy as Path from a tile's menu copies that file's path and leaves the pane alone", async () => {
  const screen = await render(<Harness />);
  const sphinx = await inCairo("sphinx.jpg");
  await recording(async (calls) => {
    const menu = await menuOn(
      screen,
      screen.getByRole("button", { name: "sphinx.jpg" }),
      "sphinx.jpg",
    );
    await menu.getByRole("menuitem", { name: "Copy as Path" }).click();
    await expect
      .poll(() => calls.filter(([cmd]) => cmd.startsWith("copy_")))
      .toEqual([["copy_item_paths", { itemIds: [sphinx.id] }]]);
  });
  expect(getPaneItem()).toBeNull();
});

test("Full screen from a tile shows it there, and the picture's own menu then leads with the way out", async () => {
  const screen = await render(<Harness />);
  const pyramid = await inCairo("pyramid.jpg");
  const menu = await menuOn(
    screen,
    screen.getByRole("button", { name: "pyramid.jpg" }),
    "pyramid.jpg",
  );
  await menu.getByRole("menuitem", { name: "Full Screen" }).click();
  expect(getPaneItem()).toBe(pyramid.id);

  const picture = screen.getByRole("complementary", { name: "Pane" }).getByRole("group", {
    name: "Zoom",
  });
  await expect.element(picture).toBeVisible();
  const own = await menuOn(screen, picture, "pyramid.jpg");
  expect(labels(own)[0]).toBe("Exit Full Screen");
  await own.getByRole("menuitem", { name: "Exit Full Screen" }).click();
  await expect.element(own).not.toBeInTheDocument();
});

test("Escape in a menu over full screen closes the menu and nothing else", async () => {
  showInPane((await inCairo("pyramid.jpg")).id, CAIRO);
  setFullScreen(true);
  const screen = await render(<Harness />);
  const picture = screen.getByRole("complementary", { name: "Pane" }).getByRole("group", {
    name: "Zoom",
  });
  await expect.element(picture).toBeVisible();
  await menuOn(screen, picture, "pyramid.jpg");
  await userEvent.keyboard("{Escape}");
  await expect.element(screen.getByRole("menu")).not.toBeInTheDocument();
  const { getFullScreen } = await import("../pane/full-screen");
  expect(getFullScreen()).toBe(true);
});

test("a filmstrip frame is a tile, and gets the tile's menu", async () => {
  showInPane((await inCairo("pyramid.jpg")).id, CAIRO);
  const screen = await render(<Harness />);
  const frame = screen.getByRole("listbox", { name: "Filmstrip" }).getByRole("option", {
    name: "sphinx.jpg",
  });
  const menu = await menuOn(screen, frame, "sphinx.jpg");
  expect(labels(menu)).toEqual([
    "Full Screen",
    "Favourite",
    "Move to…",
    "Show in Explorer",
    "Copy",
    "Copy as Path",
    "Open with Default App",
    "Rename",
    "Delete",
  ]);
});

test("Favourite from a tile's menu shows on the pane's bar at once", async () => {
  const sphinx = await inCairo("sphinx.jpg");
  showInPane(sphinx.id, CAIRO);
  const screen = await render(<Harness />);
  const bar = screen.getByRole("toolbar", { name: "Actions" });
  await expect.element(bar.getByRole("button", { name: "Favourite" })).toBeVisible();
  const menu = await menuOn(
    screen,
    screen.getByRole("button", { name: "sphinx.jpg" }),
    "sphinx.jpg",
  );
  await menu.getByRole("menuitem", { name: "Favourite" }).click();
  await expect.element(bar.getByRole("button", { name: "Remove Favourite" })).toBeVisible();
  const again = await menuOn(
    screen,
    screen.getByRole("button", { name: "sphinx.jpg" }),
    "sphinx.jpg",
  );
  expect(labels(again)[1]).toBe("Remove Favourite");
});

test("a folder's row holds every verb a place has; a source's adds the Sources section", async () => {
  const screen = await render(<Harness />);
  const source = screen.getByRole("treeitem", { name: "Pictures" });
  const sourceMenu = await menuOn(screen, source, "Pictures");
  expect(labels(sourceMenu)).toEqual([
    "Show in Pane",
    "Search in Source",
    "Show in Explorer",
    "Refresh",
    "New Subfolder",
    "Favourite",
    "Export…",
    "Rename",
    "Manage Sources",
    "Remove Source",
  ]);
  expect(sourceMenu.element().querySelector("hr:last-of-type")?.nextElementSibling).toBe(
    sourceMenu.getByRole("menuitem", { name: "Remove Source" }).element(),
  );
  await userEvent.keyboard("{Escape}");

  await source.click();
  await userEvent.keyboard("{ArrowRight}");
  const trips = screen.getByRole("treeitem", { name: "Trips" });
  const folderMenu = await menuOn(screen, trips, "Trips");
  expect(labels(folderMenu)).toEqual([
    "Show in Pane",
    "Search in Folder",
    "Show in Explorer",
    "Refresh",
    "New Subfolder",
    "Favourite",
    "Export…",
    "Rename",
    "Move to…",
    "Delete",
  ]);
  expect(folderMenu.element().querySelectorAll("hr")).toHaveLength(2);
});

/** What a menu opens with, a line each, over its options. */
const facts = (menu: { element: () => Element }) =>
  [...menu.element().querySelectorAll("p")].map((line) => withoutGlyphs(line.textContent));
const tops = (menu: { element: () => Element }) =>
  [...menu.element().querySelectorAll('[role="menuitem"]')].map((one) => {
    const { left, top } = one.getBoundingClientRect();
    return [left, top];
  });

test("a folder's menu opens with what is straight in it, then everything below with its size", async () => {
  const screen = await render(<Harness />);
  const source = screen.getByRole("treeitem", { name: "Pictures" });
  expect(facts(await menuOn(screen, source, "Pictures"))).toEqual([
    "PicturesSource",
    "2 folders, 1 file",
    "6 files in all, 14 MB",
  ]);
  await userEvent.keyboard("{Escape}");

  await source.click();
  await userEvent.keyboard("{ArrowRight}");
  const trips = await menuOn(screen, screen.getByRole("treeitem", { name: "Trips" }), "Trips");
  await expect
    .poll(() => facts(trips))
    .toEqual(["Trips", "1 folder, 2 files", "5 files in all, 11 MB"]);
  await userEvent.keyboard("{Escape}");

  // Nothing straight in it has nothing said of it, and no folders leave one line.
  const people = await menuOn(screen, screen.getByRole("treeitem", { name: "People" }), "People");
  expect(facts(people)).toEqual(["People", "0 files"]);
  await userEvent.keyboard("{Escape}");
  const box = screen.getByRole("treeitem", { name: "Sorting Box 3 waiting" });
  expect(facts(await menuOn(screen, box, "Sorting Box"))).toEqual([
    "Sorting Box",
    "3 waiting, 6.9 MB",
  ]);
  await userEvent.keyboard("{Escape}");
  const away = screen.getByRole("treeitem", { name: "Archive offline" });
  expect(facts(await menuOn(screen, away, "Archive"))[1]).toBe("Offline, last seen with:");
});

test("a folder's menu opens before its size is read, which moves none of the options when it comes", async () => {
  const screen = await render(<Harness />);
  await screen.getByRole("treeitem", { name: "Pictures" }).click();
  await userEvent.keyboard("{ArrowRight}");
  await holding("folder_holds", async (held) => {
    const menu = await menuOn(screen, screen.getByRole("treeitem", { name: "Trips" }), "Trips");
    await expect.poll(() => held.length).toBe(1);
    expect(held[0]?.args).toEqual({ folderId: 4 });
    expect(facts(menu)).toEqual(["Trips", "1 folder, 2 files", "5 files in all"]);
    await settled();
    const before = tops(menu);

    await held[0]?.answer({ folders: 1, files: 2, allFiles: 5, allBytes: 277 * 1024 ** 3 });
    await expect.poll(() => facts(menu)[2]).toBe("5 files in all, 277 GB");
    expect(tops(menu)).toEqual(before);
  });
});

test("a size that comes late is never said of another folder, and one that fails leaves the figures", async () => {
  const screen = await render(<Harness />);
  await screen.getByRole("treeitem", { name: "Pictures" }).click();
  await userEvent.keyboard("{ArrowRight}");
  await holding("folder_holds", async (held) => {
    await menuOn(screen, screen.getByRole("treeitem", { name: "Trips" }), "Trips");
    await expect.poll(() => held.length).toBe(1);
    const people = await menuOn(screen, screen.getByRole("treeitem", { name: "People" }), "People");
    await expect.poll(() => held.length).toBe(2);
    await held[0]?.answer({ folders: 0, files: 2, allFiles: 5, allBytes: 12_000_000 });
    expect(facts(people)).toEqual(["People", "0 files"]);
    await held[1]?.fail();
    expect(facts(people)).toEqual(["People", "0 files"]);
  });
});

/** The options whose icon is not the plain grey, and which act's colour each has. */
function coloured(menu: Element) {
  const probe = document.createElement("i");
  document.body.append(probe);
  const inks = new Map(
    ["fg-mid", "add-ink", "favourite-ink", "tag-ink", "move-ink", "danger-ink"].map((role) => {
      probe.style.color = `var(--color-${role})`;
      return [getComputedStyle(probe).color, role];
    }),
  );
  probe.remove();
  const found: Record<string, string | undefined> = {};
  for (const option of menu.querySelectorAll('[role="menuitem"]')) {
    const ink = inks.get(getComputedStyle(option.querySelector(".glyph") as Element).color);
    if (ink !== "fg-mid") found[option.querySelector(".truncate")?.textContent ?? ""] = ink;
  }
  return found;
}

test("in a menu what adds, favourites, tags, moves or deletes has its colour, and nothing else has one", async () => {
  const screen = await render(<Harness />);
  const tile = screen.getByRole("button", { name: "pyramid.jpg" });
  const own = await menuOn(screen, tile, "pyramid.jpg");
  expect(coloured(own.element())).toEqual({
    Favourite: "favourite-ink",
    "Move to…": "move-ink",
    Delete: "danger-ink",
  });
  await userEvent.keyboard("{Escape}");

  const source = screen.getByRole("treeitem", { name: "Pictures" });
  const held = await menuOn(screen, source, "Pictures");
  expect(coloured(held.element())).toEqual({
    "New Subfolder": "add-ink",
    Favourite: "favourite-ink",
  });
  await userEvent.keyboard("{Escape}");

  await source.click();
  await userEvent.keyboard("{ArrowRight}");
  const trips = screen.getByRole("treeitem", { name: "Trips" });
  expect(coloured((await menuOn(screen, trips, "Trips")).element())).toEqual({
    "New Subfolder": "add-ink",
    Favourite: "favourite-ink",
    "Move to…": "move-ink",
    Delete: "danger-ink",
  });
  await userEvent.keyboard("{Escape}");

  const sorting = screen.getByRole("treeitem", { name: /^Sorting Box/ });
  expect(coloured((await menuOn(screen, sorting, "Sorting Box")).element())).toEqual({
    "Add Sorting Source…": "add-ink",
  });
});

test("the verbs reach the commands they name, for the folder they were opened on", async () => {
  const screen = await render(<Harness />);
  await recording(async (calls) => {
    const source = screen.getByRole("treeitem", { name: "Pictures" });
    let menu = await menuOn(screen, source, "Pictures");
    await menu.getByRole("menuitem", { name: "Refresh" }).click();
    await source.click();
    await userEvent.keyboard("{ArrowRight}");
    const trips = screen.getByRole("treeitem", { name: "Trips" });
    menu = await menuOn(screen, trips, "Trips");
    await menu.getByRole("menuitem", { name: "Show in Explorer" }).click();
    menu = await menuOn(screen, trips, "Trips");
    await menu.getByRole("menuitem", { name: "Refresh" }).click();
    const sent = calls.filter(([cmd]) => ["read_folder_again", "reveal_folder"].includes(cmd));
    expect(sent).toEqual([
      ["read_folder_again", { folderId: 1 }],
      ["reveal_folder", { folderId: 4 }],
      ["read_folder_again", { folderId: 4 }],
    ]);
  });
});

test("the Sorting Box refreshes each of its sources that can be read", async () => {
  const every = await listSources();
  const incoming = every.find((source) => source.kind === "sorting");
  if (!incoming) throw new Error("the mock has no sorting source");
  const cards = { ...incoming, id: 9, title: "Cards", root: "E:\\Cards", rootFolderId: 99 };
  const away = { ...cards, id: 10, title: "Phone", rootFolderId: 100, reachable: false };
  let sources = [...every, cards, away];
  await recording(
    async (calls) => {
      resetIndex();
      await loadIndex();
      const screen = await render(<Harness />);
      const box = screen.getByRole("treeitem", { name: /^Sorting Box/ });
      const menu = await menuOn(screen, box, "Sorting Box");
      expect(labels(menu)).toEqual(["Add Sorting Source…", "Refresh"]);
      await menu.getByRole("menuitem", { name: "Refresh" }).click();
      expect(calls.filter(([cmd]) => cmd === "read_folder_again")).toEqual([
        ["read_folder_again", { folderId: 2 }],
        ["read_folder_again", { folderId: 99 }],
      ]);

      sources = [...every.filter((source) => source !== incoming), away];
      await loadIndex();
      await expect
        .poll(() => box.element().getAttribute("aria-label"))
        .toBe("Sorting Box 3 waiting");
      expect(labels(await menuOn(screen, box, "Sorting Box"))).toEqual(["Add Sorting Source…"]);
    },
    (cmd) => (cmd === "list_sources" ? sources : undefined),
  );
});

test("the menu key's menu meets a folder's left edge, and a source's stands at the window's inset", async () => {
  const screen = await render(<Harness />);
  const source = screen.getByRole("treeitem", { name: "Pictures" });
  await source.click();
  await userEvent.keyboard("{ArrowRight}");
  const rem = Number.parseFloat(getComputedStyle(document.documentElement).fontSize);
  for (const [name, inset] of [
    ["Pictures", 0],
    ["People", 0.5 * rem],
  ] as const) {
    const at = screen.getByRole("treeitem", { name }).element() as HTMLElement;
    at.focus();
    await userEvent.keyboard("{Shift>}{F10}{/Shift}");
    const menu = screen.getByRole("menu", { name });
    await expect.element(menu).toBeVisible();
    await settled();
    const [under, opened] = [at.getBoundingClientRect(), menu.element().getBoundingClientRect()];
    expect(under.left).toBeCloseTo(inset, 0);
    expect(opened.left).toBeCloseTo(0.5 * rem, 0);
    expect(opened.top - under.bottom).toBeCloseTo(6 + 0.375 * rem, 0);
    await userEvent.keyboard("{Escape}");
    await expect.element(menu).not.toBeInTheDocument();
  }
});

test("an offline source and its folders keep what needs no drive", async () => {
  const old: FolderNode = {
    id: 99,
    title: "Old",
    childCount: 0,
    itemCount: 0,
    allCount: 0,
    favorite: false,
  };
  await recording(
    async () => {
      resetIndex();
      await loadIndex();
      const screen = await render(<Harness />);
      const archive = screen.getByRole("treeitem", { name: "Archive offline" });
      const menu = await menuOn(screen, archive, "Archive");
      expect(labels(menu)).toEqual([
        "Show in Pane",
        "Favourite",
        "Rename",
        "Manage Sources",
        "Remove Source",
      ]);
      await userEvent.keyboard("{Escape}");

      await archive.click();
      await userEvent.keyboard("{ArrowRight}");
      // A folder of an offline source keeps its row, and Favourite is the index's.
      const folder = screen.getByRole("treeitem", { name: "Old" });
      await expect.element(folder).toBeVisible();
      const ink = (name: string) =>
        getComputedStyle(screen.getByRole("treeitem", { name }).element()).color;
      await screen.getByRole("treeitem", { name: "Trash" }).click();
      await expect.poll(() => ink("Archive offline")).toBe("rgb(168, 168, 168)");
      await expect.poll(() => ink("Old")).toBe(ink("Archive offline"));
      expect(ink("Pictures")).not.toBe(ink("Old"));
      expect(labels(await menuOn(screen, folder, "Old"))).toEqual(["Show in Pane", "Favourite"]);
    },
    (cmd, args) =>
      cmd === "folder_children" && (args as { folderId: number }).folderId === 3
        ? [old]
        : undefined,
  );
});

test("Manage Sources opens Settings on Sources, and Remove Source opens it asking", async () => {
  const screen = await render(<Harness />);
  const source = screen.getByRole("treeitem", { name: "Pictures" });
  let menu = await menuOn(screen, source, "Pictures");
  await menu.getByRole("menuitem", { name: "Manage Sources" }).click();
  const dialog = screen.getByRole("dialog", { name: "Settings" });
  await expect.element(dialog.getByRole("region", { name: "Sources" })).toBeVisible();
  expect(dialog.getByRole("button", { name: "Cancel" }).elements()).toHaveLength(0);
  closeSettings();

  menu = await menuOn(screen, source, "Pictures");
  await menu.getByRole("menuitem", { name: "Remove Source" }).click();
  await expect.element(dialog.getByRole("button", { name: "Cancel" })).toHaveFocus();
  expect(dialog.getByRole("button", { name: "Remove Source" }).elements()).toHaveLength(1);
});

test("Rename makes the source's row a field: Escape and a blank keep the name, Enter and leaving rename", async () => {
  const screen = await render(<Harness />);
  const field = (name: string) => screen.getByRole("textbox", { name: `Rename ${name}` });
  const rename = async (name: string) => {
    const source = screen.getByRole("treeitem", { name });
    const menu = await menuOn(screen, source, name);
    await menu.getByRole("menuitem", { name: "Rename" }).click();
    await expect.element(field(name)).toHaveFocus();
  };
  await recording(async (calls) => {
    const renames = () => calls.filter(([cmd]) => cmd === "rename_source");

    await rename("Pictures");
    const input = field("Pictures").element() as HTMLInputElement;
    // The whole name is chosen, so typing replaces it.
    expect([input.selectionStart, input.selectionEnd]).toEqual([0, "Pictures".length]);
    await userEvent.keyboard("Holidays{Escape}");
    await expect.element(field("Pictures")).not.toBeInTheDocument();
    await expect.element(screen.getByRole("treeitem", { name: "Pictures" })).toHaveFocus();

    await rename("Pictures");
    await userEvent.keyboard("{Backspace}{Enter}");
    await expect.element(field("Pictures")).not.toBeInTheDocument();
    expect(renames()).toHaveLength(0);

    await rename("Pictures");
    await userEvent.keyboard("Holidays{Enter}");
    await expect.element(field("Pictures")).not.toBeInTheDocument();
    expect(renames()).toEqual([["rename_source", { id: 1, title: "Holidays" }]]);
    await expect.element(screen.getByRole("treeitem", { name: "Holidays" })).toBeVisible();

    await rename("Holidays");
    await userEvent.keyboard("Summer");
    await screen.getByRole("button", { name: "pyramid.jpg" }).click();
    await expect.element(field("Holidays")).not.toBeInTheDocument();
    expect(renames().at(-1)).toEqual(["rename_source", { id: 1, title: "Summer" }]);
    await expect.element(screen.getByRole("treeitem", { name: "Summer" })).toBeVisible();
  });
});

test("a folder's Rename says when the name is taken, holds Enter, and renames once it is mended", async () => {
  const screen = await render(<Harness />);
  await screen.getByRole("treeitem", { name: "Pictures" }).click();
  await userEvent.keyboard("{ArrowRight}");
  const trips = screen.getByRole("treeitem", { name: "Trips" });
  const menu = await menuOn(screen, trips, "Trips");
  await menu.getByRole("menuitem", { name: "Rename" }).click();
  const field = screen.getByRole("textbox", { name: "Rename Trips" });
  await expect.element(field).toHaveFocus();

  await userEvent.keyboard("people{Enter}");
  const taken = screen.getByText("Pictures already has a folder named people.");
  await expect.element(taken).toBeVisible();
  await expect.element(field).toHaveAttribute("aria-invalid", "true");
  await userEvent.keyboard("{Enter}");
  await expect.element(field).toHaveFocus();

  await userEvent.keyboard("{Control>}a{/Control}Journeys");
  await expect.element(field).toHaveAttribute("aria-invalid", "false");
  await userEvent.keyboard("{Enter}");
  await expect.element(screen.getByRole("treeitem", { name: "Journeys" })).toHaveFocus();
  expect(screen.getByText("Pictures already has a folder named people.").elements()).toHaveLength(
    0,
  );
});

test("leaving a folder's field while its name is taken keeps the name it had", async () => {
  const screen = await render(<Harness />);
  await screen.getByRole("treeitem", { name: "Pictures" }).click();
  await userEvent.keyboard("{ArrowRight}");
  const trips = screen.getByRole("treeitem", { name: "Trips" });
  const menu = await menuOn(screen, trips, "Trips");
  await menu.getByRole("menuitem", { name: "Rename" }).click();
  await userEvent.keyboard("People{Enter}");
  await expect
    .element(screen.getByText("Pictures already has a folder named People."))
    .toBeVisible();

  // Choosing Pictures to open it went there, so its own file is what is in the grid.
  await screen.getByRole("button", { name: "cover.jpg" }).click();
  await expect
    .element(screen.getByRole("textbox", { name: "Rename Trips" }))
    .not.toBeInTheDocument();
  await expect.element(screen.getByRole("treeitem", { name: "Trips" })).toBeVisible();
});
