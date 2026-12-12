import { beforeAll, beforeEach, expect, onTestFinished, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-react";

import { recording, theMock } from "../dev/recording";
import {
  createFolder,
  deleteFolder,
  destinationKeys,
  folderItems,
  indexProgress,
  removeDestinationKey,
  renameItem,
  setDestinationKey,
  undoLast,
} from "../ipc/commands";
import { Grid } from "./grid/Grid";
import { clearChecked, getSelection } from "./grid/selection";
import { useDestinationKeys } from "./keys";
import { Foot } from "./navigation/Foot";
import { getNews, setNews } from "./navigation/foot-slot";
import { loadIndex, refreshIndex, resetIndex } from "./navigation/index-store";
import { watchMoves } from "./pane/move-picker";
import { addToPane, getPaneItem, getPaneSet, showInPane } from "./pane/pane-store";
import { type Place, setPlace } from "./place";
import { getReport, showReport } from "./undo/report-store";

// Against the dev mock: Pictures (1) holds People (5, empty) and Trips (4), and Trips holds Cairo
// (6), whose files are felucca.mp4, pyramid.jpg and sphinx.jpg, in that order. Incoming (2) is
// the one sorting source, holding DSC_0001.jpg, DSC_0002.jpg and clip.mp4.

const CAIRO: Place = {
  kind: "folder",
  sourceId: 1,
  path: [
    { id: 1, title: "Pictures" },
    { id: 4, title: "Trips" },
    { id: 6, title: "Cairo" },
  ],
};

beforeAll(async () => {
  await watchMoves();
});

beforeEach(async () => {
  while (await undoLast()) {}
  for (const one of await destinationKeys()) await removeDestinationKey(one.key);
  await setDestinationKey("1", 5);
  await setDestinationKey("2", 6);
  setNews(null);
  showReport(null);
  resetIndex();
  await loadIndex();
  setPlace(CAIRO);
  clearChecked();
  showInPane(null);
});

function Keys() {
  useDestinationKeys();
  return null;
}

async function renderIt() {
  await page.viewport(1200, 800);
  await render(
    <>
      <Keys />
      <div style={{ width: 900, height: 500 }}>
        <Grid mode="uniform" />
      </div>
      <div style={{ width: 280 }}>
        <Foot />
      </div>
    </>,
  );
  await expect.element(page.getByRole("button", { name: "sphinx.jpg" })).toBeVisible();
}

const idOf = async (name: string) =>
  (await folderItems(6)).find((row) => row.diskName === name)?.id ?? -1;
const moved = (calls: [string, unknown][]) => calls.find(([cmd]) => cmd === "move_items")?.[1];

test("a key moves what is checked to its folder, and says so as Move to… would", async () => {
  await renderIt();
  const ids = [await idOf("felucca.mp4"), await idOf("sphinx.jpg")];
  await userEvent.click(page.getByRole("checkbox", { name: "Select felucca.mp4" }));
  await userEvent.click(page.getByRole("checkbox", { name: "Select sphinx.jpg" }));
  await recording(async (calls) => {
    await userEvent.keyboard("1");
    await expect.poll(() => moved(calls)).toEqual({ itemIds: ids, folderId: 5 });
  });
  await expect.element(page.getByText("Moved 2 files to People.")).toBeVisible();
  await expect.poll(() => getSelection().ids).toEqual([]);
});

test("with nothing checked it moves the pane's file, and the pane moves on to the next", async () => {
  await renderIt();
  const [pyramid, sphinx] = [await idOf("pyramid.jpg"), await idOf("sphinx.jpg")];
  showInPane(pyramid, CAIRO);
  await recording(async (calls) => {
    await userEvent.keyboard("1");
    await expect.poll(() => moved(calls)).toEqual({ itemIds: [pyramid], folderId: 5 });
  });
  await expect.poll(getPaneItem).toBe(sphinx);
  await expect.element(page.getByText("Moved pyramid.jpg to People.")).toBeVisible();
});

test("a second press before the first move lands moves nothing more", async () => {
  await renderIt();
  const [pyramid, sphinx] = [await idOf("pyramid.jpg"), await idOf("sphinx.jpg")];
  showInPane(pyramid, CAIRO);
  const real = theMock();
  let release = () => {};
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await recording(
    async (calls) => {
      await userEvent.keyboard("1");
      await expect.poll(() => moved(calls)).toEqual({ itemIds: [pyramid], folderId: 5 });
      await userEvent.keyboard("1");
      release();
      await expect.element(page.getByText("Moved pyramid.jpg to People.")).toBeVisible();
      expect(calls.filter(([cmd]) => cmd === "move_items")).toHaveLength(1);
    },
    (cmd, args) => (cmd === "move_items" ? held.then(() => real(cmd, args)) : undefined),
  );
  await expect.poll(getPaneItem).toBe(sphinx);
});

test("a key held down moves the pane's file once, not the files that take its place", async () => {
  await renderIt();
  const [pyramid, sphinx] = [await idOf("pyramid.jpg"), await idOf("sphinx.jpg")];
  showInPane(pyramid, CAIRO);
  await userEvent.keyboard("{1>}");
  await expect.element(page.getByText("Moved pyramid.jpg to People.")).toBeVisible();
  await expect.poll(getPaneItem).toBe(sphinx);
  await recording(async (calls) => {
    for (let n = 0; n < 3; n += 1) {
      const again = { key: "1", code: "Digit1", repeat: true, bubbles: true, cancelable: true };
      document.body.dispatchEvent(new KeyboardEvent("keydown", again));
    }
    await userEvent.keyboard("{/1}");
    await userEvent.keyboard("2");
    await expect.element(page.getByText("Already in Cairo.")).toBeVisible();
    expect(moved(calls)).toBeUndefined();
  });
  expect((await folderItems(5)).map((row) => row.id)).toEqual([pyramid]);
});

test("a checked set holding the pane's file moves the pane past the last of them", async () => {
  await renderIt();
  const [pyramid, sphinx] = [await idOf("pyramid.jpg"), await idOf("sphinx.jpg")];
  showInPane(pyramid, CAIRO);
  await userEvent.click(page.getByRole("checkbox", { name: "Select felucca.mp4" }));
  await userEvent.click(page.getByRole("checkbox", { name: "Select pyramid.jpg" }));
  await userEvent.keyboard("1");

  await expect.element(page.getByText("Moved 2 files to People.")).toBeVisible();
  await expect.poll(getPaneItem).toBe(sphinx);
});

test("a checked set ending the place with the pane's file gives the pane the one before", async () => {
  await renderIt();
  const [pyramid, sphinx] = [await idOf("pyramid.jpg"), await idOf("sphinx.jpg")];
  showInPane(sphinx, CAIRO);
  await userEvent.click(page.getByRole("checkbox", { name: "Select felucca.mp4" }));
  await userEvent.click(page.getByRole("checkbox", { name: "Select sphinx.jpg" }));
  await userEvent.keyboard("1");

  await expect.element(page.getByText("Moved 2 files to People.")).toBeVisible();
  await expect.poll(getPaneItem).toBe(pyramid);
});

test("with the pane on the first of a checked set, the pane goes past the last, not the next", async () => {
  await renderIt();
  const [felucca, sphinx] = [await idOf("felucca.mp4"), await idOf("sphinx.jpg")];
  showInPane(felucca, CAIRO);
  await userEvent.click(page.getByRole("checkbox", { name: "Select felucca.mp4" }));
  await userEvent.click(page.getByRole("checkbox", { name: "Select pyramid.jpg" }));
  await userEvent.keyboard("1");

  await expect.element(page.getByText("Moved 2 files to People.")).toBeVisible();
  await expect.poll(getPaneItem).toBe(sphinx);
});

test("a move of the pane's file that runs as a job between drives moves the pane on too", async () => {
  await renderIt();
  const [pyramid, sphinx] = [await idOf("pyramid.jpg"), await idOf("sphinx.jpg")];
  showInPane(pyramid, CAIRO);
  const before = location.href;
  history.replaceState(null, "", "?across");
  try {
    await userEvent.keyboard("1");
    await expect.poll(getPaneItem).toBe(sphinx);
  } finally {
    history.replaceState(null, "", before);
  }
  await expect.poll(async () => (await indexProgress()).moves, { timeout: 5000 }).toEqual([]);
  expect((await folderItems(5)).map((row) => row.id)).toEqual([pyramid]);
});

test("a second press while a move between drives sends the same files starts no second job", async () => {
  await renderIt();
  const ids = [await idOf("felucca.mp4"), await idOf("pyramid.jpg")];
  await userEvent.click(page.getByRole("checkbox", { name: "Select felucca.mp4" }));
  await userEvent.click(page.getByRole("checkbox", { name: "Select pyramid.jpg" }));
  const before = location.href;
  history.replaceState(null, "", "?across");
  try {
    await recording(async (calls) => {
      await userEvent.keyboard("1");
      await expect.poll(() => moved(calls)).toEqual({ itemIds: ids, folderId: 5 });
      await expect.poll(async () => (await indexProgress()).moves).not.toEqual([]);
      await userEvent.keyboard("1");
      await expect.poll(async () => (await indexProgress()).moves, { timeout: 5000 }).toEqual([]);
      expect(calls.filter(([cmd]) => cmd === "move_items")).toHaveLength(1);
    });
  } finally {
    history.replaceState(null, "", before);
  }
  expect((await folderItems(5)).map((row) => row.id).sort()).toEqual([...ids].sort());
});

test("with a set in the pane and nothing checked a key moves nothing, and says why", async () => {
  await renderIt();
  const [pyramid, sphinx] = [await idOf("pyramid.jpg"), await idOf("sphinx.jpg")];
  showInPane(pyramid, CAIRO);
  addToPane([sphinx], CAIRO);
  await recording(async (calls) => {
    await userEvent.keyboard("1");
    await expect.element(page.getByText("The pane shows 2 files.")).toBeVisible();
    await expect.element(page.getByText("Check the ones to move to People.")).toBeVisible();
    expect(moved(calls)).toBeUndefined();
  });
  expect(getPaneSet()).toEqual([pyramid, sphinx]);
});

test("with a set in the pane a key still moves what is checked", async () => {
  await renderIt();
  const [pyramid, sphinx, felucca] = [
    await idOf("pyramid.jpg"),
    await idOf("sphinx.jpg"),
    await idOf("felucca.mp4"),
  ];
  showInPane(pyramid, CAIRO);
  addToPane([sphinx], CAIRO);
  await userEvent.click(page.getByRole("checkbox", { name: "Select felucca.mp4" }));
  await recording(async (calls) => {
    await userEvent.keyboard("1");
    await expect.poll(() => moved(calls)).toEqual({ itemIds: [felucca], folderId: 5 });
  });
  expect(getPaneSet()).toEqual([pyramid, sphinx]);
});

test("the number pad's digits are the same keys", async () => {
  await renderIt();
  showInPane(await idOf("sphinx.jpg"), CAIRO);
  await recording(async (calls) => {
    window.dispatchEvent(
      new KeyboardEvent("keydown", { key: "1", code: "Numpad1", bubbles: true }),
    );
    await expect.poll(() => moved(calls)).toBeDefined();
  });
});

test("a key for the folder the files are in moves nothing and says so", async () => {
  await renderIt();
  showInPane(await idOf("sphinx.jpg"), CAIRO);
  await recording(async (calls) => {
    await userEvent.keyboard("2");
    await expect.element(page.getByText("Already in Cairo.")).toBeVisible();
    expect(moved(calls)).toBeUndefined();
  });
});

test("a free key does nothing and says nothing", async () => {
  await renderIt();
  showInPane(await idOf("sphinx.jpg"), CAIRO);
  await recording(async (calls) => {
    await userEvent.keyboard("7");
    expect(moved(calls)).toBeUndefined();
  });
  expect(getNews()).toBeNull();
});

test("a key whose folder has gone moves nothing, and says which key and where it was", async () => {
  await setDestinationKey("4", 5);
  await deleteFolder(5, null);
  await refreshIndex();
  await renderIt();
  showInPane(await idOf("sphinx.jpg"), CAIRO);
  await userEvent.keyboard("4");
  await expect.element(page.getByText("Key 4 has no folder.")).toBeVisible();
  await expect.element(page.getByText("People has gone from Pictures.")).toBeVisible();
});

test("a key on a sorting source's own folder names it the Sorting Box, as Move to… does", async () => {
  await setDestinationKey("3", 2);
  await renameItem(await idOf("felucca.mp4"), "DSC_0001.jpg");
  await refreshIndex();
  await renderIt();
  await userEvent.click(page.getByRole("checkbox", { name: "Select DSC_0001.jpg" }));
  await userEvent.click(page.getByRole("checkbox", { name: "Select sphinx.jpg" }));
  await userEvent.keyboard("3");
  await expect.poll(() => getReport()?.sentence).toBe("1 of 2 files moved to Sorting Box");

  showReport(null);
  clearChecked();
  const [held] = await folderItems(2);
  showInPane(held?.id ?? -1, { kind: "sorting" });
  await userEvent.keyboard("3");
  await expect.element(page.getByText("Already in Sorting Box.")).toBeVisible();
});

test("a key on a gone folder in a sorting source says it has gone from the Sorting Box", async () => {
  const { folderId } = await createFolder(2, "Day 2");
  await setDestinationKey("3", folderId);
  await deleteFolder(folderId, null);
  await refreshIndex();
  await renderIt();
  showInPane(await idOf("sphinx.jpg"), CAIRO);
  await userEvent.keyboard("3");
  await expect.element(page.getByText("Day 2 has gone from Sorting Box.")).toBeVisible();
});

test("a key does nothing while an auto popover is open, with the focus outside it", async () => {
  await renderIt();
  showInPane(await idOf("sphinx.jpg"), CAIRO);
  const auto = document.createElement("div");
  auto.popover = "auto";
  document.body.append(auto);
  onTestFinished(() => auto.remove());
  await recording(async (calls) => {
    auto.showPopover();
    expect(auto.contains(document.activeElement)).toBe(false);
    await userEvent.keyboard("1");
    expect(moved(calls)).toBeUndefined();
  });
});

test("a key does nothing in a field, or in the Trash", async () => {
  await renderIt();
  showInPane(await idOf("sphinx.jpg"), CAIRO);
  await recording(async (calls) => {
    const field = document.createElement("input");
    document.body.append(field);
    field.focus();
    await userEvent.keyboard("1");
    field.remove();
    setPlace({ kind: "trash" });
    await userEvent.keyboard("1");
    expect(moved(calls)).toBeUndefined();
  });
});
