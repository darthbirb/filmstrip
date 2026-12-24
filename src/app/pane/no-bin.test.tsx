import { emit, listen } from "@tauri-apps/api/event";
import { beforeAll, beforeEach, expect, test } from "vitest";
import { userEvent } from "vitest/browser";
import { render } from "vitest-browser-react";

import { onDriveWithoutBin, refuseDeleting, resetBin } from "../../dev/mock";
import { recording } from "../../dev/recording";
import type { AskedDrive } from "../../ipc/bindings/AskedDrive";
import type { Deleted } from "../../ipc/bindings/Deleted";
import type { Progress } from "../../ipc/bindings/Progress";
import type { Stayed } from "../../ipc/bindings/Stayed";
import {
  cancelDelete,
  deleteForGood,
  folderItems,
  indexProgress,
  moveItems,
  undoLast,
} from "../../ipc/commands";
import { formatBytes } from "../../lib/format";
import { afterDeleted, watchDeletes } from "../deleted";
import { Frame } from "../frame/Frame";
import { checkAll, clearChecked, getSelection, useSelectionKeys } from "../grid/selection";
import {
  DeleteQuestion,
  deleteFolderAsking,
  resetDeleteQuestion,
} from "../navigation/delete-folder";
import { Foot } from "../navigation/Foot";
import { getNews, setNews } from "../navigation/foot-slot";
import { getIndex, loadIndex, resetIndex } from "../navigation/index-store";
import { type Place, setPlace } from "../place";
import { getReport, showReport } from "../undo/report-store";
import { deleteFiles } from "./delete";
import { getFullScreen, setFullScreen, useFullScreen } from "./full-screen";
import { jobsListed } from "./going";
import { NoBinQuestion, resetNoBinQuestion } from "./no-bin";

// Against the dev mock: Cairo (6) holds felucca.mp4, pyramid.jpg and sphinx.jpg, 2.4 MB each.

const CAIRO: Place = {
  kind: "folder",
  sourceId: 1,
  path: [
    { id: 1, title: "Pictures" },
    { id: 4, title: "Trips" },
    { id: 6, title: "Cairo" },
  ],
};

/** A drive as the question names it, and what tells it from another put in at its letter. */
const STICK: AskedDrive = { drive: "USB Drive (E:)", on: { 1: ["4a3b21"] } };

beforeAll(async () => {
  await watchDeletes();
});

beforeEach(async () => {
  setFullScreen(false);
  resetBin();
  resetNoBinQuestion();
  resetDeleteQuestion();
  while (await undoLast()) {}
  setNews(null);
  showReport(null);
  setPlace(CAIRO);
  resetIndex();
  await loadIndex();
});

async function id(name: string) {
  const row = (await folderItems(6)).find((item) => item.diskName === name);
  if (!row) throw new Error(`the mock has no ${name} in Cairo`);
  return row.id;
}

const names = async () => (await folderItems(6)).map((row) => row.diskName).sort();

function Harness() {
  useSelectionKeys([]);
  return (
    <div style={{ width: 640 }}>
      <DeleteQuestion />
      <NoBinQuestion />
      <Foot />
    </div>
  );
}

