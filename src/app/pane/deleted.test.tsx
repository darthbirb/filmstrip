import { emit } from "@tauri-apps/api/event";
import { beforeAll, beforeEach, expect, test } from "vitest";
import { render } from "vitest-browser-react";

import { recording } from "../../dev/recording";
import type { AskedFolder } from "../../ipc/bindings/AskedFolder";
import type { Batch } from "../../ipc/bindings/Batch";
import type { Deleted } from "../../ipc/bindings/Deleted";
import type { Progress } from "../../ipc/bindings/Progress";
import type { Reason } from "../../ipc/bindings/Reason";
import type { Stayed } from "../../ipc/bindings/Stayed";
import { folderFileCount, listSources } from "../../ipc/commands";
import { afterDeleted } from "../deleted";
import { DeleteQuestion, deleteFolderAsking } from "../navigation/delete-folder";
import { Foot } from "../navigation/Foot";
import { getNews, setNews } from "../navigation/foot-slot";
import { watchWork } from "../navigation/work-store";
import { updatePreferences } from "../preferences";
import { getEmptying, startEmptying } from "../settings/settings-store";
import { getReport, showReport } from "../undo/report-store";
import { getPaneFolder, showFolderInPane, showInPane } from "./pane-store";

// How a delete on the queue shows at the foot and says how it ended. DECISIONS.md "Background work".

beforeAll(async () => {
  await watchWork();
});

beforeEach(() => {
  setNews(null);
  showReport(null);
});

const IDLE: Progress = {
  phase: "idle",
  pending: 0,
  running: 0,
  failed: 0,
  completed: 0,
  copies: [],
  exports: [],
  moves: [],
  deletes: [],
  walks: 0,
  walkedSource: null,
  thumbed: [],
};

test("a delete on the queue has its own line at the foot, and its dismiss cancels it", async () => {
  const screen = await render(<Foot />);
  await emit("job-progress", {
    ...IDLE,
    deletes: [
      { jobId: 9, kind: "files", name: "", done: 30, whole: 120 },
      { jobId: 10, kind: "folder", name: "Lisbon", done: 1, whole: 4 },
    ],
  });
  await expect.element(screen.getByText("Deleting 120 files…")).toBeVisible();
  await expect.element(screen.getByText("Deleting Lisbon…")).toBeVisible();
  await expect
    .element(screen.getByTitle("Deleting 120 files · 90 of 120 left", { exact: true }))
    .toBeInTheDocument();
  await expect.element(screen.getByText("25%", { exact: true }).first()).toBeVisible();

  await recording(async (calls) => {
    await screen.getByRole("button", { name: "Cancel Delete" }).first().click();
    expect(calls).toContainEqual(["cancel_delete", { jobId: 10 }]);
  });
  await emit("job-progress", IDLE);
  await expect.poll(() => document.body.textContent).not.toContain("Deleting");
});

test("a permanent delete on the queue has its own line at the foot, and its dismiss cancels it", async () => {
  const screen = await render(<Foot />);
  await emit("job-progress", {
    ...IDLE,
    deletes: [{ jobId: 12, kind: "forGood", name: "", done: 301, whole: 1204 }],
  });
  await expect.element(screen.getByText("Deleting 1,204 files permanently…")).toBeVisible();
  await expect
    .element(
      screen.getByTitle("Deleting 1,204 files permanently · 903 of 1,204 left", { exact: true }),
    )
    .toBeInTheDocument();
  await expect.element(screen.getByText("25%", { exact: true })).toBeVisible();

  await recording(async (calls) => {
    await screen.getByRole("button", { name: "Cancel Delete" }).click();
    expect(calls).toContainEqual(["cancel_delete", { jobId: 12 }]);
  });
  await emit("job-progress", IDLE);
  await expect.poll(() => document.body.textContent).not.toContain("Deleting");
});

