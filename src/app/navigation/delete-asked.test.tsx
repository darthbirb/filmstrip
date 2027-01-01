import { beforeEach, expect, test } from "vitest";
import { userEvent } from "vitest/browser";
import { render } from "vitest-browser-react";

import { onDriveWithoutBin, refuseRecycling, resetBin } from "../../dev/mock";
import { ITEMS, invalid, items, recount } from "../../dev/mock/library";
import { recording, theMock } from "../../dev/recording";
import type { FolderDeleted } from "../../ipc/bindings/FolderDeleted";
import {
  folderChildren,
  folderItems,
  folderToDelete,
  moveItems,
  renameFolder,
  undoLast,
} from "../../ipc/commands";
import { updatePreferences } from "../preferences";
import { ReportBanner } from "../undo/ReportBanner";
import { getReport, type Report, showReport } from "../undo/report-store";
import { DeleteQuestion, deleteFolderAsking, resetDeleteQuestion } from "./delete-folder";
import { Foot } from "./Foot";
import { getNews, setNews } from "./foot-slot";
import { getIndex, loadIndex, resetIndex } from "./index-store";

// Files that come and go while a folder's question is open. Against the dev mock: Cairo (6), in
// Trips (4), holds three files, or twelve for a delete on the queue; Trips holds two files of its
// own, People (5) is empty, and Incoming (2) is the sorting source.

const CAIRO = { id: 6, name: "Cairo" };
const TRIPS = { id: 4, name: "Trips" };
const PEOPLE = { id: 5, name: "People" };
const USB = "USB Drive (E:)";
const OWN = ["felucca.mp4", "pyramid.jpg", "sphinx.jpg"];
const NEW = ["hotel.jpg", "boarding-pass.png"] as const;
/** Another action's banner. */
const TRAM: Report = {
  sentence: "tram.jpg could not go to People",
  rows: [],
  retry: async () => false,
};

type Kind = "trash" | "permanently";
const KINDS = ["trash", "permanently"] as const;
const ANSWER = { trash: "Delete Files Too", permanently: "Delete Files Permanently" };

const names = async (folderId = 6) =>
  (await folderItems(folderId)).map((row) => row.diskName).sort();

const stands = async (id = 6, parent = 4) =>
  (await folderChildren(parent)).some((child) => child.id === id);

const press = (folder = CAIRO) => deleteFolderAsking(folder, getIndex().sources ?? []);

const deletes = (calls: [string, unknown][]) => calls.filter(([cmd]) => cmd === "delete_folder");

/** Has Cairo hold `count` files, each on a drive with no Recycle Bin to delete them permanently. */
function hold(count: number, kind: Kind = "trash") {
  const more = Array.from({ length: count - OWN.length }, (_, n) => `more-${n}.jpg`);
  ITEMS[6] = items(6, [...OWN, ...more]);
  recount();
  if (kind === "permanently")
    onDriveWithoutBin(
      ITEMS[6].map((row) => row.id),
      USB,
    );
}

beforeEach(async () => {
  resetBin();
  resetDeleteQuestion();
  while (await undoLast()) {}
  hold(OWN.length);
  setNews(null);
  showReport(null);
  updatePreferences({ deleteInto: undefined });
  resetIndex();
  await loadIndex();
});

function Harness() {
  return (
    <div style={{ width: 760 }}>
      <button type="button">Cairo’s row</button>
      <DeleteQuestion />
      <ReportBanner />
      <Foot />
    </div>
  );
}

/** Puts one of Trips' own files in a folder, on Cairo's drive. */
async function arrive(name: (typeof NEW)[number], kind: Kind = "trash", into = 6) {
  const file = (await folderItems(4)).find((row) => row.diskName === name);
  if (!file) throw new Error(`the mock has no ${name} in Trips`);
  await moveItems([file.id], into);
  if (kind === "permanently") onDriveWithoutBin([file.id], USB);
}

