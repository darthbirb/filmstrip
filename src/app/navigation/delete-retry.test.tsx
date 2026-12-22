import { emit } from "@tauri-apps/api/event";
import { beforeAll, beforeEach, expect, test } from "vitest";
import { userEvent } from "vitest/browser";
import { render } from "vitest-browser-react";

import { onDriveWithoutBin, refuseDeleting, refuseRecycling, resetBin } from "../../dev/mock";
import { recording } from "../../dev/recording";
import type { Batch } from "../../ipc/bindings/Batch";
import type { Deleted } from "../../ipc/bindings/Deleted";
import type { LeftFolder } from "../../ipc/bindings/LeftFolder";
import {
  createFolder,
  deleteFolder,
  folderChildren,
  folderDetail,
  folderItems,
  moveItems,
  renameFolder,
  renameItem,
  undoLast,
} from "../../ipc/commands";
import { watchDeletes } from "../deleted";
import { updatePreferences } from "../preferences";
import { ReportBanner } from "../undo/ReportBanner";
import { getReport, showReport } from "../undo/report-store";
import { DeleteQuestion, deleteFolderAsking, resetDeleteQuestion } from "./delete-folder";
import { Foot } from "./Foot";
import { getNews, setNews } from "./foot-slot";
import { getIndex, loadIndex, resetIndex } from "./index-store";

// Retry in the banner of a folder its delete kept. Against the dev mock: Cairo (6), in Trips (4),
// holds felucca.mp4, pyramid.jpg and sphinx.jpg; Trips holds two files of its own, and Incoming (2)
// is the one sorting source.

const CAIRO = { id: 6, name: "Cairo" };
const USB = "USB Drive (E:)";

beforeAll(async () => {
  await watchDeletes();
});

beforeEach(async () => {
  resetBin();
  resetDeleteQuestion();
  while (await undoLast()) {}
  setNews(null);
  showReport(null);
  updatePreferences({ deleteInto: undefined });
  resetIndex();
  await loadIndex();
});

function Harness() {
  return (
    <div style={{ width: 760 }}>
      <DeleteQuestion />
      <ReportBanner />
      <Foot />
    </div>
  );
}

const names = async (folderId = 6) =>
  (await folderItems(folderId)).map((row) => row.diskName).sort();

async function id(name: string, folderId = 6) {
  const row = (await folderItems(folderId)).find((item) => item.diskName === name);
  if (!row) throw new Error(`the mock has no ${name} there`);
  return row.id;
}

const cairoStands = async () => (await folderChildren(4)).some((child) => child.id === 6);

type Kind = "trash" | "permanently";

const refuse = (kind: Kind, ids: number[]) =>
  kind === "trash" ? refuseRecycling(ids) : refuseDeleting(ids);

/** Puts one of Trips' own files in Cairo, on Cairo's drive. */
async function arrive(kind: Kind, name: string) {
  const file = await id(name, 4);
  await moveItems([file], 6);
  if (kind === "permanently") onDriveWithoutBin([file], USB);
  return file;
}

/** Deletes Cairo, kept by pyramid.jpg, which would not go; its banner is up. */
async function kept(kind: Kind) {
  if (kind === "permanently")
    onDriveWithoutBin(
      (await folderItems(6)).map((row) => row.id),
      USB,
    );
  const pyramid = await id("pyramid.jpg");
  refuse(kind, [pyramid]);
  const screen = await render(<Harness />);
  await deleteFolderAsking(CAIRO, getIndex().sources ?? []);
  const answer = screen.getByRole("button", {
    name: kind === "trash" ? "Delete Files Too" : "Delete Files Permanently",
  });
  await answer.click();
  const retry = screen.getByRole("button", { name: "Retry" });
  await expect.element(retry).toBeVisible();
  expect(await names()).toEqual(["pyramid.jpg"]);
  const holds = (count: string) => screen.getByRole("region", { name: `Cairo holds ${count}` });
  const question = screen.getByRole("region", { name: /^Cairo holds/ });
  return { screen, retry, answer, holds, question, pyramid };
}

