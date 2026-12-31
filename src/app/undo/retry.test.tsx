import { afterEach, beforeAll, beforeEach, expect, test } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-react";

import { failCommand, holdBack, makeOutside } from "../../dev/mock";
import { type Held, holding, recording, theMock } from "../../dev/recording";
import type { Batch } from "../../ipc/bindings/Batch";
import type { Stayed } from "../../ipc/bindings/Stayed";
import {
  createFolder,
  folderChildren,
  folderItems,
  renameItem,
  trashItems,
  undoLast,
} from "../../ipc/commands";
import { whenLibraryChanges } from "../library";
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

// A copy's Retry sends one command for each folder. Here Trips (4) had tram.jpg and dhow.jpg left
// out, and Cairo (6) in it quay.jpg.
const out = (name: string, into: number): Stayed => ({
  ...{ kind: "file", id: 0, name, reason: { kind: "inUse" } },
  at: { kind: "outside", dir: "C:\\Users\\Ana\\Downloads", into },
});
const [tram, dhow, quay] = [out("tram.jpg", 4), out("dhow.jpg", 4), out("quay.jpg", 6)];

/** A copy into Trips or Cairo as its end is heard, with what it left out and how many came in. */
function ended(jobId: number, to: "Trips" | "Cairo", refused: Stayed[], came = 0) {
  const act: Batch["act"] = { kind: "copy", to, one: null, folder: null, folders: 0 };
  return afterCopied({
    ...{ jobId, folderId: to === "Trips" ? 4 : 6, to, whole: came + refused.length, refused },
    batch: came > 0 ? { batchId: `copy-${jobId}`, act, files: came, folders: 0 } : null,
    ...{ cancelled: false, stopped: null },
  });
}

const started = (jobId: number, to: string) => ({
  ...{ kind: "started", jobId, to, carried: { files: 1, folders: 0 } },
});
const banner = () => {
  const report = getReport();
  return report && { sentence: report.sentence, names: report.rows.map((row) => row.name) };
};
/** What the commands held asked for: each folder, and the names sent to it. */
const asked = (held: readonly Held[]) =>
  held.map(({ args }) => {
    const { folderId, paths } = args as { folderId: number; paths: string[] };
    return [folderId, ...paths.map((path) => path.split("\\").at(-1))];
  });

/** The banner of the three left out, its Retry pressed twice, and the two commands it sent held. */
async function retried(work: (trips: Held, cairo: Held, all: Held[]) => Promise<void>) {
  await ended(90, "Trips", [tram, dhow, quay], 1);
  expect(banner()?.sentence).toBe("1 of 4 files came into Trips");
  const screen = await render(<ReportBanner />);
  await holding("drop_files", async (held) => {
    await screen.getByRole("button", { name: "Retry" }).dblClick();
    await expect.poll(() => held.length).toBe(2);
    const [trips, cairo] = held;
    if (!trips || !cairo) throw new Error("two folders were not asked for");
    expect(asked(held)).toEqual([
      [4, "tram.jpg", "dhow.jpg"],
      [6, "quay.jpg"],
    ]);
    await work(trips, cairo, held);
  });
}

/** A copy's end heard while an answer is still out, as far as it goes until that comes. */
async function early(end: () => Promise<void>) {
  const read = Promise.withResolvers<void>();
  const stop = whenLibraryChanges(read.resolve);
  const over = end();
  await read.promise;
  stop();
  await new Promise((resolve) => setTimeout(resolve));
  expect(banner()?.sentence, "nothing said yet").toBe("1 of 4 files came into Trips");
  return { over };
}

// When the copy into Trips is heard to end: by Cairo's refusal, and by its own answer.
const ORDERS: [string, (trips: Held, cairo: Held, end: () => Promise<void>) => Promise<void>][] = [
  [
    "after the other folder is refused",
    async (trips, cairo, end) => {
      await trips.answer(started(91, "Trips"));
      await cairo.fail();
      await end();
    },
  ],
  [
    "before the other folder is refused",
    async (trips, cairo, end) => {
      await trips.answer(started(91, "Trips"));
      const { over } = await early(end);
      await cairo.fail();
      await over;
    },
  ],
  [
    "before its own answer",
    async (trips, cairo, end) => {
      const { over } = await early(end);
      await cairo.fail();
      await trips.answer(started(91, "Trips"));
      await over;
    },
  ],
];