test("a file on a drive with no Recycle Bin is asked about, and Cancel, with the focus, keeps it", async () => {
  const pyramid = await id("pyramid.jpg");
  onDriveWithoutBin([pyramid], "USB Drive (E:)");
  const screen = await render(<Harness />);
  await deleteFiles([pyramid]);

  await expect.element(screen.getByText("USB Drive (E:) has no Recycle Bin")).toBeVisible();
  const size = formatBytes(
    (await folderItems(6)).find((row) => row.id === pyramid)?.sizeBytes ?? 0,
  );
  await expect
    .element(
      screen.getByText(`Permanently delete pyramid.jpg, ${size}? Undo cannot bring it back.`),
    )
    .toBeVisible();
  const cancel = screen.getByRole("button", { name: "Cancel" });
  await expect.element(cancel).toHaveFocus();
  expect(screen.getByRole("button", { name: "Show Files" }).query()).toBeNull();
  expect(await names()).toContain("pyramid.jpg");

  await userEvent.keyboard("{Enter}");
  await expect
    .element(screen.getByText("USB Drive (E:) has no Recycle Bin"))
    .not.toBeInTheDocument();
  expect(await names()).toEqual(["felucca.mp4", "pyramid.jpg", "sphinx.jpg"]);

  await deleteFiles([pyramid]);
  await userEvent.keyboard("{Escape}");
  await expect
    .element(screen.getByText("USB Drive (E:) has no Recycle Bin"))
    .not.toBeInTheDocument();
  expect(await names()).toContain("pyramid.jpg");
});

test("Delete Permanently deletes it outright, and the foot says so with no Undo", async () => {
  const pyramid = await id("pyramid.jpg");
  onDriveWithoutBin([pyramid], "USB Drive (E:)");
  const screen = await render(<Harness />);
  await deleteFiles([pyramid]);
  await screen.getByRole("button", { name: "Delete Permanently" }).click();

  await expect
    .element(screen.getByText("Permanently deleted pyramid.jpg from USB Drive (E:)."))
    .toBeVisible();
  expect(screen.getByRole("button", { name: "Undo" }).query()).toBeNull();
  expect(await names()).toEqual(["felucca.mp4", "sphinx.jpg"]);
  expect(await undoLast()).toBeNull();
});

test("more files than go at once go permanently as a job, which holds them until it says how it ended", async () => {
  const ids = Array.from({ length: 12 }, (_, n) => 900 + n);
  const drives = [
    {
      ...STICK,
      files: ids.map((id) => ({ id, name: `DSC_${id}.jpg`, bytes: 1000 })),
    },
  ];
  const listed = {
    phase: "idle",
    pending: 0,
    running: 0,
    failed: 0,
    completed: 0,
    copies: [],
    exports: [],
    moves: [],
    deletes: [{ jobId: 88, kind: "forGood", name: "", done: 0, whole: 12 }],
    walks: 0,
    walkedSource: null,
    thumbed: [],
  };
  const screen = await render(<Harness />);
  await recording(
    async (calls) => {
      await deleteFiles(ids);
      await screen.getByRole("button", { name: "Delete Permanently" }).click();
      await expect
        .poll(() => calls.filter(([cmd]) => cmd === "delete_for_good"))
        .toEqual([["delete_for_good", { itemIds: ids, drives: [STICK] }]]);
      await expect.poll(() => calls.some(([cmd]) => cmd === "index_progress")).toBe(true);
      calls.length = 0;
      await deleteFiles(ids);
      expect(calls, "a second press sends nothing while the job holds them").toEqual([]);
    },
    (cmd) =>
      cmd === "binless_items"
        ? drives
        : cmd === "delete_for_good"
          ? { kind: "started", jobId: 88 }
          : cmd === "index_progress"
            ? listed
            : undefined,
  );

  await afterDeleted({
    kind: "forGood",
    jobId: 88,
    report: { deleted: 12, refused: [] },
    gone: 0,
    whole: 12,
    drives: ["USB Drive (E:)"],
    cancelled: false,
    stopped: null,
  });
  await expect
    .element(screen.getByText("Permanently deleted 12 files from USB Drive (E:)."))
    .toBeVisible();
  expect(screen.getByRole("button", { name: "Undo" }).query()).toBeNull();

  await recording(
    async (calls) => {
      await deleteFiles(ids);
      expect(calls[0], "let go once its end is heard").toEqual(["binless_items", { itemIds: ids }]);
    },
    (cmd) =>
      cmd === "binless_items"
        ? []
        : cmd === "trash_items"
          ? { kind: "done", batch: null, report: { trashed: 0, refused: [] } }
          : undefined,
  );
});