for (const kind of ["trash", "permanently"] as const) {
  test(`Retry on a folder kept by its own file goes on without a question (${kind})`, async () => {
    const { screen, retry, question } = await kept(kind);

    await retry.click();
    const could = kind === "trash" ? "go to the Trash" : "be deleted";
    await expect
      .element(screen.getByText(`Cairo’s 1 file could not ${could} · Cairo stayed`))
      .toBeVisible();
    expect(question.query()).toBeNull();

    refuse(kind, []);
    await retry.click();
    await expect.poll(cairoStands).toBe(false);
    await expect.poll(getReport).toBeNull();
    expect(question.query()).toBeNull();
  });

  test(`Retry on a folder with a new file asks its question again (${kind})`, async () => {
    const { screen, retry, answer, holds, question } = await kept(kind);
    const banner = getReport();
    await arrive(kind, "hotel.jpg");
    refuse(kind, []);

    await retry.click();
    await expect.element(holds("2 files")).toBeVisible();
    const warning = screen.getByText(
      /^USB Drive \(E:\) has no Recycle Bin\. Deleting it permanently/,
    );
    const cancel = question.getByRole("button", { name: "Cancel" });
    if (kind === "permanently") {
      await expect.element(warning).toBeVisible();
      await expect.element(cancel).toHaveFocus();
    } else expect(warning.query()).toBeNull();

    await userEvent.keyboard("{Escape}");
    await expect.poll(() => question.query()).toBeNull();
    expect(await names()).toEqual(["hotel.jpg", "pyramid.jpg"]);
    expect(getReport()).toBe(banner);
    await expect.element(screen.getByText("pyramid.jpg")).toBeVisible();
    await expect.element(retry).toHaveFocus();

    await arrive(kind, "boarding-pass.png");
    await userEvent.keyboard("{Enter}");
    await expect.element(holds("3 files")).toBeVisible();
    await answer.click();
    await expect.poll(cairoStands).toBe(false);
    await expect.poll(getReport).toBeNull();
    expect(getNews()).toMatchObject({
      line:
        kind === "trash"
          ? "Deleted Cairo and its 3 files."
          : "Deleted Cairo and its 3 files permanently.",
    });
  });

  test(`Retry goes on once the new file has left again, its question put away (${kind})`, async () => {
    const { retry, holds, question } = await kept(kind);
    const hotel = await arrive(kind, "hotel.jpg");
    refuse(kind, []);
    await retry.click();
    await expect.element(holds("2 files")).toBeVisible();

    await moveItems([hotel], 4);
    await retry.click();
    await expect.poll(cairoStands).toBe(false);
    expect(question.query()).toBeNull();
    expect(await names(4)).toContain("hotel.jpg");
  });
}

for (const kind of ["trash", "permanently"] as const) {
  test(`Retry calls a folder renamed since by its name now (${kind})`, async () => {
    const { screen, retry, answer, question } = await kept(kind);
    await renameFolder(6, "Egypt 2019");
    const { folderId: cairo } = await createFolder(4, "Cairo");

    await retry.click();
    const could = kind === "trash" ? "go to the Trash" : "be deleted";
    await expect
      .element(screen.getByText(`Egypt 2019’s 1 file could not ${could} · Egypt 2019 stayed`))
      .toBeVisible();

    await arrive(kind, "hotel.jpg");
    refuse(kind, []);
    await retry.click();
    await expect
      .element(screen.getByRole("region", { name: "Egypt 2019 holds 2 files" }))
      .toBeVisible();
    expect(question.query()).toBeNull();

    await answer.click();
    await expect.poll(cairoStands).toBe(false);
    const forGood = kind === "permanently" ? " permanently" : "";
    await expect
      .poll(getNews)
      .toMatchObject({ line: `Deleted Egypt 2019 and its 2 files${forGood}.` });
    expect((await folderChildren(4)).map((child) => child.id)).toContain(cairo);
  });
}

const NOT_THERE = { kind: "failed", line: "Could not delete Cairo. No longer in the index." };

test("Retry on a folder gone since asks nothing and says so", async () => {
  const { retry, question } = await kept("trash");
  refuse("trash", []);
  await deleteFolder(6, { kind: "trash" });

  await retry.click();
  await expect.poll(getNews).toMatchObject(NOT_THERE);
  expect(question.query()).toBeNull();
});