test.each(ORDERS)(
  "a copy that ends %s leaves the banner what never started, and Retry sends only that",
  async (_, order) => {
    await retried(async (trips, cairo, all) => {
      await order(trips, cairo, () => ended(91, "Trips", [], 2));
      expect(banner()).toEqual({
        sentence: "quay.jpg could not come into Trips",
        names: ["quay.jpg"],
      });
      expect(getNews()).toMatchObject({ line: "Copied 2 files to Trips.", batchId: "copy-91" });

      const retry = page.getByRole("button", { name: "Retry" });
      await retry.dblClick();
      await expect.poll(() => all.length).toBe(3);
      expect(asked(all).at(-1)).toEqual([6, "quay.jpg"]);
      await all[2]?.answer(started(92, "Cairo"));
      expect(banner()).toBeNull();
      expect(all).toHaveLength(3);
      await ended(92, "Cairo", [], 1);
      expect(banner()).toBeNull();
    });
  },
);

test.each(ORDERS)(
  "a copy that ends %s and leaves out a file adds it to what never started",
  async (_, order) => {
    await retried(async (trips, cairo, all) => {
      await order(trips, cairo, () => ended(91, "Trips", [dhow], 1));
      expect(banner()).toEqual({
        sentence: "The 2 files could not come into Trips",
        names: ["quay.jpg", "dhow.jpg"],
      });
      expect(getNews()).toMatchObject({
        line: "Copied 1 of 2 files to Trips. 1 was not copied.",
        batchId: "copy-91",
      });

      await page.getByRole("button", { name: "Retry" }).click();
      await expect.poll(() => all.length).toBe(4);
      expect(asked(all).slice(2)).toEqual([
        [6, "quay.jpg"],
        [4, "dhow.jpg"],
      ]);
      await all[2]?.fail();
      await all[3]?.fail();
    });
  },
);

test("copies that all start and leave files out share one banner", async () => {
  await retried(async (trips, cairo) => {
    await trips.answer(started(91, "Trips"));
    await cairo.answer(started(92, "Cairo"));
    expect(banner(), "all of it sent").toBeNull();
    await ended(92, "Cairo", [quay]);
    expect(banner()?.sentence).toBe("quay.jpg could not come into Cairo");
    await ended(91, "Trips", [dhow], 1);
    expect(banner()).toEqual({
      sentence: "The 2 files could not come into Trips",
      names: ["quay.jpg", "dhow.jpg"],
    });
  });
});

test("a copy still going when what is left is tried again keeps to that Retry's banner", async () => {
  await retried(async (trips, cairo, all) => {
    await trips.answer(started(91, "Trips"));
    await cairo.fail();
    await page.getByRole("button", { name: "Retry" }).click();
    await expect.poll(() => all.length).toBe(3);
    const over = ended(91, "Trips", [dhow], 1);
    await all[2]?.fail();
    await over;
    expect(banner()?.names).toEqual(["quay.jpg", "dhow.jpg"]);
  });
});

test("where no copy starts the banner stays as it was", async () => {
  await retried(async (trips, cairo) => {
    const before = getReport();
    await trips.fail();
    await cairo.fail();
    expect(getReport()).toBe(before);
  });
});

test("a newer act's banner is not taken by what a Retry could not send", async () => {
  await retried(async (trips, cairo) => {
    const newer = { sentence: "2 of 3 files moved to People", rows: [tram] };
    showReport(newer);
    await trips.answer(started(91, "Trips"));
    await cairo.fail();
    await ended(91, "Trips", [], 2);
    expect(getReport()).toBe(newer);
  });
});

test("a banner put away while its Retry is out comes back once, with what was not sent", async () => {
  await retried(async (trips, cairo) => {
    await page.getByRole("button", { name: "Dismiss" }).click();
    await trips.answer(started(91, "Trips"));
    await cairo.fail();
    expect(banner()?.names, "part of it sent").toEqual(["quay.jpg"]);
    await page.getByRole("button", { name: "Dismiss" }).click();
    await ended(91, "Trips", [dhow], 1);
    expect(banner(), "and that is not said again").toEqual({
      sentence: "1 of 2 files came into Trips",
      names: ["dhow.jpg"],
    });
  });
});

test("a banner put away while its Retry is out stays away where nothing was sent", async () => {
  await retried(async (trips, cairo) => {
    await page.getByRole("button", { name: "Dismiss" }).click();
    await trips.fail();
    await cairo.fail();
    expect(banner()).toBeNull();
  });
});

test("another drop's copy takes the banner from what a Retry could not send", async () => {
  await retried(async (trips, cairo) => {
    await trips.answer(started(91, "Trips"));
    await cairo.fail();
    await ended(95, "Cairo", [tram]);
    expect(banner()).toEqual({
      sentence: "tram.jpg could not come into Cairo",
      names: ["tram.jpg"],
    });
  });
});
