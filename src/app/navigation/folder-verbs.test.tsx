import { beforeEach, expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-react";
import { heldBy } from "../../dev/menu-facts";
import { makeOutside, refuseRecycling, resetBin } from "../../dev/mock";
import { recording } from "../../dev/recording";
import type { ItemsTrashed } from "../../ipc/bindings/ItemsTrashed";
import type { Stayed } from "../../ipc/bindings/Stayed";
import type { Undoing } from "../../ipc/bindings/Undoing";
import {
  createFolder,
  folderChildren,
  folderItems,
  listSources,
  renameFolder,
  renameItem,
  trashItems,
  undoLast,
} from "../../ipc/commands";
import { deleteFiles } from "../pane/delete";
import { MovePickerHost } from "../pane/move-picker";
import { getPlace, type Place, setPlace } from "../place";
import { getPreferences, updatePreferences } from "../preferences";
import { ReportBanner } from "../undo/ReportBanner";
import { getReport, showReport } from "../undo/report-store";
import { redo } from "../undo/undo";
import { DeleteQuestion, resetDeleteQuestion } from "./delete-folder";
import { Foot } from "./Foot";
import { setNews } from "./foot-slot";
import { loadIndex, resetIndex } from "./index-store";
import { Navigation } from "./Navigation";
import { openFolders } from "./open-folders";

// Against the dev mock: Pictures holds People, empty, and Trips, which holds Cairo's three files
// and two of its own; Incoming is the sorting source.

const PICTURES: Place = { kind: "folder", sourceId: 1, path: [{ id: 1, title: "Pictures" }] };

function Harness() {
  return (
    <div style={{ display: "flex", width: 1000, height: 700 }}>
      <nav style={{ display: "flex", flexDirection: "column", width: 280 }}>
        <div style={{ flex: 1 }}>
          <Navigation />
        </div>
        <Foot />
      </nav>
      <main style={{ flex: 1 }}>
        <DeleteQuestion />
        <ReportBanner />
      </main>
      <MovePickerHost />
    </div>
  );
}

type Screen = Awaited<ReturnType<typeof render>>;

async function choose(screen: Screen, row: string, name: string, verb: string) {
  await screen.getByRole("treeitem", { name: row }).click({ button: "right" });
  const menu = screen.getByRole("menu", { name });
  await expect.element(menu).toBeVisible();
  await menu.getByRole("menuitem", { name: verb }).click();
}

/** Opens Pictures in the tree, so its folders' rows are there to right-click. */
async function openPictures(screen: Screen) {
  await screen.getByRole("treeitem", { name: "Pictures" }).click();
  await userEvent.keyboard("{ArrowRight}");
  await expect.element(screen.getByRole("treeitem", { name: "Trips" })).toBeVisible();
}

const titles = async (folderId: number) =>
  (await folderChildren(folderId)).map((folder) => folder.title);

beforeEach(async () => {
  resetBin();
  while (await undoLast()) {}
  setNews(null);
  showReport(null);
  resetDeleteQuestion();
  updatePreferences({ deleteInto: undefined });
  setPlace(PICTURES);
  resetIndex();
  await loadIndex();
  await page.viewport(1100, 760);
});

test("New Subfolder lands a row in its place, already in its field, and Enter makes it", async () => {
  const screen = await render(<Harness />);
  await openPictures(screen);
  await choose(screen, "Trips", "Trips", "New Subfolder");

  const field = screen.getByRole("textbox", { name: "Folder Name" });
  await expect.element(field).toHaveFocus();
  const input = field.element() as HTMLInputElement;
  expect([input.value, input.selectionStart, input.selectionEnd]).toEqual(["New folder", 0, 10]);
  // In its place in the order: after Cairo, one level in.
  const rows = screen.getByRole("treeitem").elements();
  const at = rows.findIndex((row) => row.contains(input));
  expect(rows[at - 1]?.getAttribute("aria-label")).toBe("Cairo");
  expect(rows[at]?.getAttribute("aria-level")).toBe("3");

  await userEvent.keyboard("Egypt{Enter}");
  await expect.element(screen.getByRole("treeitem", { name: "Egypt" })).toBeVisible();
  await expect.element(screen.getByText("Created Egypt in Trips.")).toBeVisible();
  expect(await titles(4)).toEqual(["Cairo", "Egypt"]);
});

test("F2 on a folder's row puts its name in a field, and on the Sorting Box does nothing", async () => {
  const screen = await render(<Harness />);
  await openPictures(screen);
  await userEvent.keyboard("{ArrowDown}{ArrowDown}");
  await expect.element(screen.getByRole("treeitem", { name: "Trips" })).toHaveFocus();
  await userEvent.keyboard("{F2}");
  await expect.element(screen.getByRole("textbox", { name: "Rename Trips" })).toHaveFocus();
  await userEvent.keyboard("{Escape}");

  const sorting = screen.getByRole("treeitem", { name: /^Sorting Box/ });
  (sorting.element() as HTMLElement).focus();
  await userEvent.keyboard("{F2}");
  expect(screen.getByRole("textbox").query()).toBeNull();
});

test("Escape leaves nothing, and a name already there is said under the row", async () => {
  const screen = await render(<Harness />);
  await openPictures(screen);
  await choose(screen, "Trips", "Trips", "New Subfolder");
  const field = screen.getByRole("textbox", { name: "Folder Name" });
  await userEvent.keyboard("{Escape}");
  await expect.element(field).not.toBeInTheDocument();
  await expect.element(screen.getByRole("treeitem", { name: "Trips" })).toHaveFocus();
  expect(await titles(4)).toEqual(["Cairo"]);

  await choose(screen, "Trips", "Trips", "New Subfolder");
  await userEvent.keyboard("cairo{Enter}");
  await expect.element(screen.getByText("Trips already has a folder named cairo.")).toBeVisible();
  expect(await titles(4)).toEqual(["Cairo"]);
});

test("a name Windows keeps for itself is said under the row, for a new folder and in a rename", async () => {
  const screen = await render(<Harness />);
  await openPictures(screen);
  const line = screen.getByText("Windows keeps the name NUL.txt for itself.");
  await choose(screen, "Trips", "Trips", "New Subfolder");
  await userEvent.keyboard("NUL.txt{Enter}");
  await expect.element(line).toBeVisible();
  await userEvent.keyboard("{Escape}");
  await expect.element(line).not.toBeInTheDocument();

  await choose(screen, "Trips", "Trips", "Rename");
  await userEvent.keyboard("NUL.txt{Enter}");
  await expect.element(line).toBeVisible();
  await userEvent.keyboard("{Escape}");
  expect(await titles(4)).toEqual(["Cairo"]);
});

test("a folder that already has a name Windows keeps for itself keeps it, and an Undo gives it back", async () => {
  const takeAway = makeOutside(4, "aux.2019");
  try {
    const aux = (await folderChildren(4)).find((folder) => folder.title === "aux.2019")?.id ?? 0;
    expect(await renameFolder(aux, "aux.2019")).toBeNull();
    await renameFolder(aux, "Old");
    await expect(renameFolder(aux, "aux.2019")).rejects.toMatchObject({
      reason: { kind: "reservedName", name: "aux.2019" },
    });
    await undoLast();
    expect(await titles(4)).toEqual(["aux.2019", "Cairo"]);
  } finally {
    takeAway();
  }
});

test("New Subfolder opens a shut folder, and on a source's row makes one at its top level", async () => {
  const screen = await render(<Harness />);
  await openPictures(screen);
  await choose(screen, "People", "People", "New Subfolder");
  await expect
    .element(screen.getByRole("treeitem", { name: "People" }))
    .toHaveAttribute("aria-expanded", "true");
  await userEvent.keyboard("Family{Enter}");
  await expect.element(screen.getByRole("treeitem", { name: "Family" })).toBeVisible();

  await choose(screen, "Pictures", "Pictures", "New Subfolder");
  await userEvent.keyboard("{Enter}");
  await expect.element(screen.getByText("Created New folder in Pictures.")).toBeVisible();
  expect(await titles(1)).toEqual(["New folder", "People", "Trips"]);
});

const where = () => {
  const place = getPlace();
  return place?.kind === "folder" ? place.path.map((crumb) => crumb.title).join("/") : null;
};

test("Move to… on a folder cannot pick its own branch, and moves it with what it holds", async () => {
  const screen = await render(<Harness />);
  await openPictures(screen);
  await choose(screen, "Trips", "Trips", "Move to…");
  const picker = screen.getByRole("dialog", { name: "Move to" });
  await expect.element(picker).toBeVisible();
  const option = (name: string) => picker.getByRole("option", { name, exact: true });
  // The current row says so, and a filtered one names its parent.
  await expect.element(option("Pictures current")).toHaveAttribute("aria-disabled", "true");
  await expect.element(option("Trips")).toHaveAttribute("aria-disabled", "true");
  await picker.getByRole("combobox").fill("cai");
  await expect.element(option("Cairo Trips")).toHaveAttribute("aria-disabled", "true");

  await picker.getByRole("combobox").fill("peo");
  await userEvent.keyboard("{Enter}");
  await expect.element(screen.getByText("Moved Trips to People.")).toBeVisible();
  expect(await titles(5)).toEqual(["Trips"]);
});

test("a folder moved while you stand in it takes you with it, the tree opened down to it", async () => {
  setPlace({
    kind: "folder",
    sourceId: 1,
    path: [
      { id: 1, title: "Pictures" },
      { id: 4, title: "Trips" },
      { id: 6, title: "Cairo" },
    ],
  });
  openFolders([1, 4]);
  const screen = await render(<Harness />);
  await choose(screen, "Trips", "Trips", "Move to…");
  await screen.getByRole("dialog", { name: "Move to" }).getByRole("combobox").fill("peo");
  await userEvent.keyboard("{Enter}");

  await expect.poll(where).toBe("Pictures/People/Trips/Cairo");
  const cairo = screen.getByRole("treeitem", { name: "Cairo" });
  await expect.element(cairo).toHaveAttribute("aria-selected", "true");
});

test("a folder whose name is taken where it was going stays, and says so in the banner", async () => {
  await createFolder(1, "Cairo");
  resetIndex();
  await loadIndex();
  openFolders([1, 4]);
  const screen = await render(<Harness />);
  await screen.getByRole("treeitem", { name: "Cairo" }).nth(1).click({ button: "right" });
  await screen.getByRole("menuitem", { name: "Move to…" }).click();
  await screen.getByRole("dialog", { name: "Move to" }).getByRole("combobox").fill("pict");
  await userEvent.keyboard("{Enter}");

  await expect.element(screen.getByText("Cairo could not go to Pictures")).toBeVisible();
  await expect.element(screen.getByText("Not Moved")).toBeVisible();
  await expect.element(screen.getByText("Name taken in Pictures")).toBeVisible();
  expect(await titles(4)).toEqual(["Cairo"]);
});

test("an empty folder goes without asking, and Undo brings it back", async () => {
  const screen = await render(<Harness />);
  await openPictures(screen);
  await choose(screen, "People", "People", "Delete");
  await expect.element(screen.getByText("Deleted People.")).toBeVisible();
  expect(await titles(1)).toEqual(["Trips"]);

  await screen.getByRole("button", { name: "Undo" }).click();
  await expect.element(screen.getByText("People is back in Pictures.")).toBeVisible();
  expect(await titles(1)).toEqual(["People", "Trips"]);
});

test("a folder with files asks where they go, and × answers none", async () => {
  const screen = await render(<Harness />);
  await openPictures(screen);
  await choose(screen, "Trips", "Trips", "Delete");
  const question = screen.getByRole("region", {
    name: "Trips holds 5 files. Where should they go?",
  });
  await expect.element(question).toHaveFocus();
  await expect
    .element(question.getByRole("button", { name: "Move Files to Sorting Box" }))
    .toBeVisible();
  await expect.element(question.getByRole("button", { name: "Delete Files Too" })).toBeVisible();
  await expect
    .element(question.getByRole("checkbox", { name: "Move Without Asking Next Time" }))
    .not.toBeChecked();

  await question.getByRole("button", { name: "Cancel" }).click();
  await expect.element(question).not.toBeInTheDocument();
  await expect.element(screen.getByRole("treeitem", { name: "Trips" })).toHaveFocus();
  expect(await titles(1)).toEqual(["People", "Trips"]);
});

test("with several sorting sources each answer is the Sorting Box, its source's name after it", async () => {
  const every = await listSources();
  const incoming = every.find((source) => source.kind === "sorting");
  if (!incoming) throw new Error("the mock has no sorting source");
  const cards = { ...incoming, id: 9, title: "Cards", root: "E:\\Cards", rootFolderId: 99 };
  await recording(
    async () => {
      resetIndex();
      await loadIndex();
      const screen = await render(<Harness />);
      await openPictures(screen);
      await choose(screen, "Trips", "Trips", "Delete");
      const question = screen.getByRole("region", {
        name: "Trips holds 5 files. Where should they go?",
      });
      for (const name of ["Incoming", "Cards"]) {
        await expect
          .element(question.getByRole("button", { name: `Move Files to Sorting Box ${name}` }))
          .toBeVisible();
      }
    },
    (cmd) => (cmd === "list_sources" ? [...every, cards] : undefined),
  );
});

test("moving its files to the sorting source deletes it, and the box keeps that answer", async () => {
  const screen = await render(<Harness />);
  await openPictures(screen);
  await choose(screen, "Trips", "Trips", "Delete");
  await screen.getByRole("checkbox", { name: "Move Without Asking Next Time" }).click();
  await screen.getByRole("button", { name: "Move Files to Sorting Box" }).click();

  await expect
    .element(screen.getByText("Deleted Trips. Its 5 files are in Sorting Box."))
    .toBeVisible();
  expect(await titles(1)).toEqual(["People"]);
  expect(await titles(2)).toEqual(["Cairo"]);
  expect(getPreferences().deleteInto).toBe(2);

  await screen.getByRole("button", { name: "Undo" }).click();
  await expect
    .element(screen.getByText("Trips and its 5 files are back in Pictures."))
    .toBeVisible();

  // Kept as the default, the next delete moves there without asking.
  await choose(screen, "Trips", "Trips", "Delete");
  await expect
    .element(screen.getByText("Deleted Trips. Its 5 files are in Sorting Box."))
    .toBeVisible();
  expect(
    screen.getByRole("region", { name: "Trips holds 5 files. Where should they go?" }).elements(),
  ).toHaveLength(0);
});

test("with no sorting source the Trash is the only answer, and there is no box", async () => {
  const libraries = (await listSources()).filter((source) => source.kind === "library");
  await recording(
    async () => {
      resetIndex();
      await loadIndex();
      const screen = await render(<Harness />);
      await openPictures(screen);
      await choose(screen, "Trips", "Trips", "Delete");
      const question = screen.getByRole("region", {
        name: "Trips holds 5 files. Delete them too?",
      });
      await expect.element(question).toBeVisible();
      expect(question.getByRole("checkbox").elements()).toHaveLength(0);
      expect(question.getByRole("button", { name: /Move Files/ }).elements()).toHaveLength(0);
      await question.getByRole("button", { name: "Delete Files Too" }).click();
      await expect.element(screen.getByText("Deleted Trips and its 5 files.")).toBeVisible();
    },
    (cmd) => (cmd === "list_sources" ? libraries : undefined),
  );
});

test("a folder deleted while you stand in it leaves you in its parent", async () => {
  setPlace({
    kind: "folder",
    sourceId: 1,
    path: [
      { id: 1, title: "Pictures" },
      { id: 4, title: "Trips" },
      { id: 6, title: "Cairo" },
    ],
  });
  openFolders([1, 4]);
  const screen = await render(<Harness />);
  await choose(screen, "Cairo", "Cairo", "Delete");
  await screen.getByRole("button", { name: "Delete Files Too" }).click();
  await expect.poll(where).toBe("Pictures/Trips");
  // Cairo went with its three files, so Trips holds only its own.
  await expect
    .element(screen.getByRole("treeitem", { name: "Trips" }))
    .toHaveAttribute("aria-selected", "true");
  await expect.poll(() => heldBy("Trips")).toMatch(/^2 files/);
});

test("a folder whose files could not all go stays, and the banner says where the rest are", async () => {
  const [first] = await folderItems(2);
  if (!first) throw new Error("the mock's sorting source is empty");
  await renameItem(first.id, "hotel.jpg");
  const screen = await render(<Harness />);
  await openPictures(screen);
  await choose(screen, "Trips", "Trips", "Delete");
  await screen.getByRole("button", { name: "Move Files to Sorting Box" }).click();

  await expect
    .element(
      screen.getByText("4 of Trips’ 5 files are in Sorting Box. Trips could not be deleted."),
    )
    .toBeVisible();
  await expect
    .element(screen.getByText("Moved 4 of Trips’ 5 files to Sorting Box. 1 stayed in Trips."))
    .toBeVisible();
  await expect.element(screen.getByText("Still in Trips")).toBeVisible();
  await expect.element(screen.getByText("Name taken in Sorting Box")).toBeVisible();
  expect(await titles(1)).toEqual(["People", "Trips"]);

  await screen.getByRole("button", { name: "Undo" }).click();
  await expect.element(screen.getByText("4 files are back in Trips.")).toBeVisible();
});

/** Deletes a folder from the tree, which asks nothing, and has the banner about it go as well. */
async function goesWithBanner(screen: Screen, banner: string, row: string, name: string) {
  await expect.element(screen.getByText(banner)).toBeVisible();
  await choose(screen, row, name, "Delete");
  await expect.element(screen.getByText(new RegExp(`^Deleted ${name}\\.`))).toBeVisible();
  expect(getReport()).toBeNull();
}

test("deleting a folder a Redo could not take away puts the Redo's banner away", async () => {
  const inCairo = (await folderItems(6)).map((row) => row.id);
  await trashItems(inCairo, 0);
  openFolders([1, 4]);
  const stayed: Stayed = {
    kind: "folder",
    id: 6,
    name: "Cairo",
    at: { kind: "folder", folderId: 4, path: ["Pictures", "Trips"] },
    reason: { kind: "inUse" },
  };
  const act = { kind: "deleteFolder", name: "Cairo", parent: "Trips", into: null } as const;
  const batch = { batchId: "r1", act, files: 3, folders: 1 };
  const report = { batch, filesBack: 3, foldersBack: 0, stayed: [stayed], stopped: false };
  const redone: Undoing = { kind: "done", report };
  const screen = await render(<Harness />);
  await recording(
    () => redo(),
    (cmd) => (cmd === "redo_last" ? redone : undefined),
  );
  const banner = "Cairo could not be deleted. Its 3 files are in the Trash.";
  await goesWithBanner(screen, banner, "Cairo", "Cairo");
});

test("deleting a folder that could not move puts the move's banner away", async () => {
  const screen = await render(<Harness />);
  await openPictures(screen);
  await recording(
    async () => {
      await choose(screen, "People", "People", "Move to…");
      await screen.getByRole("dialog", { name: "Move to" }).getByRole("combobox").fill("tri");
      await userEvent.keyboard("{Enter}");
      await expect.poll(getReport).not.toBeNull();
    },
    (cmd) =>
      cmd === "move_folder"
        ? Promise.reject({ kind: "refused", reason: { kind: "inUse" } })
        : undefined,
  );
  await goesWithBanner(screen, "People could not go to Trips", "People", "People");
});

test("deleting a folder into the Sorting Box puts away the banner listing a file in it", async () => {
  const pyramid = (await folderItems(6)).find((row) => row.diskName === "pyramid.jpg");
  if (!pyramid) throw new Error("the mock has no pyramid.jpg in Cairo");
  const stayed: Stayed = {
    kind: "file",
    id: pyramid.id,
    name: pyramid.diskName,
    at: { kind: "folder", folderId: 6, path: ["Pictures", "Trips", "Cairo"] },
    reason: { kind: "inUse" },
  };
  const sent: ItemsTrashed = {
    kind: "done",
    batch: null,
    report: { trashed: 0, refused: [stayed] },
  };
  updatePreferences({ deleteInto: 2 });
  openFolders([1, 4]);
  const screen = await render(<Harness />);
  await recording(
    () => deleteFiles([pyramid.id]),
    (cmd) => (cmd === "trash_items" ? sent : undefined),
  );
  const banner = "pyramid.jpg could not go to the Recycle Bin";
  await goesWithBanner(screen, banner, "Cairo", "Cairo");
});

test("deleting a folder into the Sorting Box puts away the banner of one kept inside it", async () => {
  const pyramid = (await folderItems(6)).find((row) => row.diskName === "pyramid.jpg");
  if (!pyramid) throw new Error("the mock has no pyramid.jpg in Cairo");
  refuseRecycling([pyramid.id]);
  openFolders([1, 4]);
  const screen = await render(<Harness />);
  await choose(screen, "Cairo", "Cairo", "Delete");
  await screen.getByRole("button", { name: "Delete Files Too" }).click();
  await expect.element(screen.getByText(/\. Cairo could not be deleted\.$/)).toBeVisible();
  refuseRecycling([]);

  updatePreferences({ deleteInto: 2 });
  const sentence = getReport()?.sentence ?? "";
  await goesWithBanner(screen, sentence, "Trips", "Trips");
});