test("emptying the Trash has its line at the foot with no Cancel, and its description says why", async () => {
  const screen = await render(<Foot />);
  await emit("job-progress", {
    ...IDLE,
    deletes: [{ jobId: 11, kind: "empty", name: "", done: 3, whole: 12 }],
  });
  await expect.element(screen.getByText("Emptying the Trash…")).toBeVisible();
  await expect
    .element(screen.getByTitle("Emptying the Trash · 9 of 12 left", { exact: true }))
    .toHaveAttribute("aria-description", "It cannot be cancelled: what has gone has gone.");
  expect(screen.getByRole("button", { name: "Cancel Delete" }).query()).toBeNull();
  await emit("job-progress", IDLE);
});

const DELETED_40: Batch = {
  batchId: "d1",
  act: { kind: "delete", from: null, one: null },
  files: 40,
  folders: 0,
};

const NOTHING = { trashed: 0, refused: [] };

const files: Extract<Deleted, { kind: "files" }> = {
  kind: "files",
  jobId: 9,
  batch: DELETED_40,
  report: { trashed: 40, refused: [] },
  gone: 0,
  whole: 120,
  asked: 0,
  cancelled: false,
  stopped: null,
};

test("a delete cancelled partway says what went, against what it was asked, with its Undo", async () => {
  await afterDeleted({ ...files, cancelled: true });
  expect(getNews()).toEqual({
    kind: "done",
    line: "Moved 40 of 120 files to the Recycle Bin.",
    batchId: "d1",
  });

  setNews(null);
  await afterDeleted({
    ...files,
    batch: null,
    report: { trashed: 0, refused: [] },
    cancelled: true,
  });
  expect(getNews(), "nothing went, so nothing is said").toBeNull();
});

test("a delete that ended says what went as one inside the command does", async () => {
  await afterDeleted({ ...files, whole: 40 });
  expect(getNews()).toEqual({
    kind: "done",
    line: "Moved 40 files to the Recycle Bin.",
    batchId: "d1",
  });
  expect(getReport()).toBeNull();
});

test("a delete that stopped on its own says why, with what went and its Undo", async () => {
  const stopped = { kind: "diskFull" } as const;
  await afterDeleted({ ...files, stopped });
  expect(getNews()).toMatchObject({
    kind: "done",
    line: "Moved 40 of 120 files to the Recycle Bin. The disk is full.",
  });
});

/** A file that stayed in Lisbon, and why. */
const inLisbon = (id: number, name: string, reason: Reason): Stayed => ({
  kind: "file",
  id,
  name,
  at: { kind: "folder", folderId: 1, path: ["Pictures", "Lisbon"] },
  reason,
});

test("a delete says how many files were no longer in the library as it reached them", async () => {
  await afterDeleted({ ...files, gone: 4, whole: 44 });
  expect(getNews()).toEqual({
    kind: "done",
    line: "Moved 40 of 44 files to the Recycle Bin. 4 were no longer in the library.",
    batchId: "d1",
  });
  expect(getReport()).toBeNull();

  const changed = inLisbon(5, "DSC_0102.jpg", { kind: "changed" });
  const held = inLisbon(6, "DSC_0103.jpg", { kind: "inUse" });
  const report = { trashed: 40, refused: [changed, held] };
  await afterDeleted({ ...files, report, gone: 4, whole: 46 });
  expect(getNews()).toMatchObject({
    line: "Moved 40 of 46 files to the Recycle Bin. 4 were no longer in the library. 2 stayed in Lisbon.",
  });
  expect(getReport()).toMatchObject({
    sentence: "40 of 46 files went to the Recycle Bin. 4 were no longer in the library.",
    rows: [changed, held],
  });

  const refused = [inLisbon(7, "DSC_0104.mov", { kind: "binRefused" })];
  await afterDeleted({ ...files, report: { trashed: 40, refused }, gone: 4, whole: 45 });
  expect(getNews()).toMatchObject({
    line: "Moved 40 of 45 files to the Recycle Bin. 4 were no longer in the library. The Recycle Bin would not take DSC_0104.mov, so it stays in Lisbon.",
  });
  expect(getReport()).toBeNull();

  await afterDeleted({ ...files, batch: null, report: NOTHING, gone: 12, whole: 12 });
  expect(getNews(), "every file had gone").toEqual({
    kind: "said",
    line: "Moved 0 of 12 files to the Recycle Bin. 12 were no longer in the library.",
  });
});