test("Retry never names or asks about another folder given the kept one's id", async () => {
  const { screen, retry } = await kept("trash");
  const people = await folderDetail(5);
  await recording(
    async (calls) => {
      await retry.click();
      await expect.poll(getNews).toMatchObject(NOT_THERE);
      expect(calls.filter(([cmd]) => cmd === "delete_folder")).toHaveLength(1);
    },
    (cmd) => {
      if (cmd === "folder_detail") return { ...people, id: 6 };
      if (cmd === "folder_file_count") return 40;
      if (cmd !== "delete_folder") return undefined;
      return Promise.reject({ kind: "refused", reason: { kind: "notIndexed" } });
    },
  );
  expect(screen.getByRole("region", { name: /holds/ }).query()).toBeNull();
});

test("Retry clicked twice deletes the folder once", async () => {
  const { retry } = await keptOnQueue("trash");
  const done = Promise.withResolvers<object>();
  await recording(
    async (calls) => {
      const sent = () => calls.filter(([cmd]) => cmd === "delete_folder");
      await retry.dblClick();
      await expect.poll(sent).not.toHaveLength(0);
      await names();
      done.resolve({ kind: "started", jobId: 71 });
      await expect.poll(getReport).toBeNull();
      expect(sent()).toHaveLength(1);
    },
    (cmd) => (cmd === "delete_folder" ? done.promise : undefined),
  );
});

test("Retry warns of a drive with no Recycle Bin the files are on by then", async () => {
  const { screen, retry, holds, pyramid } = await kept("trash");
  onDriveWithoutBin([pyramid, await arrive("trash", "hotel.jpg")], USB);

  await retry.click();
  await expect.element(holds("2 files")).toBeVisible();
  await expect.element(screen.getByText(/^USB Drive \(E:\) has no Recycle Bin\./)).toBeVisible();
  await expect
    .element(screen.getByRole("button", { name: "Delete Files Permanently" }))
    .toBeVisible();
  expect(await names()).toHaveLength(2);
});

/** Moves Cairo's files to the Sorting Box, kept by a name taken there and free again since. */
async function keptFromSorting(always: boolean) {
  const pyramid = await id("pyramid.jpg");
  await renameItem(pyramid, "clip.mp4");
  if (always) updatePreferences({ deleteInto: 2 });
  const screen = await render(<Harness />);
  const move = screen.getByRole("button", { name: "Move Files to Sorting Box" });
  await deleteFolderAsking(CAIRO, getIndex().sources ?? []);
  if (!always) await move.click();
  const retry = screen.getByRole("button", { name: "Retry" });
  await expect.element(retry).toBeVisible();
  expect(await names()).toEqual(["clip.mp4"]);
  await renameItem(pyramid, "pyramid.jpg");
  return { screen, retry, move, question: screen.getByRole("region", { name: /^Cairo holds/ }) };
}

test("Retry moving a folder's files to the Sorting Box goes on without a question", async () => {
  const { retry, question } = await keptFromSorting(false);
  await retry.click();
  await expect.poll(cairoStands).toBe(false);
  expect(question.query()).toBeNull();
  expect(await names(2)).toContain("pyramid.jpg");
});

test("Retry moving a folder's files to the Sorting Box asks about a new one", async () => {
  const { screen, retry, move } = await keptFromSorting(false);
  await arrive("trash", "hotel.jpg");
  await retry.click();
  await expect.element(screen.getByRole("region", { name: "Cairo holds 2 files" })).toBeVisible();
  expect(await names()).toEqual(["hotel.jpg", "pyramid.jpg"]);

  await move.click();
  await expect.poll(cairoStands).toBe(false);
  expect(await names(2)).toEqual(expect.arrayContaining(["hotel.jpg", "pyramid.jpg"]));
});

test("Retry moves a new file too where Settings always moves them to the Sorting Box", async () => {
  const { retry, question } = await keptFromSorting(true);
  await arrive("trash", "hotel.jpg");
  await retry.click();
  await expect.poll(cairoStands).toBe(false);
  expect(question.query()).toBeNull();
  expect(await names(2)).toEqual(expect.arrayContaining(["hotel.jpg", "pyramid.jpg"]));
});

