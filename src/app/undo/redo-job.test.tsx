import { emit } from "@tauri-apps/api/event";
import { afterEach, beforeAll, beforeEach, expect, test } from "vitest";
import { render } from "vitest-browser-react";

import { recording } from "../../dev/recording";
import type { Batch } from "../../ipc/bindings/Batch";
import type { Progress } from "../../ipc/bindings/Progress";
import type { UndoReport } from "../../ipc/bindings/UndoReport";
import { folderItems, moveItems, redoLast, undoLast } from "../../ipc/commands";
import { Foot } from "../navigation/Foot";
import { getNews, setNews } from "../navigation/foot-slot";
import { watchWork } from "../navigation/work-store";
import { goingUntilEnd, once } from "../pane/going";
import { moveFiles } from "../pane/move-picker";
import { showReport } from "./report-store";
import { afterRedid, undo, watchRedos } from "./undo";

// Against the dev mock: Trips (4) holds boarding-pass.png and hotel.jpg; People (5) holds nothing.

const address = location.href;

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

beforeAll(async () => {
  await watchWork();
  await watchRedos();
});

beforeEach(async () => {
  while (await undoLast()) {}
  setNews(null);
  showReport(null);
});

afterEach(() => {
  history.replaceState(null, "", address);
});

/** Trips' files moved to People and the move undone on one drive: their ids. */
async function movedAndUndone() {
  const ids = (await folderItems(4)).map((item) => item.id);
  const moved = await moveItems(ids, 5);
  if (moved.kind !== "done" || !moved.batch) throw new Error("the mock moved nothing");
  await undo(moved.batch.batchId);
  return ids;
}

test("a redo moving files again has the move's line at the foot, and its dismiss cancels it", async () => {
  const screen = await render(<Foot />);
  const again = { jobId: 9, folderId: 5, to: "People", done: 30, whole: 120, back: false };
  await emit("job-progress", { ...IDLE, moves: [{ ...again, redo: true }] });
  await expect.element(screen.getByText("Moving to People…")).toBeVisible();
  await expect.element(screen.getByText("25%")).toBeVisible();

  await recording(async (calls) => {
    await screen.getByRole("button", { name: "Cancel Redo" }).click();
    expect(calls).toContainEqual(["cancel_move", { jobId: 9 }]);
  });
  await emit("job-progress", IDLE);
});

test("Redo on a move between drives gives the undo's line up to the job's, then says what went", async () => {
  const screen = await render(<Foot />);
  const ids = await movedAndUndone();
  await expect.element(screen.getByText("2 files are back in Trips.")).toBeVisible();

  history.replaceState(null, "", "?across");
  await screen.getByRole("button", { name: "Redo" }).click();
  await expect.element(screen.getByText("Moving to People…")).toBeVisible();
  expect(screen.getByText("2 files are back in Trips.").elements()).toHaveLength(0);
  await recording(async (calls) => {
    expect(
      await moveFiles(ids.slice(0, 1), { id: 6, title: "Cairo" }),
      "it is going again",
    ).toBeNull();
    expect(calls.some(([cmd]) => cmd === "move_items")).toBe(false);
  });
  await expect
    .element(screen.getByText("Moved 2 files to People."), { timeout: 10_000 })
    .toBeVisible();
  await expect.element(screen.getByRole("button", { name: "Undo" })).toBeVisible();
  expect((await folderItems(5)).length).toBe(2);
});

test("a redo cancelled before anything went says nothing, and Ctrl+Y still has its act", async () => {
  const screen = await render(<Foot />);
  await movedAndUndone();

  history.replaceState(null, "", "?across");
  await screen.getByRole("button", { name: "Redo" }).click();
  await screen.getByRole("button", { name: "Cancel Redo" }).click();
  await expect.poll(() => document.body.textContent).not.toContain("Moving to People");
  expect(getNews()).toBeNull();

  history.replaceState(null, "", address);
  const rest = await redoLast();
  expect(rest?.kind === "done" && rest.report.filesBack).toBe(2);
});

const MOVED: Batch = {
  batchId: "r1",
  act: { kind: "move", from: "Trips", to: "People", one: null },
  files: 3,
  folders: 0,
};

const went = (filesBack: number, stopped = false): UndoReport => ({
  batch: MOVED,
  filesBack,
  foldersBack: 0,
  stayed: [],
  stopped,
});

const ended = { jobId: 9, cancelled: false, stopped: null, redo: false };

test("a redo on the queue ends as one inside the command does, with the act's Undo", async () => {
  await afterRedid({ ...ended, report: went(3) });
  expect(getNews()).toEqual({ kind: "done", line: "Moved 3 files to People.", batchId: "r1" });
});

test("a cancelled redo counts what went against what it held, with Undo", async () => {
  await afterRedid({ ...ended, report: went(1), cancelled: true, redo: true });
  expect(getNews()).toEqual({
    kind: "done",
    line: "Moved 1 of 3 files to People.",
    batchId: "r1",
  });

  setNews(null);
  await afterRedid({ ...ended, report: went(0), cancelled: true, redo: true });
  expect(getNews(), "nothing went, so nothing is said").toBeNull();
});

test("a redo on the queue a newer act overtook says what went and that it stopped", async () => {
  await afterRedid({ ...ended, report: went(1, true) });
  expect(getNews()).toEqual({
    kind: "done",
    line: "Moved 1 of 3 files to People. A newer act stopped the redo.",
    batchId: "r1",
  });
});

test("a redo on the queue a newer act dropped before anything went says the act stopped it", async () => {
  await afterRedid({ ...ended, report: went(0, true) });
  expect(getNews()).toEqual({ kind: "said", line: "A newer act stopped the redo." });
});

test("a redo on the queue that stopped on its own says why, with Redo while the redo holds any", async () => {
  await afterRedid({ ...ended, report: went(1), stopped: { kind: "diskFull" }, redo: true });
  expect(getNews()).toEqual({
    kind: "redoFailed",
    line: "Could not redo “Moved 3 files to People”. The disk is full.",
    batchId: "r1",
  });

  await afterRedid({ ...ended, report: went(1), stopped: { kind: "diskFull" } });
  expect(getNews()).toEqual({
    kind: "said",
    line: "Could not redo “Moved 3 files to People”. The disk is full.",
  });
});

test("the files a redo on the queue moved are free as soon as its end is heard", async () => {
  const again = { jobId: 22, folderId: 5, to: "People", done: 0, whole: 3, back: false };
  const listed = { ...IDLE, moves: [{ ...again, redo: true }] };
  const free = async () => (await once([402], async () => "sent")) === "sent";
  await recording(
    async () => {
      await goingUntilEnd(22, [402]);
      expect(await free(), "going while the redo runs").toBe(false);
      await afterRedid({ ...ended, jobId: 22, report: went(3) });
      expect(await free(), "no report of the queue came in between").toBe(true);
    },
    (cmd) => (cmd === "index_progress" ? listed : undefined),
  );
});