test("files a delete job held go again once it leaves the queue with no end heard", async () => {
  const idle = { ...(await indexProgress()), moves: [], deletes: [] };
  const screen = await render(<Harness />);
  const held = (jobId: number, first: number, noBin: boolean) => {
    const ids = Array.from({ length: 12 }, (_, n) => first + n);
    const file = (id: number) => ({ id, name: `DSC_${id}.jpg`, bytes: 1000 });
    const drives = noBin ? [{ ...STICK, files: ids.map(file) }] : [];
    const line = { jobId, kind: noBin ? "forGood" : "files", name: "", done: 0, whole: 12 };
    const answer = (cmd: string) => {
      if (cmd === "binless_items") return drives;
      if (cmd === "delete_for_good" || cmd === "trash_items") return { kind: "started", jobId };
      if (cmd === "index_progress") return { ...idle, deletes: [line] };
    };
    return { ids, answer };
  };
  for (const { ids, answer } of [held(94, 1000, false), held(95, 1020, true)]) {
    await recording(async (calls) => {
      await deleteFiles(ids);
      const permanently = screen.getByRole("button", { name: "Delete Permanently" });
      if (permanently.query()) await permanently.click();
      await expect.poll(() => calls.some(([cmd]) => cmd === "index_progress")).toBe(true);
      calls.length = 0;
      await deleteFiles(ids);
      expect(calls, "held while the job is there").toEqual([]);

      jobsListed(idle);
      await deleteFiles(ids);
      expect(calls[0]).toEqual(["binless_items", { itemIds: ids }]);
      resetNoBinQuestion();
    }, answer);
  }
});

test("the mock's permanent delete counts every file asked for, those no longer there too", async () => {
  const pyramid = await id("pyramid.jpg");
  onDriveWithoutBin([pyramid], "USB Drive (E:)");
  const ids = [990, pyramid, ...Array.from({ length: 10 }, (_, n) => 991 + n)];
  const wholes = new Set<number>();
  const ends: Deleted[] = [];
  const stops = await Promise.all([
    listen<Deleted>("delete-done", ({ payload }) => void ends.push(payload)),
    listen<Progress>("job-progress", ({ payload }) => {
      for (const one of payload.deletes) {
        wholes.add(one.whole);
        if (one.done === 2) void cancelDelete(one.jobId);
      }
    }),
  ]);
  await deleteForGood(ids, [STICK]);
  await expect.poll(() => ends, { timeout: 5000 }).toHaveLength(1);
  for (const stop of stops) stop();

  expect([...wholes]).toEqual([12]);
  expect(ends[0]).toMatchObject({
    kind: "forGood",
    report: { deleted: 1, refused: [] },
    gone: 1,
    whole: 12,
    cancelled: true,
  });
});

test("a delete on the queue that ends before its start is answered still counts the files asked about", async () => {
  const sent = Array.from({ length: 12 }, (_, n) => 920 + n);
  const asked = [940, 941];
  const drives = [
    {
      ...STICK,
      files: asked.map((id) => ({ id, name: `DSC_${id}.jpg`, bytes: 1000 })),
    },
  ];
  const empty = { ...(await indexProgress()), moves: [], deletes: [] };
  const endedFirst = async (args: unknown) => {
    const ended: Deleted = {
      kind: "files",
      jobId: 89,
      batch: {
        batchId: "early",
        act: { kind: "delete", from: null, one: null },
        files: 12,
        folders: 0,
      },
      report: { trashed: 12, refused: [] },
      gone: 0,
      whole: 12,
      asked: (args as { asked: number }).asked,
      cancelled: false,
      stopped: null,
    };
    await emit("delete-done", ended);
    await expect.poll(() => getNews()).not.toBeNull();
    return { kind: "started", jobId: 89 };
  };
  const screen = await render(<Harness />);
  await recording(
    async () => {
      await deleteFiles([...sent, ...asked]);
      await expect
        .element(
          screen.getByText(
            "Moved 12 of 14 files to the Recycle Bin. The other 2 are in the banner.",
          ),
        )
        .toBeVisible();
    },
    (cmd, args) =>
      cmd === "binless_items"
        ? drives
        : cmd === "trash_items"
          ? endedFirst(args)
          : cmd === "index_progress"
            ? empty
            : undefined,
  );
});