const LEFT: LeftFolder = {
  made: 3,
  files: [{ uuid: "mock-9", seen: { size: 5, mtime: 7, dir: "1:2" } }],
};

/** How a delete of Cairo on the queue ended: the folder gone with its 12 files, or kept with them. */
function ended(kind: Kind, jobId: number, deleted: boolean): Deleted {
  const batch: Batch = {
    batchId: "d1",
    act: { kind: "deleteFolder", name: "Cairo", parent: "Trips", into: null },
    files: 12,
    folders: 1,
  };
  return {
    kind: "folder",
    jobId,
    folderId: 6,
    name: "Cairo",
    contents: { kind },
    batch: deleted && kind === "trash" ? batch : null,
    report: {
      deleted,
      refused: [],
      outright: deleted && kind === "permanently" ? 12 : 0,
      left: deleted ? { ...LEFT, files: [] } : LEFT,
    },
    gone: 0,
    whole: 12,
    cancelled: false,
    stopped: null,
  };
}

/** Cairo kept by a delete on the queue; its banner is up. */
async function keptOnQueue(kind: Kind) {
  const screen = await render(<Harness />);
  await emit("delete-done", ended(kind, 70, false));
  const retry = screen.getByRole("button", { name: "Retry" });
  await expect.element(retry).toBeVisible();
  return { retry, question: screen.getByRole("region", { name: /^Cairo holds/ }) };
}

for (const kind of ["trash", "permanently"] as const) {
  test(`Retry on a folder the queue deletes asks only when told of another file (${kind})`, async () => {
    const { retry, question } = await keptOnQueue(kind);
    const banner = getReport();

    let answer: object = { kind: "unasked" };
    await recording(
      async (calls) => {
        await retry.click();
        await expect.element(question).toHaveAccessibleName("Cairo holds 13 files");
        const asked = { folderId: 6, contents: { kind }, left: LEFT };
        expect(calls).toContainEqual(["delete_folder", asked]);
        await userEvent.keyboard("{Escape}");
        expect(getReport()).toBe(banner);
        expect(calls.filter(([cmd]) => cmd === "delete_folder")).toHaveLength(1);

        answer = { kind: "started", jobId: 71 };
        await retry.click();
        await expect.poll(getReport).toBeNull();
        expect(question.query()).toBeNull();
      },
      (cmd) => (cmd === "delete_folder" ? answer : cmd === "folder_file_count" ? 13 : undefined),
    );
    await emit("delete-done", ended(kind, 71, true));
    const forGood = kind === "permanently" ? " permanently" : "";
    await expect.poll(getNews).toMatchObject({ line: `Deleted Cairo and its 12 files${forGood}.` });
  });
}

test("answering the question puts the banner away before its delete is done", async () => {
  const { retry, answer, holds } = await kept("trash");
  await arrive("trash", "hotel.jpg");
  await retry.click();
  await expect.element(holds("2 files")).toBeVisible();

  const done = Promise.withResolvers<object>();
  await recording(
    async (calls) => {
      await answer.click();
      const asked = { folderId: 6, contents: { kind: "trash" }, left: null };
      await expect.poll(() => calls).toContainEqual(["delete_folder", asked]);
      expect(getReport()).toBeNull();
      done.resolve({ kind: "started", jobId: 72 });
    },
    (cmd) => (cmd === "delete_folder" ? done.promise : undefined),
  );
});

test("a Retry on the queue that ends before its start is answered keeps its own banner", async () => {
  const { retry } = await keptOnQueue("permanently");
  const banner = getReport();
  let answered = false;
  const start = async () => {
    await emit("delete-done", ended("permanently", 71, false));
    await expect.poll(getReport).not.toBe(banner);
    answered = true;
    return { kind: "started", jobId: 71 };
  };
  await recording(
    async () => {
      await retry.click();
      await expect.poll(() => answered).toBe(true);
      await names();
      expect(getReport()).not.toBeNull();
    },
    (cmd) => (cmd === "delete_folder" ? start() : undefined),
  );
});