test("a delete cancelled or stopped partway says what had gone, and its banner what stayed", async () => {
  const report = { trashed: 40, refused: [inLisbon(6, "DSC_0103.jpg", { kind: "inUse" })] };
  const line = "Moved 40 of 120 files to the Recycle Bin. 4 were no longer in the library.";
  await afterDeleted({ ...files, report, gone: 4, cancelled: true });
  expect(getNews()).toEqual({ kind: "done", line, batchId: "d1" });
  const banner = {
    sentence: "40 of 120 files went to the Recycle Bin. 4 were no longer in the library.",
    rows: report.refused,
  };
  expect(getReport()).toMatchObject(banner);

  showReport(null);
  const stopped = { kind: "diskFull" } as const;
  await afterDeleted({ ...files, report, gone: 4, stopped });
  expect(getNews()).toMatchObject({ kind: "done", line: `${line} The disk is full.` });
  expect(getReport()).toMatchObject(banner);

  const none = { ...files, batch: null, report: NOTHING };
  const waited = "Moved 0 of 120 files to the Recycle Bin. 4 were no longer in the library.";
  await afterDeleted({ ...none, gone: 4, cancelled: true });
  expect(getNews()).toEqual({ kind: "said", line: waited });
  await afterDeleted({ ...none, gone: 4, stopped });
  expect(getNews()).toEqual({ kind: "keyRefused", line: waited, detail: "The disk is full." });
  await afterDeleted({ ...none, stopped });
  expect(getNews()).toMatchObject({ kind: "keyRefused", line: "Could not delete 120 files." });
  expect(getReport(), "none stayed, so another act's banner is left").toMatchObject(banner);

  const { refused } = report;
  await afterDeleted({ ...none, report: { trashed: 0, refused }, cancelled: true });
  expect(getReport()?.sentence).toBe("DSC_0103.jpg could not go to the Recycle Bin");
});

test("Retry sends again only the files that are still the ones Delete was chosen for", async () => {
  const changed = inLisbon(5, "DSC_0102.jpg", { kind: "changed" });
  const elsewhere = inLisbon(8, "DSC_0105.jpg", { kind: "otherDrive" });
  const held = inLisbon(6, "DSC_0103.jpg", { kind: "inUse" });
  const refused = [changed, held, elsewhere];
  await afterDeleted({ ...files, report: { trashed: 40, refused }, whole: 43 });
  await recording(async (calls) => {
    getReport()?.retry?.();
    await expect.poll(() => calls).toContainEqual(["binless_items", { itemIds: [6] }]);
  });

  await afterDeleted({ ...files, report: { trashed: 40, refused: [changed, elsewhere] } });
  expect(getReport()?.rows).toEqual([changed, elsewhere]);
  expect(getReport()?.retry).toBeUndefined();
});

const forGood: Extract<Deleted, { kind: "forGood" }> = {
  kind: "forGood",
  jobId: 12,
  report: { deleted: 1204, refused: [] },
  gone: 0,
  whole: 1204,
  drives: [],
  cancelled: false,
  stopped: null,
};