/** Asks to delete Cairo from its row, and has its question up. */
async function asked(kind: Kind = "trash") {
  const screen = await render(<Harness />);
  const row = screen.getByRole("button", { name: "Cairo’s row" });
  await row.click();
  await press();
  const question = screen.getByRole("region", { name: /holds/ });
  await expect.element(question).toBeVisible();
  return {
    screen,
    row,
    question,
    holds: (what: string) =>
      screen.getByRole("region", { name: `Cairo holds ${what}. Where should they go?` }),
    answer: screen.getByRole("button", { name: ANSWER[kind] }),
    move: screen.getByRole("button", { name: "Move Files to Sorting Box" }),
  };
}

/**
 * Runs `work` with every call of `held` waiting, as on a very large folder: each entry in `waiting`
 * lets one go on.
 */
async function holding(
  held: string,
  work: (waiting: (() => void)[], calls: [string, unknown][]) => Promise<void>,
) {
  const mock = theMock();
  const waiting: (() => void)[] = [];
  await recording(
    (calls) => work(waiting, calls),
    (cmd, args) => {
      if (cmd !== held) return undefined;
      const { promise, resolve } = Promise.withResolvers<void>();
      waiting.push(resolve);
      return promise.then(() => mock(cmd, args));
    },
  );
}

for (const kind of KINDS) {
  for (const count of [3, 12]) {
    test(`a file added while the question is open has it asked again (${kind}, ${count})`, async () => {
      hold(count, kind);
      const { holds, answer } = await asked(kind);
      await expect.element(holds(`${count} files`)).toBeVisible();
      let queued: FolderDeleted | undefined;
      await recording(
        async (calls) => {
          for (const [more, name] of NEW.entries()) {
            await arrive(name, kind);
            await answer.click();
            await expect.element(holds(`${count + more + 1} files`)).toBeVisible();
            expect(deletes(calls)).toHaveLength(more + 1);
            expect(await names()).toHaveLength(count + more + 1);
          }
          const now = await folderToDelete(6);
          expect(now.asked.files).toHaveLength(count + 2);
          if (count > 10) queued = { kind: "started", jobId: 70 };
          await answer.click();
          await expect.poll(() => deletes(calls)).toHaveLength(3);
          expect(deletes(calls).at(-1)).toEqual([
            "delete_folder",
            { folderId: 6, contents: { kind }, asked: now.asked },
          ]);
        },
        (cmd) => (cmd === "delete_folder" ? queued : undefined),
      );
      if (queued) return;
      await expect.poll(() => stands()).toBe(false);
      const forGood = kind === "permanently" ? " permanently" : "";
      await expect.poll(getNews).toMatchObject({
        line: `Deleted Cairo and its 5 files${forGood}.`,
      });
    });
  }

  test(`a file gone since the question was asked does not have it asked again (${kind})`, async () => {
    hold(3, kind);
    const { question, answer } = await asked(kind);
    const [felucca] = await folderItems(6);
    await moveItems([felucca?.id ?? 0], 4);
    await answer.click();
    await expect.poll(() => stands()).toBe(false);
    const forGood = kind === "permanently" ? " permanently" : "";
    await expect.poll(getNews).toMatchObject({ line: `Deleted Cairo and its 2 files${forGood}.` });
    expect(question.query()).toBeNull();
  });

  test(`cancelling the question asked again deletes nothing and gives the row the focus (${kind})`, async () => {
    hold(3, kind);
    const { row, question, holds, answer } = await asked(kind);
    await arrive("hotel.jpg", kind);
    showReport(TRAM);
    await answer.click();
    await expect.element(holds("4 files")).toBeVisible();
    const cancel = question.getByRole("button", { name: "Cancel" });
    await expect.element(kind === "permanently" ? cancel : question).toHaveFocus();

    await userEvent.keyboard("{Escape}");
    await expect.poll(() => question.query()).toBeNull();
    await expect.element(row).toHaveFocus();
    expect(await names()).toHaveLength(4);
    expect(getNews()).toBeNull();
    expect(getReport()).toBe(TRAM);
  });

  test(`a double click on an answer never answers the question asked again (${kind})`, async () => {
    hold(3, kind);
    const { holds, answer } = await asked(kind);
    await arrive("hotel.jpg", kind);
    await recording(async (calls) => {
      await answer.dblClick({ delay: 150 });
      await expect.element(holds("4 files")).toBeVisible();
      expect(deletes(calls)).toHaveLength(1);
    });
    expect(await names()).toHaveLength(4);
  });
}

