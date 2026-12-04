import { emit } from "@tauri-apps/api/event";
import { afterEach, beforeAll, beforeEach, expect, test } from "vitest";
import { render } from "vitest-browser-react";

import { recording } from "../../dev/recording";
import type { Batch } from "../../ipc/bindings/Batch";
import type { Progress } from "../../ipc/bindings/Progress";
import type { Stayed } from "../../ipc/bindings/Stayed";
import type { UndoReport } from "../../ipc/bindings/UndoReport";
import { folderItems, moveItems, undoLast } from "../../ipc/commands";
import { Foot } from "../navigation/Foot";
import { getNews, setNews } from "../navigation/foot-slot";
import { watchWork } from "../navigation/work-store";
import { goingUntilEnd, once } from "../pane/going";
import { moveFiles } from "../pane/move-picker";
import { getReport, showReport } from "./report-store";
import { afterAct, afterUndid, watchUndos } from "./undo";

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
  await watchUndos();
});

beforeEach(async () => {
  while (await undoLast()) {}
  setNews(null);
  showReport(null);
});

afterEach(() => {
  history.replaceState(null, "", address);
});

test("an undo moving files back has the move's line at the foot, and its dismiss cancels it", async () => {
  const screen = await render(<Foot />);
  const back = {
    jobId: 9,
    folderId: 4,
    to: "Trips",
    done: 30,
    whole: 120,
    back: true,
    redo: false,
  };
  await emit("job-progress", { ...IDLE, moves: [back] });
  await expect.element(screen.getByText("Moving back to Trips…")).toBeVisible();
  await expect.element(screen.getByText("25%")).toBeVisible();
  await expect
    .element(screen.getByTitle("Moving back to Trips · 90 of 120 left"))
    .toBeInTheDocument();

  await recording(async (calls) => {
    await screen.getByRole("button", { name: "Cancel Undo" }).click();
    expect(calls).toContainEqual(["cancel_move", { jobId: 9 }]);
  });

  await emit("job-progress", { ...IDLE, moves: [{ ...back, to: "" }] });
  await expect.element(screen.getByText("Moving 120 files back…")).toBeVisible();
  await emit("job-progress", IDLE);
  await expect.poll(() => document.body.textContent).not.toContain("files back");
});

test("Undo on a move between drives gives the act's line up to the job's, then says what came back", async () => {
  const screen = await render(<Foot />);
  const ids = (await folderItems(4)).map((item) => item.id);
  const moved = await moveItems(ids, 5);
  if (moved.kind !== "done" || !moved.batch) throw new Error("the mock moved nothing");
  afterAct(moved.batch);
  await expect.element(screen.getByText("Moved 2 files to People.")).toBeVisible();

  history.replaceState(null, "", "?across");
  await screen.getByRole("button", { name: "Undo" }).click();
  await expect.element(screen.getByText("Moving back to Trips…")).toBeVisible();
  expect(screen.getByText("Moved 2 files to People.").elements()).toHaveLength(0);
  await recording(async (calls) => {
    expect(
      await moveFiles(ids.slice(0, 1), { id: 6, title: "Cairo" }),
      "it is going back",
    ).toBeNull();
    expect(calls.some(([cmd]) => cmd === "move_items")).toBe(false);
  });
  await expect
    .element(screen.getByText("2 files are back in Trips."), { timeout: 10_000 })
    .toBeVisible();
  expect(screen.getByText("Moving back to Trips…").elements()).toHaveLength(0);
  expect((await folderItems(4)).length).toBe(2);
});

