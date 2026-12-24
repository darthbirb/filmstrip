import { emit } from "@tauri-apps/api/event";
import { beforeEach, expect, test } from "vitest";
import { render } from "vitest-browser-react";

import { type Held, holding } from "../../dev/recording";
import type { FolderDetail } from "../../ipc/bindings/FolderDetail";
import type { ItemDetail } from "../../ipc/bindings/ItemDetail";
import { folderDetail, folderItems, itemDetail } from "../../ipc/commands";
import { detailChanged } from "../grid/folder-detail";
import { loadIndex, resetIndex } from "../navigation/index-store";
import {
  PaneDetailProvider,
  usePaneDetail,
  usePaneFolderDetail,
  usePaneSetDetail,
} from "./pane-detail";
import { addToPane, getPaneSet, showFolderInPane, showInPane } from "./pane-store";

// What the pane shows when two reads of the same thing are under way at once, and in which order
// they end. Against the dev mock: Cairo (6) holds felucca.mp4, pyramid.jpg and sphinx.jpg.

function Shown() {
  const item = usePaneDetail();
  const folder = usePaneFolderDetail();
  const set = usePaneSetDetail();
  return (
    <>
      <output data-testid="item">
        {item.status === "ready" ? item.item.diskName : said(item)}
      </output>
      <output data-testid="folder">
        {folder.status === "ready" ? folder.detail.note : said(folder)}
      </output>
      <output data-testid="set">{set?.map((one) => one.diskName).join(" ")}</output>
    </>
  );
}
const said = (shown: { status: string; path?: string | null }) =>
  shown.status === "gone" ? `gone from ${shown.path}` : shown.status;

const shown = (what: "item" | "folder" | "set") =>
  document.querySelector(`[data-testid='${what}']`)?.textContent;
const pane = () =>
  render(
    <PaneDetailProvider>
      <Shown />
    </PaneDetailProvider>,
  );

let pyramid: ItemDetail;
let sphinx: ItemDetail;
let felucca: ItemDetail;
let people: FolderDetail;

beforeEach(async () => {
  showInPane(null);
  resetIndex();
  await loadIndex();
  const named = new Map((await folderItems(6)).map((row) => [row.diskName, row.id]));
  const detail = async (name: string) =>
    (await itemDetail(named.get(name) ?? -1)) as unknown as ItemDetail;
  pyramid = await detail("pyramid.jpg");
  sphinx = await detail("sphinx.jpg");
  felucca = await detail("felucca.mp4");
  people = (await folderDetail(5)) as FolderDetail;
});

/** The next read of what the pane shows, begun by background work's report. */
async function nextRead(held: Held[]) {
  const before = held.length;
  await emit("job-progress", null);
  await expect.poll(() => held.length).toBe(before + 1);
  return held.at(-1) as Held;
}
/** The one read under way once the pane has been asked for something. */
async function firstRead(held: Held[]) {
  await expect.poll(() => held.length).toBeGreaterThan(0);
  return held.at(-1) as Held;
}

const called = (diskName: string): ItemDetail => ({ ...pyramid, diskName });

async function onPyramid(work: (older: Held, newer: Held, held: Held[]) => Promise<void>) {
  await holding("item_detail", async (held) => {
    showInPane(pyramid.id);
    await pane();
    const older = await firstRead(held);
    await work(older, await nextRead(held), held);
  });
}

test("a file's older read that ends last leaves the newer one's details", () =>
  onPyramid(async (older, newer) => {
    await newer.answer(called("newer.jpg"));
    await expect.poll(() => shown("item")).toBe("newer.jpg");
    await older.answer(called("older.jpg"));
    expect(shown("item")).toBe("newer.jpg");
  }));

test("a file's reads that end in order each show", () =>
  onPyramid(async (older, newer) => {
    await older.answer(called("older.jpg"));
    await expect.poll(() => shown("item")).toBe("older.jpg");
    await newer.answer(called("newer.jpg"));
    await expect.poll(() => shown("item")).toBe("newer.jpg");
  }));

test("an overtaken read never says the file has gone, whether it found none or failed", () =>
  onPyramid(async (older, newer, held) => {
    const newest = await nextRead(held);
    await newest.answer(called("newest.jpg"));
    await expect.poll(() => shown("item")).toBe("newest.jpg");
    await older.answer(null);
    await newer.fail();
    expect(shown("item")).toBe("newest.jpg");
  }));