test("the question asked again warns of a drive with no Recycle Bin the new file is on", async () => {
  const { screen, question, holds, answer } = await asked();
  const warning = screen.getByText(/^USB Drive \(E:\) has no Recycle Bin\./);
  expect(warning.query()).toBeNull();
  await arrive("hotel.jpg", "permanently");
  await answer.click();
  await expect.element(holds("4 files")).toBeVisible();
  await expect.element(warning).toBeVisible();
  await expect.element(question.getByRole("button", { name: "Cancel" })).toHaveFocus();
  expect(await names()).toHaveLength(4);
});

test("a question that comes up late waits for another folder's to be put away", async () => {
  const { screen, question, answer } = await asked();
  const sources = getIndex().sources ?? [];
  const mock = theMock();
  const read = Promise.withResolvers<void>();
  await recording(
    async (calls) => {
      await arrive("hotel.jpg");
      await answer.click();
      await expect.poll(() => calls.map(([cmd]) => cmd)).toContain("folder_to_delete");
      await deleteFolderAsking(TRIPS, sources);
      await expect.element(question).toHaveAccessibleName(/^Trips holds/);
      read.resolve();
      await arrive("boarding-pass.png");
      await expect.element(question).toHaveAccessibleName(/^Trips holds/);
      expect(deletes(calls)).toHaveLength(1);
    },
    (cmd, args) =>
      cmd === "folder_to_delete" && (args as { folderId: number }).folderId === CAIRO.id
        ? read.promise.then(() => mock(cmd, args))
        : undefined,
  );
  await userEvent.keyboard("{Escape}");
  await expect.element(question).toHaveAccessibleName("Cairo holds 5 files. Where should they go?");
  await screen.getByRole("button", { name: "Cancel" }).click();
  await expect.poll(() => question.query()).toBeNull();
  expect(await names()).toHaveLength(5);
});

test("asking about another folder puts the question that is up away at once", async () => {
  const { question } = await asked();
  const mock = theMock();
  const read = Promise.withResolvers<void>();
  await recording(
    async () => {
      const asking = deleteFolderAsking(TRIPS, getIndex().sources ?? []);
      await expect.poll(() => question.query()).toBeNull();
      read.resolve();
      await asking;
    },
    (cmd, args) =>
      cmd === "folder_to_delete" ? read.promise.then(() => mock(cmd, args)) : undefined,
  );
  await expect.element(question).toHaveAccessibleName(/^Trips holds/);
});

test("a folder renamed while its question is open goes by its name now", async () => {
  const { screen, answer } = await asked();
  await renameFolder(6, "Egypt 2019");
  await arrive("hotel.jpg");
  await answer.click();
  const again = screen.getByRole("region", {
    name: "Egypt 2019 holds 4 files. Where should they go?",
  });
  await expect.element(again).toBeVisible();
  await answer.click();
  await expect.poll(() => stands()).toBe(false);
  await expect.poll(getNews).toMatchObject({ line: "Deleted Egypt 2019 and its 4 files." });
});

test("answering about a folder gone since says so and asks nothing", async () => {
  const { question, answer } = await asked();
  const notIndexed = { kind: "refused", reason: { kind: "notIndexed" } };
  await recording(
    async () => {
      await answer.click();
      await expect.poll(getNews).toMatchObject({
        kind: "failed",
        line: "Could not delete Cairo. No longer in the index.",
      });
    },
    (cmd) => (cmd === "delete_folder" ? Promise.reject(notIndexed) : undefined),
  );
  expect(question.query()).toBeNull();
});