test("an undo cancelled before anything came back says nothing, and Ctrl+Z still has its act", async () => {
  const screen = await render(<Foot />);
  const ids = (await folderItems(4)).map((item) => item.id);
  const moved = await moveItems(ids, 5);
  if (moved.kind !== "done" || !moved.batch) throw new Error("the mock moved nothing");
  afterAct(moved.batch);

  history.replaceState(null, "", "?across");
  await screen.getByRole("button", { name: "Undo" }).click();
  await screen.getByRole("button", { name: "Cancel Undo" }).click();
  await expect.poll(() => document.body.textContent).not.toContain("Moving back");
  expect(getNews()).toBeNull();

  history.replaceState(null, "", address);
  const rest = await undoLast();
  expect(rest?.kind === "done" && rest.report.filesBack).toBe(2);
});

const MOVED: Batch = {
  batchId: "u1",
  act: { kind: "move", from: "Trips", to: "People", one: null },
  files: 3,
  folders: 0,
};

const came = (filesBack: number, stayed: Stayed[] = []): UndoReport => ({
  batch: MOVED,
  filesBack,
  foldersBack: 0,
  stayed,
  stopped: false,
});

const ended = { jobId: 9, cancelled: false, stopped: null, redo: true };

test("an undo on the queue ends as one inside the command does, with its Redo", async () => {
  await afterUndid({ ...ended, report: came(3) });
  expect(getNews()).toEqual({ kind: "undone", line: "3 files are back in Trips.", batchId: "u1" });
});

test("an undo on the queue a newer act overtook says what came back, without Redo", async () => {
  await afterUndid({ ...ended, report: came(3), redo: false });
  expect(getNews()).toEqual({ kind: "said", line: "3 files are back in Trips." });
});

test("the files an undo on the queue moved back are free as soon as its end is heard", async () => {
  const back = { jobId: 21, folderId: 4, to: "Trips", done: 0, whole: 3, back: true, redo: false };
  const listed = { ...IDLE, moves: [back] };
  const free = async () => (await once([401], async () => "sent")) === "sent";
  await recording(
    async () => {
      await goingUntilEnd(21, [401]);
      expect(await free(), "going while the undo runs").toBe(false);
      await afterUndid({ ...ended, jobId: 21, report: came(3) });
      expect(await free(), "no report of the queue came in between").toBe(true);
    },
    (cmd) => (cmd === "index_progress" ? listed : undefined),
  );
});

test("a cancelled undo counts what came back against its act, with Redo", async () => {
  await afterUndid({ ...ended, report: came(1), cancelled: true });
  expect(getNews()).toEqual({
    kind: "undone",
    line: "1 of 3 files is back in Trips.",
    batchId: "u1",
  });

  setNews(null);
  await afterUndid({ ...ended, report: came(0), cancelled: true });
  expect(getNews(), "nothing came back, so nothing is said").toBeNull();
});

test("what an undo on the queue could not bring back is in the banner, and Retry undoes it again", async () => {
  const taken: Stayed = {
    kind: "file",
    id: 31,
    name: "tram.jpg",
    at: { kind: "folder", folderId: 5, path: ["Pictures", "People"] },
    reason: { kind: "nameTaken", place: "Trips", name: "tram.jpg", folder: false },
  };
  await afterUndid({ ...ended, report: came(2, [taken]) });
  expect(getReport()?.sentence).toBe("2 of 3 files are back in Trips");
  expect(getNews()).toBeNull();

  await recording(async (calls) => {
    getReport()?.retry?.();
    await expect
      .poll(() => calls.find(([cmd]) => cmd === "undo_batch")?.[1])
      .toEqual({ batchId: "u1" });
  });
  showReport(null);
});

test("an undo on the queue that stopped on its own says why, and keeps the Undo of what is left", async () => {
  const ids = (await folderItems(4)).map((item) => item.id);
  const moved = await moveItems(ids, 5);
  if (moved.kind !== "done" || !moved.batch) throw new Error("the mock moved nothing");
  const report = { ...came(0), batch: moved.batch };

  await afterUndid({ ...ended, report, stopped: { kind: "diskFull" } });
  expect(getNews()).toEqual({
    kind: "undoFailed",
    line: "Could not undo “Moved 2 files to People”. The disk is full.",
    batchId: moved.batch.batchId,
  });
});