test("a permanent delete on the queue that ends before its start is answered still names the drive", async () => {
  const ids = Array.from({ length: 12 }, (_, n) => 960 + n);
  const drives = [
    {
      ...STICK,
      files: ids.map((id) => ({ id, name: `DSC_${id}.jpg`, bytes: 1000 })),
    },
  ];
  const empty = { ...(await indexProgress()), moves: [], deletes: [] };
  const endedFirst = async (args: unknown) => {
    const ended: Deleted = {
      kind: "forGood",
      jobId: 87,
      report: { deleted: 12, refused: [] },
      gone: 0,
      whole: 12,
      drives: (args as { drives: AskedDrive[] }).drives.map((asked) => asked.drive),
      cancelled: false,
      stopped: null,
    };
    await emit("delete-done", ended);
    await expect.poll(() => getNews()).not.toBeNull();
    return { kind: "started", jobId: 87 };
  };
  const screen = await render(<Harness />);
  await recording(
    async () => {
      await deleteFiles(ids);
      await screen.getByRole("button", { name: "Delete Permanently" }).click();
      await expect
        .element(screen.getByText("Permanently deleted 12 files from USB Drive (E:)."))
        .toBeVisible();
    },
    (cmd, args) =>
      cmd === "binless_items"
        ? drives
        : cmd === "delete_for_good"
          ? endedFirst(args)
          : cmd === "index_progress"
            ? empty
            : undefined,
  );
});

test("in a mixed set the rest go to the Recycle Bin with Undo, and only the others are asked about", async () => {
  const [felucca, pyramid, sphinx] = await Promise.all(
    ["felucca.mp4", "pyramid.jpg", "sphinx.jpg"].map(id),
  );
  onDriveWithoutBin([pyramid as number, sphinx as number], "USB Drive (E:)");
  const screen = await render(<Harness />);
  await deleteFiles([felucca as number, pyramid as number, sphinx as number]);

  await expect
    .element(screen.getByText("2 of 3 files are on a drive with no Recycle Bin"))
    .toBeVisible();
  await expect
    .element(
      screen.getByText(
        /^Permanently delete them, .+\? Undo cannot bring them back\. The other 1 went to the Recycle Bin\.$/,
      ),
    )
    .toBeVisible();
  await expect
    .element(
      screen.getByText("Moved 1 of 3 files to the Recycle Bin. The other 2 are in the banner."),
    )
    .toBeVisible();
  await expect.element(screen.getByText("On USB Drive (E:)")).toBeVisible();
  await expect.element(screen.getByText("pyramid.jpg", { exact: true })).toBeVisible();
  await expect.element(screen.getByText("sphinx.jpg", { exact: true })).toBeVisible();
  expect(await names()).toEqual(["pyramid.jpg", "sphinx.jpg"]);

  await screen.getByRole("button", { name: "Hide Files" }).click();
  await expect.element(screen.getByText("On USB Drive (E:)")).not.toBeInTheDocument();
});