test("moving the files to the Sorting Box asks again about a new one, unless always", async () => {
  const { screen, question, holds, move } = await asked();
  await arrive("hotel.jpg");
  await move.click();
  await expect.element(holds("4 files")).toBeVisible();
  expect(await names()).toHaveLength(4);

  await arrive("boarding-pass.png");
  await screen.getByRole("checkbox", { name: "Move Without Asking Next Time" }).click();
  await move.click();
  await expect.poll(() => stands()).toBe(false);
  expect(question.query()).toBeNull();
  expect(await names(2)).toEqual(expect.arrayContaining([...OWN, ...NEW]));
});

test("a standing answer asks nothing, whatever the folder holds by then", async () => {
  updatePreferences({ deleteInto: 2 });
  const screen = await render(<Harness />);
  const mock = theMock();
  let arrived = false;
  await recording(
    async (calls) => {
      await deleteFolderAsking(CAIRO, getIndex().sources ?? []);
      const contents = { kind: "moveTo", sourceId: 2 };
      expect(deletes(calls)).toEqual([["delete_folder", { folderId: 6, contents, asked: null }]]);
      expect(calls.map(([cmd]) => cmd)).not.toContain("folder_to_delete");
    },
    (cmd, args) => {
      if (cmd !== "delete_folder" || arrived) return undefined;
      arrived = true;
      return arrive("hotel.jpg").then(() => mock(cmd, args));
    },
  );
  expect(await stands()).toBe(false);
  expect(screen.getByRole("region", { name: /holds/ }).query()).toBeNull();
  expect(await names(2)).toEqual(expect.arrayContaining([...OWN, "hotel.jpg"]));
});

for (const always of [false, true]) {
  test(`an empty folder that has gained a file never takes it, always moving ${always}`, async () => {
    if (always) updatePreferences({ deleteInto: 2 });
    const screen = await render(<Harness />);
    const mock = theMock();
    let arrived = false;
    await recording(
      () => deleteFolderAsking(PEOPLE, getIndex().sources ?? []),
      (cmd, args) => {
        if (cmd !== "delete_folder" || arrived) return undefined;
        arrived = true;
        return arrive("hotel.jpg", "trash", 5).then(() => mock(cmd, args));
      },
    );
    const holds = screen.getByRole("region", { name: "People holds 1 file. Where should it go?" });
    if (always) {
      expect(holds.query()).toBeNull();
      expect(await names(2)).toContain("hotel.jpg");
    } else {
      await expect.element(holds).toBeVisible();
      expect(await names(5)).toEqual(["hotel.jpg"]);
    }
    expect(await stands(5, 1)).toBe(!always);
  });
}

test("an empty folder whose file comes and goes is given up on, never tried without end", async () => {
  const unasked: FolderDeleted = { kind: "unasked" };
  await recording(
    async (calls) => {
      await deleteFolderAsking(PEOPLE, getIndex().sources ?? []);
      expect(deletes(calls)).toHaveLength(2);
    },
    (cmd, args) => {
      if (cmd !== "delete_folder") return undefined;
      return (args as { asked: unknown }).asked ? unasked : invalid();
    },
  );
  expect(getNews()).toMatchObject({
    kind: "failed",
    line: "Could not delete People. Something went wrong.",
  });
  expect(await stands(5, 1)).toBe(true);
});

for (const [what, folder, into, held] of [
  ["its question", CAIRO, undefined, "folder_to_delete"],
  ["an empty folder", PEOPLE, undefined, "folder_to_delete"],
  ["the standing answer", CAIRO, 2, "folder_file_count"],
] as const) {
  test(`a banner that comes up while the folder is read stays, for ${what}`, async () => {
    updatePreferences({ deleteInto: into });
    await render(<Harness />);
    showReport({ ...TRAM, sentence: "hotel.jpg could not go to People" });
    await holding(held, async (waiting) => {
      const pressed = press(folder);
      showReport(TRAM);
      for (const go of waiting) go();
      if (folder === CAIRO && !into) await pressed;
      else {
        await expect.poll(() => waiting.length).toBeGreaterThan(0);
        for (const go of waiting) go();
        await expect.poll(() => stands(folder.id, folder === CAIRO ? 4 : 1)).toBe(false);
      }
    });
    expect(getReport()).toBe(TRAM);
  });
}

