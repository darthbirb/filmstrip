import { afterEach, beforeAll, beforeEach, expect, test } from "vitest";
import { render } from "vitest-browser-react";

import { failCommand, holdBack, makeOutside } from "../../dev/mock";
import { recording, theMock } from "../../dev/recording";
import type { Stayed } from "../../ipc/bindings/Stayed";
import {
  createFolder,
  folderChildren,
  folderItems,
  renameItem,
  trashItems,
  undoLast,
} from "../../ipc/commands";
import { getNews, setNews } from "../navigation/foot-slot";
import { loadIndex, resetIndex } from "../navigation/index-store";
import { deleteFiles } from "../pane/delete";
import { moveFiles, moveFolderTo, sendToNew, watchMoves } from "../pane/moves";
import { restoreFiles } from "../pane/restore";
import { afterCopied } from "../paste/copy";
import { ReportBanner } from "./ReportBanner";
import { getReport, showReport } from "./report-store";
import { redo, undo } from "./undo";

// Against the dev mock: Pictures (1) holds People (5) and Trips (4) › Cairo (6), which holds
// felucca.mp4, pyramid.jpg and sphinx.jpg.

const address = location.href;
const PEOPLE = { id: 5, title: "People" };
const CAIRO = { id: 6, name: "Cairo" };
const KHAN = { parent: { id: 1, title: "Pictures" }, name: "Khan" };

beforeAll(watchMoves);

beforeEach(async () => {
  while (await undoLast()) {}
  setNews(null);
  showReport(null);
  resetIndex();
  await loadIndex();
});

afterEach(() => {
  holdBack([]);
  showReport(null);
  history.replaceState(null, "", address);
});

async function idOf(diskName: string, folderId = 6) {
  const found = (await folderItems(folderId)).find((item) => item.diskName === diskName);
  if (!found) throw new Error(`there is no ${diskName}`);
  return found.id;
}
const pyramid = () => idOf("pyramid.jpg");
async function trashed() {
  const id = await pyramid();
  await trashItems([id], 0);
  return id;
}
/** Has the files go between drives from here on, as a job. */
const across = () => history.replaceState(null, "", "?across");

const outside: Stayed = {
  kind: "file",
  id: 0,
  name: "tram.jpg",
  at: { kind: "outside", dir: "C:\\Users\\Ana\\Downloads", into: 4 },
  reason: { kind: "inUse" },
};

// What each act does to leave a banner with Retry, and the command that Retry sends.
const ACTS: [string, string, () => Promise<unknown>][] = [
  ["files", "move_items", async () => moveFiles([await pyramid()], PEOPLE)],
  [
    "files between drives",
    "move_items",
    async () => {
      await moveFiles([await pyramid()], PEOPLE);
      across();
    },
  ],
  [
    "a folder",
    "move_folder",
    () => moveFolderTo(CAIRO, PEOPLE, { folderId: 4, path: ["Pictures", "Trips"] }),
  ],
  [
    "files from the Trash",
    "restore_items",
    async () => {
      const id = await trashed();
      const other = await idOf("sphinx.jpg");
      await renameItem(other, "pyramid.jpg");
      await restoreFiles([id]);
      await renameItem(other, "sphinx.jpg");
    },
  ],
  [
    "files into a new folder",
    "fill_new_folder",
    async () => sendToNew({ itemIds: [await pyramid()] }, KHAN),
  ],
  [
    "files between drives into a new folder",
    "fill_new_folder",
    async () => {
      await sendToNew({ itemIds: [await pyramid()] }, KHAN);
      across();
    },
  ],
  ["a folder into a new one", "fill_new_folder", () => sendToNew({ folder: CAIRO }, KHAN)],
  [
    "files from the Trash into a new folder",
    "fill_new_folder",
    async () => sendToNew({ restoring: [await trashed()] }, KHAN),
  ],
  [
    "a delete",
    "trash_items",
    async () => {
      const row = { ...outside, id: await pyramid(), name: "pyramid.jpg" };
      await recording(
        () => deleteFiles([row.id]),
        (cmd) =>
          cmd === "trash_items"
            ? { kind: "done", batch: null, report: { trashed: 0, refused: [row] } }
            : undefined,
      );
    },
  ],
  [
    "a copy",
    "drop_files",
    () =>
      afterCopied({
        ...{ jobId: 9, folderId: 4, to: "Trips", batch: null, whole: 1 },
        ...{ refused: [outside], cancelled: false, stopped: null },
      }),
  ],
  [
    "an undo",
    "undo_batch",
    async () => {
      const { batch } = await createFolder(1, "Khan");
      const report = { batch, filesBack: 0, foldersBack: 0, stayed: [outside], stopped: false };
      await recording(
        () => undo(batch.batchId),
        (cmd) => (cmd === "undo_batch" ? { kind: "done", report } : undefined),
      );
    },
  ],
  [
    "a redo",
    "redo_batch",
    async () => {
      holdBack([]);
      await createFolder(1, "Khan");
      await undoLast();
      const unmake = makeOutside(1, "Khan");
      await redo();
      unmake();
    },
  ],
];

test.each(ACTS)(
  "Retry on %s is sent once however often it is pressed, and its banner goes once it is",
  async (what, command, leave) => {
    holdBack(["pyramid.jpg", "Cairo"]);
    await leave();
    holdBack([]);
    const screen = await render(<ReportBanner />);
    const retry = screen.getByRole("button", { name: "Retry" });
    const real = theMock();
    const { promise: answered, resolve: answer } = Promise.withResolvers<void>();
    await recording(
      async (calls) => {
        const sent = () => calls.filter(([cmd]) => cmd === command).length;
        await retry.dblClick();
        await expect.poll(sent).toBe(1);
        await retry.click();
        answer();
        await expect.poll(() => getReport()).toBeNull();
        expect(sent()).toBe(1);
        // The queue's move holds its files until its end is heard.
        if (what.includes("between drives")) {
          await expect.poll(() => getNews(), { timeout: 5000 }).not.toBeNull();
        }
      },
      (cmd, args) => (cmd === command ? answered.then(() => real(cmd, args)) : undefined),
    );
  },
);

test("a Retry that could not be sent says why, keeps its banner and can be pressed again", async () => {
  holdBack(["Cairo"]);
  await sendToNew({ folder: CAIRO }, KHAN);
  holdBack([]);
  const screen = await render(<ReportBanner />);
  const retry = screen.getByRole("button", { name: "Retry" });
  failCommand("fill_new_folder", { kind: "busy" });
  try {
    await retry.click();
    await expect
      .poll(() => getNews())
      .toMatchObject({
        line: "Could not create Khan in Pictures. The index is busy. Try again in a moment.",
      });
    await expect.element(retry).toBeVisible();
  } finally {
    failCommand("fill_new_folder", null);
  }
  await retry.click();
  await expect.poll(() => getReport()).toBeNull();
  expect((await folderChildren(1)).map(({ title }) => title)).toEqual(["Khan", "People", "Trips"]);
});
