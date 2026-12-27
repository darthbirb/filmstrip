import { mockIPC } from "@tauri-apps/api/mocks";
import { beforeEach, expect, test } from "vitest";

import type { FolderEntry } from "../../ipc/bindings/FolderEntry";
import type { FolderNode } from "../../ipc/bindings/FolderNode";
import type { SourceSummary } from "../../ipc/bindings/SourceSummary";
import { getPaneItem, getPaneOrigin, showInPane } from "../pane/pane-store";
import { getPlace, type Place, setPlace } from "../place";
import { ensureChildren, getIndex, loadIndex, refreshIndex, resetIndex } from "./index-store";
import { getOpenFolders } from "./open-folders";

function source(id: number, title: string): SourceSummary {
  return {
    id,
    root: `D:\\${title}`,
    title,
    kind: "library",
    addedAt: 0,
    indexedAt: null,
    rootFolderId: id,
    reachable: true,
    itemCount: 2,
    rootCount: 0,
    childCount: 0,
    totalBytes: 2,
    trashCount: 0,
    favorite: false,
  };
}

const PICTURES = source(1, "Pictures");
const VIDEOS = source(2, "Videos");
let registered: SourceSummary[] = [];

const entry = (id: number, parentId: number | null, title: string): FolderEntry => ({
  id,
  parentId,
  sourceId: 1,
  title,
  itemCount: 0,
  allCount: 0,
});
// Pictures › Trips › Cairo, and People beside Trips.
const TREE = [
  entry(1, null, "Pictures"),
  entry(10, 1, "Trips"),
  entry(11, 10, "Cairo"),
  entry(12, 1, "People"),
];
let folders: FolderEntry[] | null = null;

const holds = new Map<string, Promise<void>>();

/** Keeps a command's next answer, for one folder if named, as it was asked, until let go or failed. */
function hold(cmd: string, folderId?: number) {
  const { promise, resolve, reject } = Promise.withResolvers<void>();
  holds.set(folderId === undefined ? cmd : `${cmd} ${folderId}`, promise);
  return { letGo: () => resolve(), fail: () => reject(new Error("unread")) };
}

// This file answers the IPC itself, so the index can be made to lose a source between two reads.
mockIPC((cmd, args) => {
  const asked = args as { folderId?: number };
  const answer = answerTo(cmd, asked);
  const key = holds.has(cmd) ? cmd : `${cmd} ${asked.folderId}`;
  const held = holds.get(key);
  holds.delete(key);
  return held ? held.then(() => answer) : answer;
});

function answerTo(cmd: string, { folderId }: { folderId?: number }) {
  if (cmd === "list_sources") return registered;
  if (cmd === "folder_children")
    return (folders ?? []).filter((one) => one.parentId === folderId).map(node);
  if (cmd === "list_folders" && folders) return folders;
  throw new Error(`unexpected command "${cmd}"`);
}

const node = ({ id, title }: FolderEntry): FolderNode => ({
  id,
  title,
  childCount: 0,
  itemCount: 0,
  allCount: 0,
  favorite: false,
});

/** The folders the tree holds in a folder, or none while it does not know them. */
const inside = (id: number) =>
  getIndex()
    .children.get(id)
    ?.map((one) => one.title);

const CAIRO: Place = {
  kind: "folder",
  sourceId: 1,
  path: [
    { id: 1, title: "Pictures" },
    { id: 10, title: "Trips" },
    { id: 11, title: "Cairo" },
  ],
};

/** Where the window is, by source, or what other kind of place it is. */
const at = () => {
  const place = getPlace();
  return place?.kind === "folder" ? place.path.map((crumb) => crumb.title).join("/") : place?.kind;
};

beforeEach(async () => {
  resetIndex();
  setPlace(null);
  showInPane(null);
  registered = [PICTURES, VIDEOS];
  folders = null;
  holds.clear();
  await loadIndex();
});

test("the window settles on the first library it finds", () => {
  expect(at()).toBe("Pictures");
});

test("a source removed while you are in it is left, not held open", async () => {
  setPlace({ kind: "folder", sourceId: VIDEOS.id, path: [{ id: 2, title: "Videos" }] });
  showInPane(7, getPlace());
  registered = [PICTURES];
  await loadIndex();

  expect(at()).toBe("Pictures");
  expect(getPaneItem()).toBeNull();
});