test("a read overtaken while it asks where the file was does not say it has gone", () =>
  onPyramid(async (older, newer) => {
    await holding("item_path", async (paths) => {
      await older.answer(null);
      await expect.poll(() => paths.length).toBe(1);
      await newer.answer(called("newer.jpg"));
      await expect.poll(() => shown("item")).toBe("newer.jpg");
      await paths[0]?.answer("D:\\was\\here.jpg");
      expect(shown("item")).toBe("newer.jpg");
    });
  }));

test("a file's newer read that fails leaves the older one's details, whichever ends first", async () => {
  await onPyramid(async (older, newer, held) => {
    await newer.fail();
    expect(shown("item")).toBe("loading");
    await older.answer(called("older.jpg"));
    await expect.poll(() => shown("item")).toBe("older.jpg");

    const next = await nextRead(held);
    const last = await nextRead(held);
    await next.answer(called("next.jpg"));
    await last.fail();
    expect(shown("item")).toBe("next.jpg");
  });
});

test("a file's read that fails on its own, or after the older one failed, says it has gone", () =>
  onPyramid(async (older, newer, held) => {
    await newer.fail();
    await older.fail();
    await expect.poll(() => shown("item")).toMatch(/^gone from /);

    await (await nextRead(held)).answer(called("back.jpg"));
    await expect.poll(() => shown("item")).toBe("back.jpg");
    await (await nextRead(held)).fail();
    await expect.poll(() => shown("item")).toMatch(/^gone from /);
  }));

test("a file's older read that fails first says it has gone until the newer one ends", () =>
  onPyramid(async (older, newer) => {
    await older.fail();
    await expect.poll(() => shown("item")).toMatch(/^gone from /);
    await newer.answer(called("newer.jpg"));
    await expect.poll(() => shown("item")).toBe("newer.jpg");
  }));

test("a read of the file before never shows under the one chosen, which it leaves up till then", () =>
  onPyramid(async (older, newer, held) => {
    await older.answer(called("first.jpg"));
    await expect.poll(() => shown("item")).toBe("first.jpg");
    showInPane(sphinx.id);
    await expect.poll(() => held.length).toBe(3);
    await newer.answer(called("late.jpg"));
    expect(shown("item")).toBe("first.jpg");
    await held[2]?.answer(sphinx);
    await expect.poll(() => shown("item")).toBe("sphinx.jpg");
  }));

for (const [ends, end] of [
  ["found none", (late: Held) => late.answer(null)],
  ["failed", (late: Held) => late.fail()],
] as const) {
  test(`a late read of the file before that ${ends} does not say the one chosen has gone`, () =>
    holding("item_detail", async (held) => {
      showInPane(pyramid.id);
      await pane();
      const late = await firstRead(held);
      showInPane(sphinx.id);
      await expect.poll(() => held.length).toBe(2);
      await held[1]?.answer(sphinx);
      await expect.poll(() => shown("item")).toBe("sphinx.jpg");
      await end(late);
      expect(shown("item")).toBe("sphinx.jpg");
    }));
}

const titled = (note: string): FolderDetail => ({ ...people, note });

async function onPeople(work: (older: Held, newer: Held, held: Held[]) => Promise<void>) {
  await holding("folder_detail", async (held) => {
    showFolderInPane(5, 1);
    await pane();
    const older = await firstRead(held);
    await work(older, await nextRead(held), held);
  });
}

test("a folder's older read that ends last leaves the newer one's, gone or failed or not", () =>
  onPeople(async (older, newer, held) => {
    const third = await nextRead(held);
    const newest = await nextRead(held);
    await newest.answer(titled("Newest"));
    await expect.poll(() => shown("folder")).toBe("Newest");
    await older.answer(titled("Older"));
    await newer.answer(null);
    await third.fail();
    expect(shown("folder")).toBe("Newest");
  }));

test("a folder's newer read that fails leaves the older one's, whichever ends first", () =>
  onPeople(async (older, newer, held) => {
    await newer.fail();
    expect(shown("folder")).toBe("loading");
    await older.answer(titled("Older"));
    await expect.poll(() => shown("folder")).toBe("Older");

    const next = await nextRead(held);
    const last = await nextRead(held);
    await next.answer(titled("Next"));
    await last.fail();
    expect(shown("folder")).toBe("Next");

    await (await nextRead(held)).fail();
    await expect.poll(() => shown("folder")).toMatch(/^gone from .*People$/);
  }));

test("a folder's read shows though a change to it began another", () =>
  onPeople(async (older, newer, held) => {
    detailChanged();
    await expect.poll(() => held.length).toBe(3);
    await older.answer(titled("Older"));
    await expect.poll(() => shown("folder")).toBe("Older");
    await held[2]?.answer(titled("Changed"));
    await expect.poll(() => shown("folder")).toBe("Changed");
    await newer.answer(titled("Newer"));
    expect(shown("folder")).toBe("Changed");
  }));