test("a permanent delete on the queue says what went with no Undo, and cancelled, against what it was asked", async () => {
  await afterDeleted(forGood);
  expect(getNews()).toEqual({ kind: "said", line: "Permanently deleted 1,204 files." });

  await afterDeleted({ ...forGood, report: { deleted: 300, refused: [] }, cancelled: true });
  expect(getNews()).toEqual({ kind: "said", line: "Permanently deleted 300 of 1,204 files." });

  const kept: Stayed = {
    kind: "file",
    id: 5,
    name: "DSC_0102.jpg",
    at: { kind: "folder", folderId: 1, path: ["Stick", "Lisbon"] },
    reason: { kind: "inUse" },
  };
  await afterDeleted({ ...forGood, report: { deleted: 300, refused: [kept] }, cancelled: true });
  expect(getNews()).toEqual({
    kind: "kept",
    line: "Permanently deleted 300 of 1,204 files. DSC_0102.jpg could not be deleted and stays in Lisbon.",
  });

  setNews(null);
  await afterDeleted({ ...forGood, report: { deleted: 0, refused: [] }, cancelled: true });
  expect(getNews(), "nothing went, so nothing is said").toBeNull();
});

test("a permanent delete that stopped on its own says why, with what went", async () => {
  const stopped = { kind: "diskFull" } as const;
  await afterDeleted({ ...forGood, report: { deleted: 40, refused: [] }, stopped });
  expect(getNews()).toEqual({
    kind: "keyRefused",
    line: "Permanently deleted 40 of 1,204 files.",
    detail: "The disk is full.",
  });
  await afterDeleted({ ...forGood, report: { deleted: 0, refused: [] }, stopped });
  expect(getNews()).toMatchObject({ kind: "keyRefused", line: "Could not delete 1,204 files." });
});

test("a permanent delete says how many files were no longer in the library as it reached them", async () => {
  const report = { deleted: 1200, refused: [] };
  await afterDeleted({ ...forGood, report, gone: 4 });
  expect(getNews()).toEqual({
    kind: "said",
    line: "Permanently deleted 1,200 of 1,204 files. 4 were no longer in the library.",
  });

  await afterDeleted({ ...forGood, report: { deleted: 0, refused: [] }, gone: 1204 });
  expect(getNews(), "every file had gone").toEqual({
    kind: "said",
    line: "Permanently deleted 0 of 1,204 files. 1,204 were no longer in the library.",
  });

  setNews(null);
  await afterDeleted({
    ...forGood,
    report: { deleted: 0, refused: [] },
    gone: 4,
    cancelled: true,
  });
  expect(getNews(), "cancelled as it waited").toEqual({
    kind: "said",
    line: "Permanently deleted 0 of 1,204 files. 4 were no longer in the library.",
  });

  const kept: Stayed = {
    kind: "file",
    id: 5,
    name: "DSC_0102.jpg",
    at: { kind: "folder", folderId: 1, path: ["Stick", "Lisbon"] },
    reason: { kind: "inUse" },
  };
  await afterDeleted({ ...forGood, report: { deleted: 1200, refused: [kept] }, gone: 3 });
  expect(getNews()).toEqual({
    kind: "kept",
    line: "Permanently deleted 1,200 of 1,204 files. 3 were no longer in the library, and DSC_0102.jpg could not be deleted and stays in Lisbon.",
  });

  const stopped = { kind: "diskFull" } as const;
  await afterDeleted({ ...forGood, report: { deleted: 0, refused: [] }, gone: 4, stopped });
  expect(getNews()).toEqual({
    kind: "keyRefused",
    line: "Permanently deleted 0 of 1,204 files. 4 were no longer in the library.",
    detail: "The disk is full.",
  });
});

const cairo: Batch = {
  batchId: "f1",
  act: { kind: "deleteFolder", name: "Cairo", parent: "Trips", into: null },
  files: 12,
  folders: 1,
};

const NONE_LEFT: AskedFolder = { made: 3, on: { 1: ["1a2b3c4d"] }, files: [] };

const folder: Extract<Deleted, { kind: "folder" }> = {
  kind: "folder",
  jobId: 10,
  folderId: 6,
  name: "Cairo",
  contents: { kind: "trash" },
  batch: cairo,
  report: { deleted: true, refused: [], outright: 0, left: NONE_LEFT },
  gone: 0,
  whole: 12,
  cancelled: false,
  stopped: null,
};