for (const [ends, count] of [
  ["answered", 3],
  ["answered", 12],
  ["cancelled", 3],
  ["still up as a file arrives", 3],
] as const) {
  test(`Delete pressed twice asks once, the question ${ends} (${count})`, async () => {
    hold(count);
    const screen = await render(<Harness />);
    const question = screen.getByRole("region", { name: /holds/ });
    let queued: FolderDeleted | undefined;
    const mock = theMock();
    await recording(
      () =>
        holding("folder_to_delete", async (waiting, calls) => {
          void press();
          void press();
          await expect.poll(() => waiting.length).toBeGreaterThan(0);
          waiting[0]?.();
          await expect
            .element(question)
            .toHaveAccessibleName(`Cairo holds ${count} files. Where should they go?`);
          if (ends === "answered") {
            if (count > 10) queued = { kind: "started", jobId: 71 };
            await screen.getByRole("button", { name: ANSWER.trash }).click();
            await expect.poll(() => deletes(calls)).toHaveLength(1);
            if (!queued) await expect.poll(() => stands()).toBe(false);
          } else if (ends === "cancelled") {
            await screen.getByRole("button", { name: "Cancel" }).click();
            await expect.poll(() => question.query()).toBeNull();
          } else await arrive("hotel.jpg");
          expect(waiting).toHaveLength(1);
        }),
      (cmd, args) => (cmd === "delete_folder" ? (queued ?? mock(cmd, args)) : undefined),
    );
    if (ends === "still up as a file arrives") {
      await expect
        .element(question)
        .toHaveAccessibleName("Cairo holds 3 files. Where should they go?");
      return;
    }
    expect(question.query()).toBeNull();
    if (ends === "answered" && count === 3) {
      expect(getNews()).toMatchObject({ line: "Deleted Cairo and its 3 files." });
    }
  });
}

test("Delete on a folder whose question is up changes nothing in it", async () => {
  const { question, answer } = await asked();
  await arrive("hotel.jpg");
  await recording(async (calls) => {
    await press();
    expect(calls).toEqual([]);
    await expect
      .element(question)
      .toHaveAccessibleName("Cairo holds 3 files. Where should they go?");
    await answer.click();
    await expect
      .element(question)
      .toHaveAccessibleName("Cairo holds 4 files. Where should they go?");
  });
  await press();
  await expect.element(question).toHaveAccessibleName("Cairo holds 4 files. Where should they go?");
});

test("Delete asks again after an error, a cancel and an answer that failed", async () => {
  const screen = await render(<Harness />);
  const question = screen.getByRole("region", {
    name: "Cairo holds 3 files. Where should they go?",
  });
  const inUse = { kind: "refused", reason: { kind: "inUse" } };
  const failing = (what: string, work: () => Promise<void>) =>
    recording(work, (cmd) => (cmd === what ? Promise.reject(inUse) : undefined));

  await failing("folder_to_delete", () => press());
  expect(getNews()).toMatchObject({ line: "Could not delete Cairo. It is open in another app." });
  expect(question.query()).toBeNull();

  await press();
  await expect.element(question).toBeVisible();
  await screen.getByRole("button", { name: "Cancel" }).click();
  await expect.poll(() => question.query()).toBeNull();

  await press();
  await expect.element(question).toBeVisible();
  setNews(null);
  await failing("delete_folder", async () => {
    await screen.getByRole("button", { name: ANSWER.trash }).click();
    await expect.poll(getNews).toMatchObject({ kind: "failed" });
  });
  expect(question.query()).toBeNull();

  await press();
  await expect.element(question).toBeVisible();
});

