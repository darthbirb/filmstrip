import { beforeEach, expect, test } from "vitest";
import { render } from "vitest-browser-react";
import { heldBy } from "../../dev/menu-facts";
import {
  holdOpen,
  onDriveWithoutBin,
  refuseDeleting,
  refuseRecycling,
  resetBin,
} from "../../dev/mock";
import { recording } from "../../dev/recording";
import type { FolderDeleted } from "../../ipc/bindings/FolderDeleted";
import type { Stayed } from "../../ipc/bindings/Stayed";
import { folderChildren, folderItems, moveItems, undoLast } from "../../ipc/commands";
import { setPlace } from "../place";
import { updatePreferences } from "../preferences";
import { ReportBanner } from "../undo/ReportBanner";
import { getReport, type Report, showReport } from "../undo/report-store";
import { DeleteQuestion, deleteFolderAsking, resetDeleteQuestion } from "./delete-folder";
import { Foot } from "./Foot";
import { getNews, setNews } from "./foot-slot";
import { getIndex, loadIndex, resetIndex } from "./index-store";
import { Navigation } from "./Navigation";
import { openFolders } from "./open-folders";

// A small folder's delete, inside the command, that stops once some of what it held has gone.
// Against the dev mock: Cairo (6), in Trips (4), holds felucca.mp4, pyramid.jpg and sphinx.jpg;
// Trips holds two files of its own, People (5) is empty, and Incoming (2) is the sorting source.

const CAIRO = { id: 6, name: "Cairo" };
const KINDS = ["trash", "permanently", "moveTo"] as const;
type Kind = (typeof KINDS)[number];

const ANSWER: Record<Kind, string> = {
  trash: "Delete Files Too",
  permanently: "Delete Files Permanently",
  moveTo: "Move Files to Sorting Box",
};

/** Another action's banner. */
const TRAM: Report = {
  sentence: "tram.jpg could not go to People",
  rows: [],
  retry: async () => false,
};

/** What the foot says once `what` of Cairo's files have gone and Cairo would not. */
const wentLine = (kind: Kind, what: string) =>
  ({
    trash: `Moved ${what} to the Recycle Bin. Cairo stays.`,
    permanently: `Deleted ${what} permanently. Cairo stays.`,
    moveTo: `Moved ${what} to Sorting Box. Cairo stays.`,
  })[kind];

const OPEN = "It is open in another app.";

/** The news of that line: with its Undo, or, for files gone permanently, with why beside it. */
const wentNews = (kind: Kind, what: string, why = OPEN) =>
  kind === "permanently"
    ? { kind: "keyRefused", line: wentLine(kind, what), detail: why }
    : { kind: "done", line: `${wentLine(kind, what)} ${why}` };

beforeEach(async () => {
  resetBin();
  resetDeleteQuestion();
  while (await undoLast()) {}
  setNews(null);
  showReport(null);
  updatePreferences({ deleteInto: undefined });
  setPlace({ kind: "folder", sourceId: 1, path: [{ id: 1, title: "Pictures" }] });
  resetIndex();
  await loadIndex();
});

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
    </div>
  );
}

const names = async () => (await folderItems(6)).map((row) => row.diskName).sort();
const cairoStands = async () => (await folderChildren(4)).some((child) => child.id === 6);

/** Asks to delete Cairo, whose files go as `kind` says. */
async function deleteCairo(kind: Kind) {
  if (kind === "permanently")
    onDriveWithoutBin(
      (await folderItems(6)).map((row) => row.id),
      "USB Drive (E:)",
    );
  openFolders([1, 4]);
  const screen = await render(<Harness />);
  await deleteFolderAsking(CAIRO, getIndex().sources ?? []);
  await screen.getByRole("button", { name: ANSWER[kind] }).click();
  return screen;
}