test("a folder deleted on the queue says so as one inside the command does", async () => {
  await afterDeleted(folder);
  expect(getNews()).toEqual({
    kind: "done",
    line: "Deleted Cairo and its 12 files.",
    batchId: "f1",
  });
});

test("a folder's delete cancelled partway says what went and that the folder stays", async () => {
  const batch: Batch = {
    batchId: "f2",
    act: { kind: "delete", from: null, one: null },
    files: 5,
    folders: 0,
  };
  await afterDeleted({
    ...folder,
    batch,
    report: { deleted: false, refused: [], outright: 0, left: NONE_LEFT },
    cancelled: true,
  });
  expect(getNews()).toEqual({
    kind: "done",
    line: "Moved 5 of Cairo’s 12 files to the Recycle Bin. Cairo stays.",
    batchId: "f2",
  });
});

test("a kept folder's line counts the files in a subfolder that stayed, never one moved out", async () => {
  const batch: Batch = {
    batchId: "f3",
    act: { kind: "delete", from: null, one: null },
    files: 9,
    folders: 0,
  };
  const row = (id: number, name: string, reason: Reason): Stayed => ({
    kind: "folder",
    id,
    name,
    at: { kind: "folder", folderId: 6, path: ["Pictures", "Trips", "Cairo"] },
    reason,
  });
  const stayed = { uuid: "u", seen: { size: 1, mtime: 1, dir: null } };
  const ended = (refused: Stayed, left: number) => ({
    ...folder,
    batch,
    report: {
      deleted: false,
      refused: [refused],
      outright: 0,
      left: { ...NONE_LEFT, files: Array.from({ length: left }, () => stayed) },
    },
  });
  await afterDeleted(ended(row(60, "Day 1", { kind: "inUse" }), 3));
  expect(getNews()).toMatchObject({
    line: "Moved 9 of Cairo’s 12 files to the Recycle Bin. 3 stayed in Cairo.",
  });
  await afterDeleted(ended(row(6, "Cairo", { kind: "holds", name: "new.jpg", more: 0 }), 0));
  expect(getNews()).toMatchObject({
    line: "Moved 9 of Cairo’s 12 files to the Recycle Bin. Cairo could not be deleted.",
  });
});

test("a folder's delete that went on after a crash counts the files that were gone in each end", async () => {
  const permanently = { ...folder, contents: { kind: "permanently" }, batch: null } as const;
  const gone = 4;
  await afterDeleted({ ...folder, batch: { ...cairo, files: 8 }, gone });
  expect(getNews()).toEqual({
    kind: "done",
    line: "Deleted Cairo and 8 of its 12 files. 4 were no longer in the library.",
    batchId: "f1",
  });

  const deleted = { deleted: true, refused: [], outright: 8, left: NONE_LEFT };
  await afterDeleted({ ...permanently, report: deleted, gone });
  expect(getNews()).toEqual({
    kind: "said",
    line: "Deleted Cairo and 8 of its 12 files permanently. 4 were no longer in the library.",
  });

  await afterDeleted({ ...permanently, report: { ...deleted, outright: 0 }, gone: 12 });
  expect(getNews()).toEqual({
    kind: "said",
    line: "Deleted Cairo. Its 12 files were no longer in the library.",
  });

  const part = { deleted: false, refused: [], outright: 3, left: NONE_LEFT };
  await afterDeleted({ ...permanently, report: part, gone, cancelled: true });
  expect(getNews()).toEqual({
    kind: "said",
    line: "Deleted 3 of Cairo’s 12 files permanently. 4 were no longer in the library. Cairo stays.",
  });

  const stopped = { kind: "diskFull" } as const;
  await afterDeleted({ ...permanently, report: part, gone, stopped });
  expect(getNews()).toEqual({
    kind: "keyRefused",
    line: "Deleted 3 of Cairo’s 12 files permanently. 4 were no longer in the library. Cairo stays.",
    detail: "The disk is full.",
  });
});