test("a source removed elsewhere leaves where you are and what you are looking at alone", async () => {
  setPlace({ kind: "folder", sourceId: PICTURES.id, path: [{ id: 1, title: "Pictures" }] });
  showInPane(7, getPlace());
  registered = [PICTURES];
  await loadIndex();

  expect(at()).toBe("Pictures");
  expect(getPaneItem()).toBe(7);
});

test("a folder moved takes you with it, and the tree opens down to where it went", async () => {
  folders = TREE;
  setPlace(CAIRO);
  showInPane(7, CAIRO);
  folders = TREE.map((one) => (one.id === 11 ? { ...one, parentId: 12 } : one));
  await refreshIndex();

  expect(at()).toBe("Pictures/People/Cairo");
  expect([...getOpenFolders()]).toEqual(expect.arrayContaining([1, 12]));
  expect(getPaneItem()).toBe(7);
  expect(getPaneOrigin()).toEqual(getPlace());
});

test("a folder deleted while you are in it leaves you in its parent, with the pane emptied", async () => {
  folders = TREE;
  setPlace(CAIRO);
  showInPane(7, CAIRO);
  folders = TREE.filter((one) => one.id !== 11);
  await refreshIndex();

  expect(at()).toBe("Pictures/Trips");
  expect(getPaneItem()).toBeNull();
});

test("a folder renamed above you is renamed where you are", async () => {
  folders = TREE.map((one) => (one.id === 10 ? { ...one, title: "Journeys" } : one));
  setPlace(CAIRO);
  await refreshIndex();

  expect(at()).toBe("Pictures/Journeys/Cairo");
});

test("with every source gone there is nowhere to be", async () => {
  registered = [];
  await loadIndex();

  expect(getPlace()).toBeNull();
});

/** The tree with Trips open, before anything in it changes. */
async function openTree() {
  folders = TREE;
  await loadIndex();
  ensureChildren([10]);
  await expect.poll(() => [inside(1), inside(10)]).toEqual([["Trips", "People"], ["Cairo"]]);
}

const without = (id: number) => TREE.filter((one) => one.id !== id);
const movedCairo = () => TREE.map((one) => (one.id === 11 ? { ...one, parentId: 12 } : one));

test("a read overtaken by a later one does not put a deleted folder back", async () => {
  await openTree();
  const held = hold("list_sources");
  const older = refreshIndex();
  folders = without(11);
  await refreshIndex();
  expect(inside(10)).toEqual([]);

  held.letGo();
  await older;
  expect(inside(10)).toEqual([]);
});

test("reads that end in the order they began each show what they read", async () => {
  await openTree();
  const first = hold("list_sources");
  const older = refreshIndex();
  folders = without(11);
  const second = hold("list_sources");
  const newer = refreshIndex();
  registered = [PICTURES];

  first.letGo();
  await older;
  expect(getIndex().sources).toEqual([PICTURES, VIDEOS]);
  expect(inside(10)).toEqual(["Cairo"]);

  second.letGo();
  await newer;
  expect(inside(10)).toEqual([]);
});

test.each(["before", "after"])(
  "a later read that fails %s the older one ends leaves the older one's answer",
  async (when) => {
    await openTree();
    folders = without(12);
    const first = hold("list_sources");
    const older = refreshIndex();
    const second = hold("list_sources");
    const newer = refreshIndex();
    const failed = expect(newer).rejects.toThrow("unread");

    if (when === "before") {
      second.fail();
      await failed;
      first.letGo();
      await older;
    } else {
      first.letGo();
      await older;
      second.fail();
      await failed;
    }
    expect(inside(1)).toEqual(["Trips"]);
  },
);

test("a read that fails once a later one has been shown reports no failure", async () => {
  await openTree();
  const held = hold("list_sources");
  const older = refreshIndex();
  folders = without(11);
  await refreshIndex();

  held.fail();
  await expect(older).resolves.toBeUndefined();
  expect(inside(10)).toEqual([]);
});

test("an overtaken read ends only once where you are has followed the later one", async () => {
  await openTree();
  setPlace(CAIRO);
  const held = hold("list_sources");
  const older = refreshIndex();
  folders = movedCairo();
  const listing = hold("list_folders");
  const newer = refreshIndex();
  await expect.poll(() => inside(12) ?? inside(10)).toEqual([]);
  expect(at()).toBe("Pictures/Trips/Cairo");

  held.letGo();
  await older;
  expect(at()).toBe("Pictures/People/Cairo");
  listing.letGo();
  await newer;
  expect(at()).toBe("Pictures/People/Cairo");
});