test("a selection wholly on two such drives names both, and one that would not go stays", async () => {
  const [pyramid, sphinx] = await Promise.all(["pyramid.jpg", "sphinx.jpg"].map(id));
  onDriveWithoutBin([pyramid as number], "USB Drive (E:)");
  onDriveWithoutBin([sphinx as number], "SD Card (F:)");
  refuseDeleting([sphinx as number]);
  const screen = await render(<Harness />);
  await deleteFiles([pyramid as number, sphinx as number]);

  await expect
    .element(screen.getByText("USB Drive (E:) and SD Card (F:) have no Recycle Bin"))
    .toBeVisible();
  await expect.element(screen.getByText("On SD Card (F:)")).toBeVisible();
  await screen.getByRole("button", { name: "Delete Permanently" }).click();

  await expect
    .element(
      screen.getByText(
        "Permanently deleted 1 of 2 files. sphinx.jpg could not be deleted and stays in Cairo.",
      ),
    )
    .toBeVisible();
  expect(getReport()).toBeNull();
  expect(await names()).toEqual(["felucca.mp4", "sphinx.jpg"]);
});

test("files left on another drive put in since say so under the line, which counts what went", async () => {
  const ids = [970, 971, 972];
  const files = ids.map((id) => ({ id, name: `DSC_${id}.jpg`, bytes: 1000 }));
  const left = files.slice(1).map(
    ({ id, name }): Stayed => ({
      kind: "file",
      id,
      name,
      at: { kind: "folder", folderId: 6, path: ["Trips", "Cairo"] },
      reason: { kind: "otherDrive" },
    }),
  );
  const screen = await render(<Harness />);
  await recording(
    async (calls) => {
      await deleteFiles(ids);
      await screen.getByRole("button", { name: "Delete Permanently" }).click();
      await expect
        .element(
          screen.getByText(
            "Permanently deleted 1 of 3 files. 2 files could not be deleted and stay in Cairo.",
          ),
        )
        .toBeVisible();
      await expect.element(screen.getByText("Another drive is there now.")).toBeVisible();
      expect(calls.find(([cmd]) => cmd === "delete_for_good")?.[1]).toEqual({
        itemIds: ids,
        drives: [STICK],
      });
    },
    (cmd) =>
      cmd === "binless_items"
        ? [{ ...STICK, files }]
        : cmd === "delete_for_good"
          ? { kind: "done", report: { deleted: 1, refused: left } }
          : undefined,
  );
});

test("a folder on such a drive says it once: its files go permanently, and × has the focus", async () => {
  onDriveWithoutBin(
    (await folderItems(6)).map((row) => row.id),
    "USB Drive (E:)",
  );
  const screen = await render(<Harness />);
  await deleteFolderAsking({ id: 6, name: "Cairo" }, getIndex().sources ?? []);

  await expect.element(screen.getByText("Cairo holds 3 files")).toBeVisible();
  await expect
    .element(
      screen.getByText(
        /^USB Drive \(E:\) has no Recycle Bin\. Deleting it permanently deletes its files, .+, and Undo cannot bring them back\.$/,
      ),
    )
    .toBeVisible();
  await expect.element(screen.getByRole("button", { name: "Cancel" })).toHaveFocus();
  await expect
    .element(screen.getByRole("button", { name: "Delete Files Permanently" }))
    .toBeVisible();
  expect(screen.getByRole("button", { name: "Delete Files Too" }).query()).toBeNull();

  await screen.getByRole("button", { name: "Delete Files Permanently" }).click();
  await expect
    .element(screen.getByText("Deleted Cairo and its 3 files permanently."))
    .toBeVisible();
  expect(screen.getByRole("button", { name: "Undo" }).query()).toBeNull();
});

test("a folder with files on two drives counts those gone permanently apart, and Undo is offered", async () => {
  onDriveWithoutBin(
    (await folderItems(6)).map((row) => row.id),
    "USB Drive (E:)",
  );
  const screen = await render(<Harness />);
  await deleteFolderAsking({ id: 4, name: "Trips" }, getIndex().sources ?? []);
  await screen.getByRole("button", { name: "Delete Files Permanently" }).click();

  await expect
    .element(screen.getByText(/^Deleted Trips and its \d+ files, 3 of them permanently\.$/))
    .toBeVisible();
  await expect.element(screen.getByRole("button", { name: "Undo" })).toBeVisible();
});