test("a folder is read again when the index is", () =>
  onPeople(async (_older, _newer, held) => {
    await loadIndex();
    await expect.poll(() => held.length).toBe(3);
  }));

test("a read of the folder before never shows under the one chosen", () =>
  onPeople(async (older, newer, held) => {
    await older.answer(titled("People"));
    await expect.poll(() => shown("folder")).toBe("People");
    showFolderInPane(4, 1);
    await expect.poll(() => held.length).toBe(3);
    await held[2]?.answer({ ...titled("Trips"), id: 4 });
    await expect.poll(() => shown("folder")).toBe("Trips");
    await newer.answer(titled("Late"));
    expect(shown("folder")).toBe("Trips");
  }));

test("a late read of the folder before that failed takes nothing from the one chosen", () =>
  holding("folder_detail", async (held) => {
    showFolderInPane(5, 1);
    await pane();
    const late = await firstRead(held);
    showFolderInPane(4, 1);
    await expect.poll(() => held.length).toBe(2);
    await held[1]?.answer({ ...titled("Trips"), id: 4 });
    await expect.poll(() => shown("folder")).toBe("Trips");
    await late.fail();
    expect(shown("folder")).toBe("Trips");
  }));

test("a pane emptied of its folder asks for it no more", () =>
  holding("folder_detail", async (held) => {
    showFolderInPane(5, 1);
    await pane();
    await (await firstRead(held)).answer(people);
    showInPane(null);
    await expect.poll(() => shown("folder")).toBe("empty");
    await loadIndex();
    detailChanged();
    await loadIndex();
    showFolderInPane(4, 1);
    await expect.poll(() => held.at(-1)?.args).toEqual({ folderId: 4 });
    expect(held).toHaveLength(2);
  }));

async function onThree(work: (older: Held, newer: Held, held: Held[]) => Promise<void>) {
  await holding("items_detail", async (held) => {
    showInPane(pyramid.id);
    addToPane([sphinx.id, felucca.id], null);
    await pane();
    const older = await firstRead(held);
    await work(older, await nextRead(held), held);
  });
}
const three = () => [pyramid, sphinx, felucca];
const ALL = "pyramid.jpg sphinx.jpg felucca.mp4";

test("a set's older read that ends last takes no file out, whatever it found", () =>
  onThree(async (older, newer, held) => {
    const newest = await nextRead(held);
    await newest.answer(three());
    await expect.poll(() => shown("set")).toBe(ALL);
    await older.answer([null, { ...sphinx, folderId: 5 }, felucca]);
    await newer.fail();
    expect(shown("set")).toBe(ALL);
    expect(getPaneSet()).toHaveLength(3);
  }));

test("a set's newer read that fails leaves the older one's files, whichever ends first", () =>
  onThree(async (older, newer, held) => {
    await newer.fail();
    expect(getPaneSet()).toHaveLength(3);
    await older.answer(three());
    await expect.poll(() => shown("set")).toBe(ALL);

    const next = await nextRead(held);
    const last = await nextRead(held);
    await next.answer(three());
    await last.fail();
    expect(shown("set")).toBe(ALL);
    expect(getPaneSet()).toHaveLength(3);
  }));

test("a read of the set before never shows under the one chosen", () =>
  onThree(async (older, newer, held) => {
    await older.answer(three());
    await expect.poll(() => shown("set")).toBe(ALL);
    showInPane(sphinx.id);
    addToPane([felucca.id], null);
    await expect.poll(() => held.length).toBe(3);
    await newer.answer([null, null, null]);
    expect(getPaneSet()).toHaveLength(2);
    await held[2]?.answer([sphinx, felucca]);
    await expect.poll(() => shown("set")).toBe("sphinx.jpg felucca.mp4");
  }));

test("a late read of the set before that failed takes no file out of the one chosen", () =>
  holding("items_detail", async (held) => {
    showInPane(pyramid.id);
    addToPane([sphinx.id, felucca.id], null);
    await pane();
    const late = await firstRead(held);
    showInPane(sphinx.id);
    addToPane([felucca.id], null);
    await expect.poll(() => held.length).toBe(2);
    await held[1]?.answer([sphinx, felucca]);
    await expect.poll(() => shown("set")).toBe("sphinx.jpg felucca.mp4");
    await late.fail();
    expect(shown("set")).toBe("sphinx.jpg felucca.mp4");
    expect(getPaneSet()).toEqual([sphinx.id, felucca.id]);
  }));