test("an older listing of the folders does not take you back to where a folder was", async () => {
  await openTree();
  setPlace(CAIRO);
  const held = hold("list_folders");
  const older = refreshIndex();
  await expect.poll(() => holds.size).toBe(0);
  folders = movedCairo();
  await refreshIndex();
  expect(at()).toBe("Pictures/People/Cairo");

  held.letGo();
  await older;
  expect(at()).toBe("Pictures/People/Cairo");
});

test("a later listing of the folders that fails leaves the older one's to follow", async () => {
  await openTree();
  setPlace(CAIRO);
  folders = movedCairo();
  const first = hold("list_folders");
  const older = refreshIndex();
  await expect.poll(() => holds.size).toBe(0);
  const second = hold("list_folders");
  const newer = refreshIndex();
  await expect.poll(() => holds.size).toBe(0);
  second.fail();
  await newer;
  expect(at()).toBe("Pictures/Trips/Cairo");

  first.letGo();
  await older;
  expect(at()).toBe("Pictures/People/Cairo");
});

test("a source made sorting still takes you to the Sorting Box when a later read settles first", async () => {
  await openTree();
  setPlace(CAIRO);
  registered = [{ ...PICTURES, kind: "sorting" }, VIDEOS];
  const held = hold("list_folders");
  const older = refreshIndex();
  await expect.poll(() => holds.size).toBe(0);
  await refreshIndex();
  expect(at()).toBe("sorting");

  held.letGo();
  await older;
  expect(at()).toBe("sorting");
});

test("a folder opened just before a delete does not bring back what was deleted", async () => {
  folders = TREE;
  await loadIndex();
  const held = hold("folder_children");
  ensureChildren([10]);
  folders = without(11);
  await refreshIndex();
  expect(inside(10)).toEqual([]);

  held.letGo();
  await new Promise((resolve) => setTimeout(resolve));
  expect(inside(10)).toEqual([]);
});

test("a folder still being opened is read with a load that begins meanwhile", async () => {
  folders = TREE;
  await loadIndex();
  const held = hold("folder_children", 10);
  ensureChildren([10]);
  folders = without(11);
  await loadIndex();
  expect(inside(10)).toEqual([]);

  held.letGo();
  await new Promise((resolve) => setTimeout(resolve));
  expect(inside(10)).toEqual([]);
});

test("a folder being opened gets its contents when a later read of them fails", async () => {
  folders = TREE;
  await loadIndex();
  const opening = hold("folder_children", 10);
  ensureChildren([10]);
  hold("folder_children", 10).fail();
  await refreshIndex();
  expect(inside(10)).toBeUndefined();

  opening.letGo();
  await expect.poll(() => inside(10)).toEqual(["Cairo"]);
});

test("a refresh overtaken by a load leaves an open folder its contents", async () => {
  await openTree();
  const held = hold("list_sources");
  const older = refreshIndex();
  await loadIndex();
  held.letGo();
  await older;
  expect(inside(10)).toEqual(["Cairo"]);
});

test("a load goes on past an open folder that cannot be read, which keeps what it held", async () => {
  await openTree();
  folders = without(12);
  hold("folder_children", 10).fail();
  await loadIndex();
  expect([inside(1), inside(10)]).toEqual([["Trips"], ["Cairo"]]);
});

test("a load reads an open folder that is gone as empty, not as a failure", async () => {
  await openTree();
  folders = TREE.filter((one) => one.id !== 10 && one.id !== 11);
  await loadIndex();
  expect([inside(1), inside(10)]).toEqual([["People"], []]);
});

test("a folder opened while the tree is read again keeps what is inside it", async () => {
  folders = TREE;
  await loadIndex();
  const held = hold("list_sources");
  const reading = refreshIndex();
  ensureChildren([10]);
  await expect.poll(() => inside(10)).toEqual(["Cairo"]);

  held.letGo();
  await reading;
  expect(inside(10)).toEqual(["Cairo"]);
});

test("the first load overtaken by a later read still leaves each source its folders", async () => {
  resetIndex();
  folders = TREE;
  const held = hold("list_sources");
  const first = loadIndex();
  await refreshIndex();
  held.letGo();
  await first;
  await expect.poll(() => inside(1)).toEqual(["Trips", "People"]);
});