for (const kind of KINDS) {
  test(`a folder that will not go says what went from it, and leaves no banner (${kind})`, async () => {
    holdOpen([6]);
    const screen = await deleteCairo(kind);

    await expect.poll(getNews).toMatchObject(wentNews(kind, "Cairo’s 3 files"));
    expect(getReport()).toBeNull();
    expect(await names()).toEqual([]);
    expect(await cairoStands()).toBe(true);
    await expect.poll(() => heldBy("Trips")).toMatch(/^1 folder, 2 files; 2 files in all/);
    await expect.element(screen.getByRole("treeitem", { name: /^Cairo/ })).toBeVisible();

    const undo = screen.getByRole("button", { name: "Undo" });
    if (kind === "permanently") {
      expect(undo.query()).toBeNull();
      return;
    }
    await undo.click();
    await expect.poll(() => heldBy("Trips")).toMatch(/^1 folder, 2 files; 5 files in all/);
    expect(await names()).toEqual(["felucca.mp4", "pyramid.jpg", "sphinx.jpg"]);
  });
}

for (const kind of ["trash", "permanently"] as const) {
  /** Cairo kept by pyramid.jpg, which would not go; its banner is up. */
  const kept = async () => {
    const refuse = kind === "trash" ? refuseRecycling : refuseDeleting;
    const pyramid = (await folderItems(6)).find((row) => row.diskName === "pyramid.jpg");
    if (!pyramid) throw new Error("the mock has no pyramid.jpg in Cairo");
    refuse([pyramid.id]);
    const screen = await deleteCairo(kind);
    const retry = screen.getByRole("button", { name: "Retry" });
    await expect.element(retry).toBeVisible();
    refuse([]);
    holdOpen([6]);
    return { retry, pyramid };
  };

  test(`a Retry that stops says what went, and puts its banner away (${kind})`, async () => {
    const { retry } = await kept();
    await retry.click();
    await expect.poll(getNews).toMatchObject(wentNews(kind, "Cairo’s 1 file"));
    expect(getReport()).toBeNull();
    expect(await names()).toEqual([]);
  });

  for (const during of ["folder_file_count", "delete_folder"])
    test(`a Retry that stops leaves a banner shown as it ran (${kind}, ${during})`, async () => {
      const { retry } = await kept();
      await recording(
        async () => {
          await retry.click();
          await expect.poll(getNews).toMatchObject(wentNews(kind, "Cairo’s 1 file"));
          expect(getReport()).toBe(TRAM);
        },
        (cmd) => {
          if (cmd === during) showReport(TRAM);
        },
      );
    });

  test(`a Retry that nothing went in says why, and keeps its banner (${kind})`, async () => {
    const { retry, pyramid } = await kept();
    const banner = getReport();
    await moveItems([pyramid.id], 4);
    await retry.click();
    await expect
      .poll(getNews)
      .toMatchObject({ kind: "failed", line: `Could not delete Cairo. ${OPEN}` });
    expect(getReport()).toBe(banner);
  });
}

test("a folder that nothing went from says it could not be deleted, and why", async () => {
  holdOpen([5]);
  await deleteFolderAsking({ id: 5, name: "People" }, getIndex().sources ?? []);
  expect(getNews()).toMatchObject({ kind: "failed", line: `Could not delete People. ${OPEN}` });
  expect(getReport()).toBeNull();
});

for (const kind of KINDS) {
  test(`a delete stopped after a file was refused counts what went (${kind})`, async () => {
    const refused: Stayed = {
      kind: "file",
      id: 9,
      name: "pyramid.jpg",
      at: { kind: "folder", folderId: 6, path: ["Pictures", "Trips", "Cairo"] },
      reason: { kind: "inUse" },
    };
    const act =
      kind === "moveTo"
        ? ({ kind: "move", from: null, to: "Sorting Box", one: null } as const)
        : ({ kind: "delete", from: null, one: null } as const);
    const done: FolderDeleted = {
      kind: "done",
      batch: kind === "permanently" ? null : { batchId: "s1", act, files: 1, folders: 0 },
      report: {
        deleted: false,
        refused: [refused],
        outright: kind === "permanently" ? 1 : 0,
        left: { made: 0, on: {}, files: [] },
      },
      stopped: { kind: "other" },
    };
    await recording(
      async () => {
        await deleteCairo(kind);
        await expect
          .poll(getNews)
          .toMatchObject(wentNews(kind, "1 of Cairo’s 3 files", "Something went wrong."));
        expect(getReport()).toBeNull();
      },
      (cmd) => (cmd === "delete_folder" ? done : undefined),
    );
  });
}