test("Delete on another folder while one is read, then on the first again, brings up the first", async () => {
  const screen = await render(<Harness />);
  const question = screen.getByRole("region", { name: /holds/ });
  await holding("folder_to_delete", async (waiting) => {
    void press();
    await expect.poll(() => waiting.length).toBe(1);
    void press(TRIPS);
    await expect.poll(() => waiting.length).toBe(2);
    waiting[1]?.();
    await expect.element(question).toHaveAccessibleName(/^Trips holds/);

    void press();
    await expect.poll(() => question.query()).toBeNull();
    for (const go of waiting) go();
    await expect
      .element(question)
      .toHaveAccessibleName("Cairo holds 3 files. Where should they go?");
    expect(waiting).toHaveLength(2);
  });
  await userEvent.keyboard("{Escape}");
  await expect.poll(() => question.query()).toBeNull();
  await press();
  await expect.element(question).toHaveAccessibleName("Cairo holds 3 files. Where should they go?");
});

/** Has the Recycle Bin refuse Cairo's files, and its delete kept, with its banner's Retry up. */
async function kept(before: () => Promise<void> = async () => {}) {
  const found = await asked();
  refuseRecycling((ITEMS[6] ?? []).map((row) => row.id));
  await holding("delete_folder", async (waiting) => {
    await found.answer.click();
    await expect.poll(() => waiting.length).toBe(1);
    await before();
    waiting[0]?.();
    await expect.poll(getReport).not.toBeNull();
  });
  refuseRecycling([]);
  return { ...found, retry: found.screen.getByRole("button", { name: "Retry" }) };
}

test("Retry puts another folder's question away at once, and then asks its own", async () => {
  const { question, retry } = await kept(() => press(TRIPS));
  await expect.element(question).toHaveAccessibleName(/^Trips holds/);
  await arrive("hotel.jpg");
  await holding("folder_to_delete", async (waiting) => {
    await retry.click();
    await expect.poll(() => waiting.length).toBe(1);
    expect(question.query()).toBeNull();
    waiting[0]?.();
    await expect
      .element(question)
      .toHaveAccessibleName("Cairo holds 4 files. Where should they go?");
  });
  expect(await names()).toHaveLength(4);
});

const reads = (calls: [string, unknown][]) =>
  calls.filter(([cmd]) => cmd === "folder_to_delete").map(([, args]) => args);

test("a question an answer brings back has each file opened, and the first does not", async () => {
  await recording(async (calls) => {
    const { holds, answer } = await asked();
    await arrive("hotel.jpg");
    await answer.click();
    await expect.element(holds("4 files")).toBeVisible();
    expect(reads(calls)).toEqual([
      { folderId: 6, again: false },
      { folderId: 6, again: true },
    ]);
  });
});

test("a question Retry brings up has each file opened", async () => {
  const { holds, retry } = await kept();
  await arrive("hotel.jpg");
  await recording(async (calls) => {
    await retry.click();
    await expect.element(holds("4 files")).toBeVisible();
    expect(reads(calls)).toEqual([{ folderId: 6, again: true }]);
  });
});

test("Retry does nothing while its folder is read for Delete", async () => {
  const { question, retry } = await kept();
  await holding("folder_to_delete", async (waiting, calls) => {
    void press();
    await expect.poll(() => waiting.length).toBe(1);
    await retry.click();
    expect(calls.map(([cmd]) => cmd)).toEqual(["folder_to_delete"]);
    waiting[0]?.();
    await expect
      .element(question)
      .toHaveAccessibleName("Cairo holds 3 files. Where should they go?");
  });
  expect(await names()).toEqual(OWN);
});

for (const what of ["an answer", "Retry"]) {
  test(`Delete does nothing while ${what} about its folder is carried out`, async () => {
    const { question, answer, retry } =
      what === "Retry" ? await kept() : { ...(await asked()), retry: null };
    await holding("delete_folder", async (waiting, calls) => {
      await (retry ?? answer).click();
      await expect.poll(() => waiting.length).toBe(1);
      const before = calls.length;
      await press();
      expect(calls).toHaveLength(before);
      waiting[0]?.();
      await expect.poll(() => stands()).toBe(false);
    });
    await expect.poll(getNews).toMatchObject({ line: "Deleted Cairo and its 3 files." });
    expect(question.query()).toBeNull();
  });
}