test("a folder's delete stopped because the folder has gone never says the folder stays", async () => {
  const stopped = { kind: "notIndexed" } as const;
  const report = { deleted: false, refused: [], outright: 0, left: NONE_LEFT };
  const batch: Batch = { ...cairo, act: { kind: "delete", from: null, one: null }, files: 4 };
  await afterDeleted({ ...folder, batch, report, stopped });
  expect(getNews()).toEqual({
    kind: "done",
    line: "Moved 4 of Cairo’s 12 files to the Recycle Bin. No longer in the index.",
    batchId: "f1",
  });

  const permanently = { ...folder, contents: { kind: "permanently" }, batch: null } as const;
  await afterDeleted({ ...permanently, report: { ...report, outright: 4 }, stopped });
  expect(getNews()).toEqual({
    kind: "keyRefused",
    line: "Deleted 4 of Cairo’s 12 files permanently.",
    detail: "No longer in the index.",
  });

  await afterDeleted({ ...permanently, report, gone: 4, stopped });
  expect(getNews()).toEqual({
    kind: "keyRefused",
    line: "4 of Cairo’s 12 files were no longer in the library.",
    detail: "No longer in the index.",
  });
});

test("a folder kept by a file that came while the app was closed says what went, and Retry asks about it", async () => {
  const screen = await render(<DeleteQuestion />);
  const stayed: Stayed = {
    kind: "folder",
    id: 6,
    name: "Cairo",
    at: { kind: "folder", folderId: 4, path: ["Pictures", "Trips"] },
    reason: { kind: "holds", name: "new.jpg", more: 0 },
  };
  for (const contents of [{ kind: "trash" }, { kind: "permanently" }] as const) {
    const binned = contents.kind === "trash" ? 8 : 0;
    await afterDeleted({
      ...folder,
      contents,
      batch: binned > 0 ? { ...cairo, files: binned } : null,
      report: { deleted: false, refused: [stayed], outright: 8 - binned, left: NONE_LEFT },
      gone: 3,
    });
    const went = binned > 0 ? "are in the Trash" : "are gone permanently";
    expect(getReport()?.sentence).toBe(
      `8 of Cairo’s 12 files ${went}. 3 were no longer in the library. Cairo could not be deleted.`,
    );
    expect(getReport()?.rows).toEqual([stayed]);

    const sentence = getReport()?.sentence;
    await recording(async (calls) => {
      getReport()?.retry?.();
      await expect
        .element(screen.getByRole("region", { name: "Cairo holds 3 files. Where should they go?" }))
        .toBeVisible();
      expect(calls).toContainEqual(["delete_folder", { folderId: 6, contents, asked: NONE_LEFT }]);
    });
    expect(getReport()?.sentence).toBe(sentence);
    expect(await folderFileCount(6)).toBe(3);
    await screen.getByRole("button", { name: "Cancel" }).click();
  }
});

test("a folder put in the pane while the folder above it is deleted leaves the pane once it has gone", async () => {
  showInPane(null);
  updatePreferences({ deleteInto: 2 });
  try {
    await recording(
      async () => {
        await deleteFolderAsking({ id: 4, name: "Trips" }, await listSources());
      },
      (cmd) => (cmd === "delete_folder" ? { kind: "started", jobId: 77 } : undefined),
    );
    showFolderInPane(6, 1);
    await afterDeleted({ ...folder, jobId: 77, folderId: 4, name: "Trips" });
    expect(getPaneFolder()).toBeNull();
  } finally {
    updatePreferences({ deleteInto: undefined });
  }
});

test("emptying the Trash on the queue ends the head's count and says what went", async () => {
  startEmptying(3);
  await afterDeleted({
    kind: "empty",
    jobId: 11,
    emptied: { deleted: 3, bytes: 7_200_000, gone: 0, kept: 0, stayed: [] },
    cancelled: false,
    stopped: null,
  });
  expect(getEmptying()).toBeNull();
  expect(getNews()).toMatchObject({ kind: "said" });
});