test("a folder none of whose files would go keeps them, and the foot keeps the act before", async () => {
  const [felucca, pyramid, sphinx] = await Promise.all(
    ["felucca.mp4", "pyramid.jpg", "sphinx.jpg"].map(id),
  );
  const screen = await render(<Harness />);
  await deleteFiles([felucca as number]);
  await expect.element(screen.getByText("Moved felucca.mp4 to the Recycle Bin.")).toBeVisible();
  const before = getNews();
  onDriveWithoutBin([pyramid as number, sphinx as number], "USB Drive (E:)");
  refuseDeleting([pyramid as number, sphinx as number]);
  await deleteFolderAsking({ id: 6, name: "Cairo" }, getIndex().sources ?? []);
  await screen.getByRole("button", { name: "Delete Files Permanently" }).click();

  await expect
    .poll(() => getReport()?.sentence)
    .toBe("Cairo’s 2 files could not be deleted · Cairo stayed");
  expect(getNews()).toEqual(before);
  await expect.element(screen.getByText("Moved felucca.mp4 to the Recycle Bin.")).toBeVisible();
  await expect.element(screen.getByRole("button", { name: "Undo" })).toBeVisible();
  expect(screen.getByText(/^Moved 0 of/).query()).toBeNull();
  expect(await names()).toEqual(["pyramid.jpg", "sphinx.jpg"]);
});

test("a folder emptied before Delete Files Permanently is answered goes with Undo", async () => {
  const cairo = (await folderItems(6)).map((row) => row.id);
  onDriveWithoutBin(cairo, "USB Drive (E:)");
  const screen = await render(<Harness />);
  await deleteFolderAsking({ id: 6, name: "Cairo" }, getIndex().sources ?? []);
  await expect.element(screen.getByText("Cairo holds 3 files")).toBeVisible();
  await moveItems(cairo, 4);
  await screen.getByRole("button", { name: "Delete Files Permanently" }).click();

  await expect.element(screen.getByText("Deleted Cairo.", { exact: true })).toBeVisible();
  await screen.getByRole("button", { name: "Undo" }).click();
  await expect.element(screen.getByText("Cairo is back in Trips.")).toBeVisible();
  expect(await names()).toEqual([]);
});

/** The frame as the app fills it: the question above the grid, the pane beside it. */
function FullScreenHarness() {
  const full = useFullScreen();
  return (
    <div className="flex h-dvh flex-col">
      <Frame notices={<NoBinQuestion />} grid={<p>grid</p>} pane={<p>pane</p>} full={full} />
    </div>
  );
}

test("asked from full screen, the pane docks again and the question has the focus", async () => {
  const pyramid = await id("pyramid.jpg");
  onDriveWithoutBin([pyramid], "USB Drive (E:)");
  const screen = await render(<FullScreenHarness />);
  setFullScreen(true);
  await expect.poll(() => getFullScreen()).toBe(true);

  await deleteFiles([pyramid]);

  expect(getFullScreen()).toBe(false);
  const cancel = screen.getByRole("button", { name: "Cancel" });
  await expect.element(cancel).toHaveFocus();
  await expect.element(cancel).toBeVisible();
  await expect.element(screen.getByText("USB Drive (E:) has no Recycle Bin")).toBeVisible();
});

test("Escape puts the question away and the files stay selected as they were", async () => {
  const pyramid = await id("pyramid.jpg");
  onDriveWithoutBin([pyramid], "USB Drive (E:)");
  clearChecked();
  checkAll([pyramid]);
  const screen = await render(<Harness />);
  await deleteFiles([pyramid]);
  await expect.element(screen.getByRole("button", { name: "Cancel" })).toHaveFocus();

  await userEvent.keyboard("{Escape}");

  await expect
    .element(screen.getByText("USB Drive (E:) has no Recycle Bin"))
    .not.toBeInTheDocument();
  expect(getSelection().ids).toEqual([pyramid]);
  clearChecked();
});
