import { emit } from "@tauri-apps/api/event";
import { mockIPC, mockWindows } from "@tauri-apps/api/mocks";
import type { Act } from "../ipc/bindings/Act";
import type { Backup } from "../ipc/bindings/Backup";
import type { Batch } from "../ipc/bindings/Batch";
import type { BinlessDrive } from "../ipc/bindings/BinlessDrive";
import type { BranchFile } from "../ipc/bindings/BranchFile";
import type { Carried } from "../ipc/bindings/Carried";
import type { Change } from "../ipc/bindings/Change";
import type { Contents } from "../ipc/bindings/Contents";
import type { Copied } from "../ipc/bindings/Copied";
import type { CopyStart } from "../ipc/bindings/CopyStart";
import type { Counted } from "../ipc/bindings/Counted";
import type { Coverage } from "../ipc/bindings/Coverage";
import type { Covered } from "../ipc/bindings/Covered";
import type { Crumb } from "../ipc/bindings/Crumb";
import type { Deleted } from "../ipc/bindings/Deleted";
import type { Deleting } from "../ipc/bindings/Deleting";
import type { DestinationKey } from "../ipc/bindings/DestinationKey";
import type { EffectiveTag } from "../ipc/bindings/EffectiveTag";
import type { Emptied } from "../ipc/bindings/Emptied";
import type { End } from "../ipc/bindings/End";
import type { Exported } from "../ipc/bindings/Exported";
import type { Exporting } from "../ipc/bindings/Exporting";
import type { ExportStart } from "../ipc/bindings/ExportStart";
import type { Failure } from "../ipc/bindings/Failure";
import type { Fault } from "../ipc/bindings/Fault";
import type { FavouritePlace } from "../ipc/bindings/FavouritePlace";
import type { FolderDetail } from "../ipc/bindings/FolderDetail";
import type { FolderEntry } from "../ipc/bindings/FolderEntry";
import type { FolderMatch } from "../ipc/bindings/FolderMatch";
import type { FolderNode } from "../ipc/bindings/FolderNode";
import type { FolderStatus } from "../ipc/bindings/FolderStatus";
import type { Forgets } from "../ipc/bindings/Forgets";
import type { GoneReport } from "../ipc/bindings/GoneReport";
import type { Hit } from "../ipc/bindings/Hit";
import type { ItemDetail } from "../ipc/bindings/ItemDetail";
import type { ItemRow } from "../ipc/bindings/ItemRow";
import type { ItemsGone } from "../ipc/bindings/ItemsGone";
import type { ItemsMoved } from "../ipc/bindings/ItemsMoved";
import type { ItemsTrashed } from "../ipc/bindings/ItemsTrashed";
import type { KeyBelow } from "../ipc/bindings/KeyBelow";
import type { KeyClash } from "../ipc/bindings/KeyClash";
import type { KeyClashFor } from "../ipc/bindings/KeyClashFor";
import type { KeyRow } from "../ipc/bindings/KeyRow";
import type { LibraryTotals } from "../ipc/bindings/LibraryTotals";
import type { Looked } from "../ipc/bindings/Looked";
import type { Moved } from "../ipc/bindings/Moved";
import type { Moving } from "../ipc/bindings/Moving";
import type { Plan } from "../ipc/bindings/Plan";
import type { Progress } from "../ipc/bindings/Progress";
import type { QueryTerm } from "../ipc/bindings/QueryTerm";
import type { Reading } from "../ipc/bindings/Reading";
import type { Reason } from "../ipc/bindings/Reason";
import type { Redid } from "../ipc/bindings/Redid";
import type { Restored } from "../ipc/bindings/Restored";
import type { Scope } from "../ipc/bindings/Scope";
import type { SearchOutcome } from "../ipc/bindings/SearchOutcome";
import type { Shape } from "../ipc/bindings/Shape";
import type { Shelved } from "../ipc/bindings/Shelved";
import type { Sort } from "../ipc/bindings/Sort";
import type { SourceKind } from "../ipc/bindings/SourceKind";
import type { SourceSummary } from "../ipc/bindings/SourceSummary";
import type { Stayed } from "../ipc/bindings/Stayed";
import type { Suggestion } from "../ipc/bindings/Suggestion";
import type { Suggestions } from "../ipc/bindings/Suggestions";
import type { TagRow } from "../ipc/bindings/TagRow";
import type { Taken } from "../ipc/bindings/Taken";
import type { Tally } from "../ipc/bindings/Tally";
import type { ToEmpty } from "../ipc/bindings/ToEmpty";
import type { Trashed } from "../ipc/bindings/Trashed";
import type { Undid } from "../ipc/bindings/Undid";
import type { Undoing } from "../ipc/bindings/Undoing";
import type { UndoReport } from "../ipc/bindings/UndoReport";
import type { Vocabulary } from "../ipc/bindings/Vocabulary";
import type { ZipPick } from "../ipc/bindings/ZipPick";
import type { AppError } from "../ipc/commands";
import { FIRST_SORT, isSortKey } from "../ipc/sort";
import { fold } from "../lib/queryTerm";

// A small library for the dev server and component tests, typed by the Rust bindings so it
// cannot drift from them. DEVELOPMENT.md "Seeing the app".

let nextItemId = 1;

/** Landscape, portrait, square and panorama, so layouts and the pane have real shapes to fit. */
const SHAPES = [
  [4000, 3000],
  [3000, 4000],
  [4000, 4000],
  [6000, 2000],
];

function source(
  id: number,
  root: string,
  title: string,
  kind: SourceKind,
  itemCount: number,
): SourceSummary {
  const totalBytes = itemCount * 2_400_000;
  return {
    id,
    root,
    title,
    kind,
    addedAt: 0,
    // 4 March 2026, when the mock's library was last read.
    indexedAt: 1_772_582_400,
    rootFolderId: id,
    reachable: true,
    itemCount,
    rootCount: 0,
    totalBytes,
    trashCount: 0,
    favorite: false,
  };
}

function folder(id: number, title: string, childCount: number, itemCount: number): FolderNode {
  return { id, title, childCount, itemCount, allCount: itemCount, favorite: false };
}

const SCRUB_FRAMES = 10;

function items(folderId: number, names: string[]): ItemRow[] {
  return names.map((diskName) => {
    const id = nextItemId++;
    const ext = diskName.split(".").pop() ?? "";
    const video = ext === "mp4";
    const [width, height] = SHAPES[id % SHAPES.length] as [number, number];
    return {
      id,
      uuid: `mock-${id}`,
      folderId,
      diskName,
      ext,
      kind: video ? "video" : "image",
      sizeBytes: 2_400_000,
      mtime: 1_750_000_000,
      width,
      height,
      durationMs: video ? 12_000 : null,
      favorite: false,
      thumb: `thumbs\\mock-${id}.webp`,
      // One clip has no scrub frames, as a video whose frames are not made yet.
      scrub:
        video && diskName !== "clip.mp4"
          ? { path: `thumbs\\mock-${id}.frames.webp`, frames: SCRUB_FRAMES }
          : null,
    };
  });
}

const SOURCES: SourceSummary[] = [
  source(1, "D:\\Pictures", "Pictures", "library", 6),
  source(2, "D:\\Incoming", "Incoming", "sorting", 3),
  { ...source(3, "E:\\Archive", "Archive", "library", 0), reachable: false },
];

const FOLDERS: Record<number, FolderNode[]> = {
  1: [folder(5, "People", 0, 0), folder(4, "Trips", 1, 2)],
  4: [folder(6, "Cairo", 0, 3)],
  // A folder an offline source still knows, from when it was last indexed.
  3: [folder(7, "Scans", 0, 0)],
};

const ITEMS: Record<number, ItemRow[]> = {
  1: items(1, ["cover.jpg"]),
  2: items(2, ["DSC_0001.jpg", "DSC_0002.jpg", "clip.mp4"]),
  4: items(4, ["boarding-pass.png", "hotel.jpg"]),
  6: items(6, ["felucca.mp4", "pyramid.jpg", "sphinx.jpg"]),
};
recount();

let nextFolderId = 100;

/** Each live folder's parent and title, read off the tree from each source's own folder down. */
function parents() {
  const found = new Map<number, { parent: number; title: string }>();
  const walk = (parent: number) => {
    for (const child of FOLDERS[parent] ?? []) {
      found.set(child.id, { parent, title: child.title });
      walk(child.id);
    }
  };
  for (const one of SOURCES) walk(one.rootFolderId);
  return found;
}

/** Where the mock keeps what was sent to the trash: a folder no place shows. */
const TRASH = -1;

/** Destination keys: the digit, and the folder it names with the path it last had. */
const KEYS = new Map<
  string,
  { folderId: number; path: Crumb[]; sourceId: number; reachable: boolean }
>();
/** 1 to 9, then 0, as the keys sit on the keyboard. */
const keyOrder = (key: string) => (key === "0" ? 10 : Number(key));

const everyItem = () =>
  Object.entries(ITEMS).flatMap(([folder, rows]) => (Number(folder) === TRASH ? [] : rows));

/** Everything, the trash's too. */
const allItems = () => Object.values(ITEMS).flat();

/** What the trash holds: when each went, and the folder it left, named as it was then. */
type Trashing = { at: number; folders: Crumb[]; home: SourceSummary };
const trashed = new Map<number, Trashing>();
/** Now, in seconds, and one later than the last file sent, so the newest is always first. */
let lastTrashed = 0;

/** Every file in a folder and the folders under it. */
function under(folderId: number): ItemRow[] {
  return [
    ...(ITEMS[folderId] ?? []),
    ...(FOLDERS[folderId] ?? []).flatMap((child) => under(child.id)),
  ];
}

/** Every file in a folder's branch, by name whatever the case and then by id, as SQLite orders them. */
function branch(folderId: number): ItemRow[] {
  const name = (row: ItemRow) => row.diskName.toLowerCase();
  return under(folderId).sort((a, b) =>
    name(a) === name(b) ? a.id - b.id : name(a) < name(b) ? -1 : 1,
  );
}

/** When a file was taken: a minute apart, the first to arrive the newest. PNGs, as screenshots, carry none. */
const takenAt = (row: ItemRow) => (row.ext === "png" ? null : 1_718_188_401 - row.id * 60);
const ADDED_AT = 1_750_000_000;

/** A sort as sent, or the first one where it does not read as one. */
function readSort(value: unknown): Sort {
  const sort = (value ?? {}) as Partial<Sort>;
  return isSortKey(sort.key) && (sort.dir === "asc" || sort.dir === "desc")
    ? { key: sort.key, dir: sort.dir, seed: Number(sort.seed) || 0 }
    : FIRST_SORT;
}

/**
 * Rows in a sort's order, as the Rust side's `ORDER BY` puts them: a tie by id, the same way.
 * Random uses a hash of its own, alike only in being fixed for a seed.
 */
function sorted<T extends ItemRow>(rows: readonly T[], value: unknown): T[] {
  const { key, dir, seed } = readSort(value);
  if (key === "random") {
    const place = (row: ItemRow) => Math.imul(row.id ^ seed, 0x9e3779b1) >>> 0;
    return [...rows].sort((a, b) => place(a) - place(b) || a.id - b.id);
  }
  const by = (row: ItemRow) =>
    key === "taken"
      ? (takenAt(row) ?? row.mtime)
      : key === "added"
        ? ADDED_AT
        : key === "size"
          ? row.sizeBytes
          : (row.durationMs ?? 0);
  const way = dir === "asc" ? 1 : -1;
  return [...rows].sort((a, b) => {
    const none = key === "length" ? Number(a.durationMs == null) - Number(b.durationMs == null) : 0;
    return none || way * (by(a) - by(b)) || way * (a.id - b.id);
  });
}

/** From the source's own folder down to this one, and the source it is in. */
function crumbs(folderId: number) {
  const PARENTS = parents();
  const folders: Crumb[] = [];
  let at: number | undefined = folderId;
  let home: SourceSummary | undefined;
  while (at !== undefined && !home) {
    const id: number = at;
    home = SOURCES.find((candidate) => candidate.rootFolderId === id);
    const step = PARENTS.get(id);
    folders.unshift({ id, title: home?.title ?? step?.title ?? "" });
    at = step?.parent;
  }
  return { folders, home };
}

/** An item in full, as `item_detail` answers: PNGs carry no capture date, as screenshots don't. */
function detail(itemId: number): ItemDetail | null {
  const row = allItems().find((item) => item.id === itemId);
  if (!row) return null;
  const gone = trashed.get(row.id);
  const { folders, home } = gone ?? crumbs(row.folderId);
  if (!home) return null;
  const video = row.kind === "video";
  const dated = row.ext !== "png";
  return {
    ...row,
    codec: video ? "h264" : null,
    bitrate: video ? 8_000_000 : null,
    // clip.mp4 stands for a file probed before the rate was read, so it has no frame steps.
    frameUs: video && row.diskName !== "clip.mp4" ? 33_367 : null,
    capturedAt: takenAt(row),
    capturedSrc: dated ? (video ? "container" : "exif") : null,
    addedAt: ADDED_AT,
    trashedAt: gone?.at ?? null,
    sourceId: home.id,
    sourceKind: home.kind,
    folders,
    path: gone
      ? `D:\\Filmstrip\\data\\trash\\${row.uuid}\\${row.diskName}`
      : [home.root, ...folders.slice(1).map((crumb) => crumb.title), row.diskName].join("\\"),
  };
}

/** The mock has no files, so every path it hands out is drawn: a wash in the item's own shape. */
function drawn(path: string) {
  const strip = allItems().find((row) => row.scrub?.path === path);
  if (strip) return drawnFrames(strip);
  const item = allItems().find((row) => row.thumb === path || path.endsWith(`\\${row.diskName}`));
  const [full, tall] = [item?.width ?? 4, item?.height ?? 3];
  // A thumbnail is drawn at its real size, 320px on the longest edge, as the app makes them.
  const shrink = item && path === item.thumb ? Math.min(1, 320 / Math.max(full, tall)) : 1;
  const [width, height] = [Math.round(full * shrink), Math.round(tall * shrink)];
  const hue = ((item?.id ?? 0) * 47) % 360;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}"><linearGradient id="g" x2="1" y2="1"><stop offset="0" stop-color="hsl(${hue} 45% 55%)"/><stop offset="1" stop-color="hsl(${(hue + 60) % 360} 45% 25%)"/></linearGradient><rect width="100%" height="100%" fill="url(#g)"/></svg>`;
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}

/** A video's scrub frames, side by side as the app makes them, each cell its own wash and number. */
function drawnFrames(item: ItemRow) {
  const [full, tall] = [item.width ?? 16, item.height ?? 9];
  const shrink = Math.min(1, 320 / Math.max(full, tall));
  const [width, height] = [Math.round(full * shrink), Math.round(tall * shrink)];
  const cells = Array.from({ length: SCRUB_FRAMES }, (_, cell) => {
    const hue = (item.id * 47 + cell * 24) % 360;
    const x = cell * width;
    return `<rect x="${x}" width="${width}" height="${height}" fill="hsl(${hue} 45% 40%)"/><text x="${x + width / 2}" y="${height / 2}" fill="white" font-size="${height / 3}" font-family="sans-serif" text-anchor="middle" dominant-baseline="middle">${cell + 1}</text>`;
  });
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width * SCRUB_FRAMES} ${height}" width="${width * SCRUB_FRAMES}" height="${height}">${cells.join("")}</svg>`;
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}

// A journal as the Rust one keeps it, small enough to read: each act is a batch of steps, and
// an undo takes the newest batch back.
type Step =
  | { op: "move"; item: ItemRow; from: number }
  | { op: "trash"; item: ItemRow; from: number }
  | { op: "rename"; item: ItemRow; from: string; to: string }
  | { op: "createFolder"; node: FolderNode; parent: number }
  | { op: "renameFolder"; node: FolderNode; from: string; to: string }
  | { op: "moveFolder"; node: FolderNode; from: number; to: number }
  | { op: "deleteFolder"; node: FolderNode; parent: number }
  | { op: "restore"; item: ItemRow; left: number; to: number; went: Trashing }
  | { op: "tag"; value: string; items: ItemRow[] }
  /** Each file a tag came off, and where it stood among the file's own. */
  | { op: "untag"; value: string; items: { item: ItemRow; at: number }[] }
  /** An act on the tags screen, and the vocabulary as it was before it, to put back whole. */
  | { op: "retag"; change: Change; files: number; folders: number; before: Words }
  /** A file copied in from outside, and the folder the copy was made into. */
  | { op: "copy"; item: ItemRow; into: number }
  | { op: "copyFolder"; node: FolderNode; parent: number; into: number };
const journal: { batchId: string; steps: Step[] }[] = [];
let nextBatch = 1;

/**
 * What each undo took back, the last undone last, how to carry each step out again, and the folder
 * a file it moved back goes to again.
 */
const undone: { batch: Batch; steps: Step[]; again: (() => void)[]; into: number }[] = [];

const folderName = (id: number) => crumbs(id).folders.at(-1)?.title ?? "";

/** A folder as an act names it, as the Rust side does: a sorting source's own is the Sorting Box. */
const placeName = (id: number) =>
  SOURCES.some((one) => one.rootFolderId === id && one.kind === "sorting")
    ? "Sorting Box"
    : folderName(id);

/** Every count in the tree, made true again after a change. */
function recount() {
  for (const node of Object.values(FOLDERS).flat()) {
    node.childCount = FOLDERS[node.id]?.length ?? 0;
    node.itemCount = ITEMS[node.id]?.length ?? 0;
    node.allCount = under(node.id).length;
  }
  // An offline source keeps the count it was last indexed with.
  for (const one of SOURCES.filter((source) => source.reachable)) {
    one.rootCount = ITEMS[one.rootFolderId]?.length ?? 0;
    one.itemCount = under(one.rootFolderId).length;
  }
}

/** Puts an item in another folder. */
function relocate(item: ItemRow, to: number) {
  const from = item.folderId;
  ITEMS[from] = (ITEMS[from] ?? []).filter((other) => other !== item);
  item.folderId = to;
  ITEMS[to] = [...(ITEMS[to] ?? []), item];
  recount();
}

/** Sends an item to the trash. It keeps its folder, as the Rust side's row does. */
function toTrash(item: ItemRow) {
  const { folders, home } = crumbs(item.folderId);
  if (home) {
    lastTrashed = Math.max(lastTrashed + 1, Math.floor(Date.now() / 1000));
    trashed.set(item.id, { at: lastTrashed, folders, home });
  }
  ITEMS[item.folderId] = (ITEMS[item.folderId] ?? []).filter((other) => other !== item);
  ITEMS[TRASH] = [...(ITEMS[TRASH] ?? []), item];
  recount();
}

/** A folder that is there: a source's own, or one under it. */
const liveFolder = (id: number) =>
  SOURCES.some((one) => one.rootFolderId === id) || parents().has(id);

/** Takes an item out of the trash into a folder. */
function fromTrash(item: ItemRow, to: number) {
  ITEMS[TRASH] = (ITEMS[TRASH] ?? []).filter((other) => other !== item);
  trashed.delete(item.id);
  item.folderId = to;
  ITEMS[to] = [...(ITEMS[to] ?? []), item];
  recount();
}

/** Puts a folder, with everything under it, inside another, in name order. */
function attach(node: FolderNode, parent: number) {
  FOLDERS[parent] = [...(FOLDERS[parent] ?? []), node].sort((a, b) =>
    a.title.localeCompare(b.title, undefined, { sensitivity: "base" }),
  );
  recount();
}

function detach(node: FolderNode) {
  for (const [parent, children] of Object.entries(FOLDERS)) {
    FOLDERS[Number(parent)] = children.filter((child) => child !== node);
  }
  recount();
}

function taken(folderId: number, name: string, item: ItemRow) {
  const lower = name.toLowerCase();
  return (ITEMS[folderId] ?? []).some((o) => o !== item && o.diskName.toLowerCase() === lower);
}

function folderTaken(parent: number, title: string, node?: FolderNode) {
  const lower = title.toLowerCase();
  return (FOLDERS[parent] ?? []).some((o) => o !== node && o.title.toLowerCase() === lower);
}

/** A name already there, refused as the Rust side refuses it, reason and all. */
function refusedName(parent: number, name: string, folder: boolean) {
  const place = placeName(parent);
  return Promise.reject<AppError>({
    kind: "refused",
    reason: { kind: "nameTaken", place, name, folder },
  });
}

/** A name holding a character Windows refuses, refused with it named as the Rust side does. */
function forbidden(name: string) {
  const character = [...name].find((one) => /[<>:"/\\|?*\p{Cc}]/u.test(one));
  if (character === undefined) return null;
  return Promise.reject<AppError>({
    kind: "refused",
    reason: { kind: "forbiddenCharacter", character },
  });
}

const pathOf = (folderId: number) =>
  crumbs(folderId).folders.map((crumb, at) => (at === 0 ? placeName(crumb.id) : crumb.title));

function stayedIn(item: ItemRow, reason: Reason): Stayed {
  const at = { kind: "folder" as const, folderId: item.folderId, path: pathOf(item.folderId) };
  return { kind: "file", id: item.id, name: item.diskName, at, reason };
}

function stayedFolder(node: FolderNode, parent: number, reason: Reason): Stayed {
  const at = { kind: "folder" as const, folderId: parent, path: pathOf(parent) };
  return { kind: "folder", id: node.id, name: node.title, at, reason };
}

function describeBatch(batchId: string, steps: Step[]): Batch {
  const files = steps.reduce(
    (sum, step) =>
      sum +
      ("item" in step
        ? 1
        : "items" in step
          ? step.items.length
          : step.op === "moveFolder"
            ? under(step.node.id).length
            : step.op === "retag"
              ? step.files
              : 0),
    0,
  );
  const folders = steps.reduce(
    (sum, step) =>
      sum + ("item" in step || "items" in step ? 0 : step.op === "retag" ? step.folders : 1),
    0,
  );
  return { batchId, act: act(steps), files, folders };
}

function act(steps: Step[]): Act {
  const copies = steps.flatMap((step) =>
    step.op === "copy" || step.op === "copyFolder" ? [step] : [],
  );
  const [firstCopy] = copies;
  if (firstCopy) {
    const into = firstCopy.into;
    const tops = copies.flatMap((step) =>
      step.op === "copyFolder" && step.parent === into ? [step.node] : [],
    );
    const loose = copies.flatMap((step) =>
      step.op === "copy" && step.item.folderId === into ? [step.item] : [],
    );
    const [top] = tops;
    return {
      kind: "copy",
      to: placeName(into),
      one: tops.length === 0 && loose.length === 1 ? (loose[0]?.diskName ?? null) : null,
      folder: tops.length === 1 && loose.length === 0 && top ? top.title : null,
      folders: tops.length,
    };
  }
  const gone = steps.find((step) => step.op === "deleteFolder");
  if (gone) {
    const moved = steps.find((step) => step.op === "move" || step.op === "moveFolder");
    const into =
      moved?.op === "move"
        ? placeName(moved.item.folderId)
        : moved?.op === "moveFolder"
          ? placeName(moved.to)
          : null;
    return { kind: "deleteFolder", name: gone.node.title, parent: placeName(gone.parent), into };
  }
  const [first] = steps;
  if (first?.op === "retag") return { kind: "retag", change: first.change };
  if (first?.op === "tag") return { kind: "addTag", tag: first.value };
  if (first?.op === "untag") return { kind: "removeTag", tag: first.value };
  const restores = steps.filter((step) => step.op === "restore");
  if (restores.length > 0) {
    const homes = new Set(restores.map((step) => step.to));
    const [home] = homes;
    const one = steps.length === 1 && first?.op === "restore" ? first.item.diskName : null;
    return { kind: "restore", to: homes.size === 1 ? placeName(home ?? 0) : null, one };
  }
  if (first?.op === "createFolder")
    return { kind: "createFolder", name: first.node.title, parent: placeName(first.parent) };
  if (first?.op === "renameFolder") return { kind: "renameFolder", from: first.from, to: first.to };
  if (first?.op === "rename") return { kind: "renameFile", from: first.from, to: first.to };
  if (first?.op === "moveFolder" && steps.length === 1) {
    const { node, from, to } = first;
    return { kind: "moveFolder", name: node.title, from: placeName(from), to: placeName(to) };
  }
  const from = new Set(
    steps.map((step) =>
      step.op === "move" || step.op === "trash" || step.op === "moveFolder" ? step.from : 0,
    ),
  );
  const only = from.size === 1 ? placeName([...from][0] ?? 0) : null;
  const files = steps.flatMap((step) => ("item" in step ? [step.item] : []));
  const one = steps.length === 1 ? (files[0]?.diskName ?? null) : null;
  if (first?.op === "trash") return { kind: "delete", from: only, one };
  const to = steps.map((step) =>
    step.op === "move" ? step.item.folderId : step.op === "moveFolder" ? step.to : 0,
  )[0];
  return { kind: "move", from: only, to: placeName(to ?? 0), one };
}

function record(steps: Step[]) {
  if (steps.length === 0) return null;
  undone.length = 0;
  const batchId = `mock-batch-${nextBatch++}`;
  journal.push({ batchId, steps });
  return describeBatch(batchId, steps);
}

function takeBack(at: number): UndoReport {
  const [{ batchId, steps }] = journal.splice(at, 1) as [{ batchId: string; steps: Step[] }];
  // Described before anything comes back, as the Rust journal is.
  const batch = describeBatch(batchId, steps);
  const stayed: Stayed[] = [];
  const back: Step[] = [];
  const again: (() => void)[] = [];
  let into = 0;
  const came = (step: Step, redo: () => void) => {
    back.unshift(step);
    again.unshift(redo);
  };
  for (const step of [...steps].reverse()) {
    switch (step.op) {
      case "move": {
        const to = step.item.folderId;
        into = to;
        relocate(step.item, step.from);
        came(step, () => relocate(step.item, to));
        break;
      }
      case "trash": {
        const gone = goneFromBin(step.item);
        if (gone) stayed.push(gone);
        else {
          fromTrash(step.item, step.from);
          came(step, () => toTrash(step.item));
        }
        break;
      }
      case "rename":
        step.item.diskName = step.from;
        came(step, () => {
          step.item.diskName = step.to;
        });
        break;
      case "createFolder":
        detach(step.node);
        came(step, () => attach(step.node, step.parent));
        break;
      case "renameFolder":
        step.node.title = step.from;
        came(step, () => {
          step.node.title = step.to;
        });
        break;
      case "moveFolder":
        detach(step.node);
        attach(step.node, step.from);
        came(step, () => {
          detach(step.node);
          attach(step.node, step.to);
        });
        break;
      case "deleteFolder":
        attach(step.node, step.parent);
        came(step, () => detach(step.node));
        break;
      case "restore": {
        const drive = binlessFolders.get(step.item.folderId);
        if (drive) {
          stayed.push(stayedIn(step.item, { kind: "noBin", drive }));
          break;
        }
        toTrash(step.item);
        step.item.folderId = step.left;
        trashed.set(step.item.id, step.went);
        came(step, () => fromTrash(step.item, step.to));
        break;
      }
      case "tag":
        for (const item of step.items) {
          const own = ITEM_TAGS.get(item.id) ?? [];
          ITEM_TAGS.set(
            item.id,
            own.filter((value) => value !== step.value),
          );
        }
        came(step, () => {
          for (const item of step.items) {
            const own = ITEM_TAGS.get(item.id) ?? [];
            if (!own.includes(step.value)) ITEM_TAGS.set(item.id, [...own, step.value]);
          }
        });
        break;
      case "untag":
        for (const { item, at } of step.items) {
          const own = [...(ITEM_TAGS.get(item.id) ?? [])];
          if (!own.includes(step.value)) own.splice(at, 0, step.value);
          ITEM_TAGS.set(item.id, own);
        }
        came(step, () => {
          for (const { item } of step.items) {
            const own = ITEM_TAGS.get(item.id) ?? [];
            ITEM_TAGS.set(
              item.id,
              own.filter((value) => value !== step.value),
            );
          }
        });
        break;
      case "retag": {
        const after = words();
        putWords(step.before);
        came(step, () => putWords(after));
        break;
      }
      case "copy": {
        const drive = binless.get(step.item.id);
        if (drive) stayed.push(stayedIn(step.item, { kind: "noBin", drive }));
        else {
          toTrash(step.item);
          came(step, () => fromTrash(step.item, step.item.folderId));
        }
        break;
      }
      case "copyFolder":
        detach(step.node);
        came(step, () => attach(step.node, step.parent));
        break;
    }
  }
  const filesBack = batch.files - stayed.length;
  if (back.length > 0) {
    undone.push({ batch: { ...batch, files: filesBack }, steps: back, again, into });
  }
  return { batch, filesBack, foldersBack: batch.folders, stayed, stopped: false };
}

/** Carries out again what an undo took back, journalled again as the newest act. */
function carryOutAgain(at: number): UndoReport {
  const [{ batch, steps, again }] = undone.splice(at, 1) as [(typeof undone)[number]];
  const went = redoStopsAfter ?? steps.length;
  const stays = redoStopsAfter === null ? 0 : redoStays;
  for (const step of again.slice(stays, went)) step();
  recount();
  journal.push({ batchId: batch.batchId, steps: steps.slice(stays, went) });
  if (went < steps.length) {
    const stayed = steps
      .slice(0, stays)
      .flatMap((step) => ("item" in step ? [stayedIn(step.item, { kind: "inUse" })] : []));
    const filesBack = steps.slice(stays, went).filter((step) => "item" in step).length;
    return { batch, filesBack, foldersBack: 0, stayed, stopped: true };
  }
  return { batch, filesBack: batch.files, foldersBack: batch.folders, stayed: [], stopped: false };
}

/** The live folder with this id, and the folder it is in. */
function live(folderId: number) {
  const at = parents().get(folderId);
  const node = at && FOLDERS[at.parent]?.find((child) => child.id === folderId);
  return at && node ? { node, parent: at.parent } : null;
}

/** Invalid, as the Rust side answers a command it will not carry out: its words go to the log. */
const invalid = () => Promise.reject<AppError>({ kind: "invalid", reason: { kind: "other" } });

/** Where the first `(` outside quotes is, else the `"` left open, else -1. */
function openedAt(text: string) {
  let quote = -1;
  for (let at = 0; at < text.length; at++) {
    if (text[at] === "\\") at++;
    else if (text[at] === '"') quote = quote < 0 ? at : -1;
    else if (text[at] === "(" && quote < 0) return at;
  }
  return quote;
}

const unquote = (word: string) =>
  word.replace(/\\(.)|"/g, (_, kept: string | undefined) => kept ?? "");

/**
 * The query language, as far as the mock library needs it: space-separated words, each a path,
 * a place, a tag, a label or a word, and a quoted run one word; an unclosed `(` or `"` is the
 * fault. `query::read` is the real reader.
 */
function readQuery(text: string): Reading {
  const terms: QueryTerm[] = [];
  const opened = openedAt(text);
  const readable = opened < 0 ? text : text.slice(0, opened);
  for (const match of readable.matchAll(/(?:[^\s"\\]|\\.|"(?:[^"\\]|\\.)*")+/g)) {
    const word = match[0];
    terms.push({
      text: word,
      shape: shapeOf(word),
      start: match.index,
      end: match.index + word.length,
    });
  }
  if (opened < 0) {
    return { terms, fault: terms.length > 0 ? null : { why: { kind: "empty" }, at: 0 } };
  }
  const why: Fault =
    text[opened] === "("
      ? { kind: "unclosedGroup", after: terms.at(-1)?.text ?? null }
      : { kind: "unclosedQuote", before: text.slice(opened + 1).split(/\s+/)[0] || null };
  return { terms, fault: { why, at: opened } };
}

function shapeOf(word: string): Shape {
  const [key, value] = word.includes(":") ? unquote(word).split(/:(.*)/, 2) : ["", word];
  if (key === "path") return { kind: "path", titles: (value ?? "").split("/"), exact: false };
  if (word === "is:sorting") return { kind: "place", place: "sorting" };
  if (word === "is:trashed") return { kind: "place", place: "trash" };
  if (key === "tag") return { kind: "tag", value: value ?? "" };
  if (key && key !== "is") return { kind: "label", key, value: value ?? "" };
  return { kind: "text" };
}

/** Every file and folder each term finds: a word by name or by a folder's title. */
function searchFor(query: string, sort?: unknown): SearchOutcome {
  const { terms, fault } = readQuery(query);
  if (fault) return { kind: "unparsed", fault };
  const lower = (words: string[]) => words.map((word) => word.toLowerCase());
  const within = (path: string[], shape: Shape & { kind: "path" }) =>
    lower(shape.titles).every((title, at) => path[at] === title);
  const trash = terms.some((term) => term.text === "is:trashed");
  const files = (trash ? (ITEMS[TRASH] ?? []) : everyItem().filter((item) => item.folderId > 0))
    .map((item): Hit => {
      const gone = trashed.get(item.id);
      const path = (gone?.folders ?? crumbs(item.folderId).folders).map((crumb, at) =>
        at === 0 ? placeName(crumb.id) : crumb.title,
      );
      return {
        ...item,
        at: { folderId: item.folderId, path, gone: false },
        trashedAt: gone?.at ?? null,
      };
    })
    .filter((hit) => {
      const above = trashed.get(hit.id)?.folders ?? crumbs(hit.folderId).folders;
      const path = lower(above.map((crumb) => crumb.title));
      return terms.every(({ shape, text }) => {
        if (shape.kind === "path") return within(path, shape);
        if (shape.kind === "place") {
          return shape.place === "trash" || crumbs(hit.folderId).home?.kind === "sorting";
        }
        if (shape.kind === "tag") {
          const value = fold(shape.value);
          // A file carries every tag its folders do, a band's as well as their names.
          const added = above.some((crumb) =>
            ownOf(crumb.id).tags.some((tag) => tag.key === null && tag.value === value),
          );
          return path.includes(value) || added || !!ITEM_TAGS.get(hit.id)?.includes(value);
        }
        if (shape.kind === "label") return false;
        const word = unquote(text).toLowerCase();
        return hit.diskName.toLowerCase().includes(word) || path.includes(word);
      });
    });
  const words = terms.filter((term) => term.shape.kind === "text");
  const found: FolderMatch[] = [...parents()]
    .filter(([id, { title }]) => {
      const path = lower(crumbs(id).folders.map((crumb) => crumb.title));
      return (
        words.length > 0 &&
        words.every((word) => title.toLowerCase().includes(unquote(word.text).toLowerCase())) &&
        terms.every(
          ({ shape }) =>
            shape.kind !== "path" || (within(path, shape) && path.length > shape.titles.length),
        )
      );
    })
    .map(([id, { title }]) => ({
      id,
      sourceId: crumbs(id).home?.id ?? 0,
      title,
      path: crumbs(id).folders,
      count: under(id).length,
      ownCount: ITEMS[id]?.length ?? 0,
      cover: under(id)[0]?.thumb ?? null,
      matched: { kind: "name", value: title },
    }));
  return { kind: "found", terms, folders: found, items: sorted(files, sort) };
}

// The mock library carries no tags of its own, so the list has these to offer.
const TAGS = ["camel", "dawn", "dusk"];
const LABELS = [
  { key: "time", value: "dawn" },
  { key: "location", value: "cairo" },
];

/**
 * The list under the field, as far as the mock library needs it: the last word, by prefix, against
 * folder titles below a `path:` scope and the tags and labels above. `db::suggest` is the real one.
 */
function suggestionsFor(scope: string | null, text: string): Suggestions {
  const raw = /\S+$/.exec(text)?.[0] ?? "";
  const from = text.length - raw.length;
  const sign = raw.startsWith("-") ? "-" : "";
  const typed = raw.slice(sign.length);
  const [key, word = ""] = typed.includes(":") ? typed.split(/:(.*)/, 2) : [null, typed];
  if (typed === "" || key === "is") return { from, rows: [] };
  const begins = (value: string) => value.toLowerCase().startsWith(word.toLowerCase());
  const below = scope?.startsWith("path:") ? scope.slice(5).toLowerCase().split("/") : null;
  const rows: Suggestion[] = [];
  if (key === null) rows.push({ kind: "words", text: raw, shape: { kind: "text" } });
  if ((key === null || key === "path") && scope !== "is:trashed") {
    for (const [id, { title }] of parents()) {
      const titles = crumbs(id).folders.map((crumb) => crumb.title);
      const inside =
        !below ||
        (titles.length > below.length && below.every((t, at) => titles[at]?.toLowerCase() === t));
      if (!begins(title) || !inside) continue;
      rows.push({
        kind: "folder",
        text: `${sign}path:${titles.join("/")}`,
        shape: { kind: "path", titles, exact: false },
      });
    }
  }
  if (key === null || key === "tag") {
    for (const value of TAGS.filter(begins)) {
      rows.push({ kind: "tag", text: `${sign}tag:${value}`, shape: { kind: "tag", value } });
    }
  }
  if (key !== "path" && key !== "tag") {
    for (const label of LABELS.filter((one) => (!key || one.key === key) && begins(one.value))) {
      const term = `${sign}${label.key}:${label.value}`;
      rows.push({ kind: "label", text: term, shape: { kind: "label", ...label } });
    }
  }
  return { from, rows: rows.slice(0, 8) };
}

/** What a folder knows about itself beyond its place, as the band reads it. */
type Own = {
  status: FolderStatus | null;
  statusSetAt: number | null;
  note: string | null;
  cover: number | null;
  /** Its hand-made tags and labels, in the order they were added; its name is not among them. */
  tags: { key: string | null; value: string }[];
};

const OWN = new Map<number, Own>([
  [
    4,
    {
      ...blank(),
      tags: [
        { key: null, value: "travel" },
        { key: "trip", value: "egypt 2024" },
      ],
    },
  ],
  [
    6,
    {
      ...blank(),
      status: "wip",
      statusSetAt: 1_749_859_200,
      note: "Four mornings at Giza. The dawn set is the keepers.",
      tags: [
        { key: null, value: "egypt" },
        { key: "location", value: "cairo" },
      ],
    },
  ],
]);

function blank(): Own {
  return { status: null, statusSetAt: null, note: null, cover: null, tags: [] };
}

function ownOf(folderId: number): Own {
  const found = OWN.get(folderId) ?? blank();
  OWN.set(folderId, found);
  return found;
}

/** One id per distinct term, as the `tag` table keeps them. */
const TAG_IDS = new Map<string, number>();
const tagId = (key: string | null, value: string) => {
  const term = `${key ?? ""}:${value}`;
  if (!TAG_IDS.has(term)) TAG_IDS.set(term, TAG_IDS.size + 1);
  return TAG_IDS.get(term) ?? 0;
};

/** Every picture and video at or below a folder, nearest first, then by name. */
function coverChoices(folderId: number) {
  const depth = (item: ItemRow) => crumbs(item.folderId).folders.length;
  return under(folderId)
    .filter((item) => item.kind !== "other")
    .sort((a, b) => depth(a) - depth(b) || a.diskName.localeCompare(b.diskName));
}

/** A label's keys or one key's values that begin with what was typed, by how many folders use them. */
function labelOffers(text: (label: { key: string; value: string }) => string, typed: string) {
  const word = fold(typed);
  const used = new Map<string, number>();
  for (const own of OWN.values()) {
    for (const tag of own.tags) {
      const said = tag.key === null ? "" : text({ key: tag.key, value: tag.value });
      if (said.startsWith(word) && said !== "") used.set(said, (used.get(said) ?? 0) + 1);
    }
  }
  return [...used]
    .sort(([a, one], [b, two]) => two - one || a.localeCompare(b))
    .slice(0, 7)
    .map(([offer, folders]) => ({ text: offer, folders }));
}

/** Each folder's tags from the source's own down to this one, its name first, each saying whose. */
function heldDown(folderId: number) {
  return crumbs(folderId).folders.map((crumb) =>
    [{ key: null, value: crumb.title.toLowerCase() }, ...ownOf(crumb.id).tags].map(
      (tag, at): EffectiveTag => ({
        tagId: tagId(tag.key, tag.value),
        ...tag,
        from: crumb,
        name: at === 0,
      }),
    ),
  );
}

/** Levels nearest first, each tag kept once where it is nearest, and so is a label's key. */
function nearest(levels: EffectiveTag[][]) {
  const seen = new Set<number>();
  const keys = new Set<string>();
  return levels.map((level) =>
    level.filter((tag) => {
      if (seen.has(tag.tagId) || (tag.key !== null && keys.has(tag.key))) return false;
      seen.add(tag.tagId);
      if (tag.key !== null) keys.add(tag.key);
      return true;
    }),
  );
}

/** Each key the folders below one hold, once, the nearest first, as `tags::keys_below` answers. */
function keysBelow(folderId: number): KeyBelow[] {
  const found: KeyBelow[] = [];
  let level = FOLDERS[folderId] ?? [];
  while (level.length > 0) {
    const sorted = [...level].sort((a, b) => a.title.localeCompare(b.title) || a.id - b.id);
    for (const child of sorted) {
      for (const tag of ownOf(child.id).tags) {
        if (tag.key !== null && !found.some((one) => one.key === tag.key)) {
          found.push({ key: tag.key, folder: { id: child.id, title: child.title } });
        }
      }
    }
    level = sorted.flatMap((child) => FOLDERS[child.id] ?? []);
  }
  return found;
}

/** Why a folder cannot take a key it does not hold, as `tags::set_folder_label` refuses it. */
function keyHeldElsewhere(folderId: number, key: string) {
  const above = crumbs(folderId)
    .folders.slice(0, -1)
    .reverse()
    .find((crumb) => ownOf(crumb.id).tags.some((tag) => tag.key === key));
  if (above) return `${key} comes from ${above.title}`;
  const below = keysBelow(folderId).find((one) => one.key === key);
  return below ? `${below.folder.title} below already holds ${key}` : null;
}

/** Each file's own tags, in the order they were added. */
const ITEM_TAGS = new Map<number, string[]>();

/** What a file carries, as `item_tags` answers: its own, then each folder's from the source down. */
function itemTags(itemId: number): EffectiveTag[] {
  const row = everyItem().find((item) => item.id === itemId);
  if (!row) return [];
  const inherited = nearest(heldDown(row.folderId).reverse()).reverse().flat();
  const own = (ITEM_TAGS.get(itemId) ?? [])
    .filter((value) => !inherited.some((tag) => tag.key === null && tag.value === value))
    .map((value) => ({ tagId: tagId(null, value), key: null, value, from: null, name: false }));
  return [...own, ...inherited];
}

/** What a set carries, as `selection_tag_coverage` answers: their own, then each folder's in path order. */
function coverage(itemIds: readonly number[]): Coverage {
  const rows = everyItem().filter((item) => itemIds.includes(item.id));
  const own = new Map<number, Covered>();
  const given = new Map<number, { folder: Crumb; under: number; tags: Map<number, Covered> }>();
  const count = (into: Map<number, Covered>, tag: EffectiveTag) => {
    const held = into.get(tag.tagId);
    if (held) held.files += 1;
    else into.set(tag.tagId, { ...tag, files: 1 });
  };
  for (const row of rows) {
    for (const crumb of crumbs(row.folderId).folders) {
      const at = given.get(crumb.id) ?? { folder: crumb, under: 0, tags: new Map() };
      at.under += 1;
      given.set(crumb.id, at);
    }
    for (const tag of itemTags(row.id)) {
      if (!tag.from) count(own, tag);
      else {
        const at = given.get(tag.from.id);
        if (at) count(at.tags, tag);
      }
    }
  }
  const strip = ({ tagId, key, value, name, files }: Covered): Covered => ({
    tagId,
    key,
    value,
    name,
    files,
  });
  const path = (id: number) => crumbs(id).folders.map((crumb) => crumb.title.toLowerCase());
  const before = (a: string[], b: string[]) => {
    for (let at = 0; at < Math.min(a.length, b.length); at++) {
      if (a[at] !== b[at]) return (a[at] ?? "") < (b[at] ?? "") ? -1 : 1;
    }
    return a.length - b.length;
  };
  const rank = (tag: Covered) => (tag.name ? 0 : tag.key === null ? 1 : 2);
  return {
    files: rows.length,
    own: [...own.values()]
      .sort((a, b) => b.files - a.files || a.value.localeCompare(b.value))
      .map(strip),
    folders: [...given.values()]
      .filter((one) => one.tags.size > 0)
      .sort((a, b) => before(path(a.folder.id), path(b.folder.id)))
      .map((one) => ({
        folder: one.folder,
        under: one.under,
        tags: [...one.tags.values()].sort((a, b) => rank(a) - rank(b)).map(strip),
      })),
  };
}

/** A folder's band, as `folder_detail` answers: its own tags, then each folder's above it. */
function folderDetail(folderId: number): FolderDetail | null {
  const isRoot = SOURCES.some((one) => one.rootFolderId === folderId);
  if (!isRoot && !parents().has(folderId)) return null;
  const { folders, home } = crumbs(folderId);
  if (!home) return null;
  const levels = heldDown(folderId).map((level) =>
    level.map((tag) => (tag.from?.id === folderId ? { ...tag, from: null } : tag)),
  );
  const [self = [], ...above] = nearest(levels.reverse());
  const own = ownOf(folderId);
  const pictures = coverChoices(folderId);
  const standing = pictures.find((item) => item.id === own.cover) ?? pictures[0];
  return {
    id: folderId,
    sourceId: home.id,
    path: folders,
    status: own.status,
    statusSetAt: own.statusSetAt,
    favorite: isRoot ? home.favorite : (live(folderId)?.node.favorite ?? false),
    note: own.note,
    coverItemId: standing && standing.id === own.cover ? standing.id : null,
    coverFileId: standing?.id ?? null,
    cover: standing?.thumb ?? null,
    ownCount: ITEMS[folderId]?.length ?? 0,
    allCount: under(folderId).length,
    tags: [...self, ...above.reverse().flat()],
    keysBelow: keysBelow(folderId),
  };
}

/** A tag nothing carries any more, as a folder renamed leaves its old name behind. */
const UNUSED = new Set(["winter"]);

/** The vocabulary's own state: what the tags screen changes, and what its undo puts back. */
type Words = {
  folders: [number, { key: string | null; value: string }[]][];
  items: [number, string[]][];
  unused: string[];
};

function words(): Words {
  return {
    folders: [...OWN].map(([id, own]) => [id, own.tags.map((tag) => ({ ...tag }))]),
    items: [...ITEM_TAGS].map(([id, values]) => [id, [...values]]),
    unused: [...UNUSED],
  };
}

function putWords(before: Words) {
  for (const own of OWN.values()) own.tags = [];
  for (const [id, held] of before.folders) ownOf(id).tags = held;
  ITEM_TAGS.clear();
  for (const [id, values] of before.items) ITEM_TAGS.set(id, values);
  UNUSED.clear();
  for (const value of before.unused) UNUSED.add(value);
}

/** Every live folder: each source's own, and every one under it. */
const everyFolder = () => [...SOURCES.map((one) => one.rootFolderId), ...parents().keys()];

/** A term by the id `tagId` gave it. */
function termOf(id: unknown) {
  for (const [term, at] of TAG_IDS) {
    if (at !== id) continue;
    const split = term.indexOf(":");
    return { key: split > 0 ? term.slice(0, split) : null, value: term.slice(split + 1) };
  }
  return null;
}

type Held = { key: string | null; value: string };

const same = (key: string | null, value: string) => (tag: Held) =>
  tag.key === key && tag.value === value;

/** The library's tags and keys, as `list_tags` answers, counted from the mock library. */
function vocabulary(): Vocabulary {
  const files = everyItem();
  const carries = (key: string | null, value: string) =>
    files.filter((item) => itemTags(item.id).some(same(key, value))).length;
  const values = new Set<string>(UNUSED);
  const keyed = new Map<string, Set<string>>();
  for (const id of everyFolder()) {
    values.add(folderName(id).toLowerCase());
    for (const tag of ownOf(id).tags) {
      if (tag.key === null) values.add(tag.value);
      else keyed.set(tag.key, (keyed.get(tag.key) ?? new Set()).add(tag.value));
    }
  }
  for (const own of ITEM_TAGS.values()) for (const value of own) values.add(value);
  const holding = (key: string | null, value: string) =>
    everyFolder().filter((id) => ownOf(id).tags.some(same(key, value)));
  const tags: TagRow[] = [...values].sort().map((value) => {
    const named = everyFolder()
      .filter((id) => folderName(id).toLowerCase() === value)
      .map((id) => ({ id, title: folderName(id) }));
    const hand = holding(null, value).length;
    return {
      tagId: tagId(null, value),
      value,
      files: carries(null, value),
      folders: named.length + hand,
      named,
      ownFiles: [...ITEM_TAGS.values()].filter((own) => own.includes(value)).length,
      handFolders: hand,
    };
  });
  const keys: KeyRow[] = [...keyed]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([key, held]) => ({
      key,
      files: files.filter((item) => itemTags(item.id).some((tag) => tag.key === key)).length,
      folders: everyFolder().filter((id) => ownOf(id).tags.some((tag) => tag.key === key)).length,
      values: [...held].sort().map((value) => ({
        tagId: tagId(key, value),
        value,
        files: carries(key, value),
        folders: holding(key, value).length,
      })),
    }));
  return { tags, keys };
}

/** What stands in the way of merging one key into another, as `vocabulary::key_clash` finds it. */
function keyClash(from: string, into: string): KeyClash | null {
  for (const id of everyFolder()) {
    if (!ownOf(id).tags.some((tag) => tag.key === from)) continue;
    const folder = folderName(id);
    if (ownOf(id).tags.some((tag) => tag.key === into))
      return { kind: "both", folder, deleted: false };
    const above = crumbs(id)
      .folders.slice(0, -1)
      .reverse()
      .find((crumb) => ownOf(crumb.id).tags.some((tag) => tag.key === into));
    if (above) return { kind: "above", folder, above: above.title };
    const below = keysBelow(id).find((one) => one.key === into);
    if (below) return { kind: "below", folder, below: below.folder.title };
  }
  return null;
}

/**
 * One act on the vocabulary: each folder's and file's terms rewritten, or dropped for `null`,
 * none of them twice, and journalled with what it touched.
 */
function retag(
  change: Change,
  folderTerm: (tag: Held) => Held | null,
  itemTerm: (value: string) => string | null,
) {
  const before = words();
  const moved = (tag: Held) => {
    const term = folderTerm(tag);
    return !term || term.key !== tag.key || term.value !== tag.value;
  };
  const files = everyItem().filter((item) =>
    itemTags(item.id).some((tag) =>
      tag.from === null ? itemTerm(tag.value) !== tag.value : !tag.name && moved(tag),
    ),
  ).length;
  let folders = 0;
  for (const id of everyFolder()) {
    const own = ownOf(id);
    const next: Held[] = [];
    for (const tag of own.tags) {
      const term = folderTerm(tag);
      if (moved(tag)) folders += 1;
      const name = folderName(id).toLowerCase();
      const itsName = term?.key === null && term.value === name;
      if (term && !itsName && !next.some(same(term.key, term.value))) next.push(term);
    }
    own.tags = next;
  }
  for (const [id, values] of ITEM_TAGS) {
    const next: string[] = [];
    for (const value of values) {
      const term = itemTerm(value);
      if (term !== null && !next.includes(term)) next.push(term);
    }
    ITEM_TAGS.set(id, next);
  }
  return record([{ op: "retag", change, files, folders, before }]);
}

type Args = Record<string, unknown>;

// The clipboard and Explorer, as far as the mock has them: the app's own Copy puts its files'
// paths here, and a path outside the library is a file to copy in, or a folder when it has no dot.
let clipboard: string[] = [];
let nextCopyJob = 1;

const isFolderPath = (path: string) => !/\.[^\\/]+$/.test(path);
const lastName = (path: string) =>
  path
    .split(/[\\/]+/)
    .filter(Boolean)
    .at(-1) ?? path;
const parentOf = (path: string) => path.replace(/[\\/]+[^\\/]*$/, "").toLowerCase();

function carriedBy(paths: readonly string[]): Carried {
  const folders = paths.filter(isFolderPath).length;
  return { files: paths.length - folders, folders };
}

/** A folder's directory, as the Rust side resolves one. */
function dirOf(folderId: number) {
  const { folders, home } = crumbs(folderId);
  return [home?.root ?? "", ...folders.slice(1).map((crumb) => crumb.title)].join("\\");
}

/** A copy in, at once: refused whole as Rust refuses one, or done, its end heard a moment later. */
function copyIn(folderId: number, paths: readonly string[]): CopyStart {
  const carried = carriedBy(paths);
  if (paths.length === 0) return { kind: "empty" };
  const { home } = crumbs(folderId);
  if (home && !home.reachable)
    return { kind: "refused", why: { kind: "offline", source: home.title } };
  const dir = dirOf(folderId).toLowerCase();
  const itself = paths.find(
    (one) =>
      isFolderPath(one) && (dir === one.toLowerCase() || dir.startsWith(`${one.toLowerCase()}\\`)),
  );
  if (itself) return { kind: "refused", why: { kind: "intoItself", name: lastName(itself) } };
  const to = placeName(folderId);
  if (paths.every((one) => parentOf(one) === dir)) {
    return { kind: "refused", why: { kind: "alreadyIn", place: to, carried } };
  }
  const steps: Step[] = [];
  const refused: Stayed[] = [];
  const outside = (path: string, reason: Reason): Stayed => ({
    kind: isFolderPath(path) ? "folder" : "file",
    id: 0,
    name: lastName(path),
    at: { kind: "outside", dir: path.replace(/[\\/]+[^\\/]*$/, ""), into: folderId },
    reason,
  });
  for (const path of paths) {
    const name = lastName(path);
    if (parentOf(path) === dir) {
      refused.push(outside(path, { kind: "alreadyIn", place: to }));
    } else if (isFolderPath(path)) {
      if (folderTaken(folderId, name)) {
        refused.push(outside(path, { kind: "nameTaken", place: to, name, folder: true }));
        continue;
      }
      const node = folder(nextFolderId++, name, 0, 0);
      attach(node, folderId);
      steps.push({ op: "copyFolder", node, parent: folderId, into: folderId });
    } else {
      const [item] = items(folderId, [name]);
      if (!item) continue;
      if (taken(folderId, name, item)) {
        refused.push(outside(path, { kind: "nameTaken", place: to, name, folder: false }));
        continue;
      }
      ITEMS[folderId] = [...(ITEMS[folderId] ?? []), item];
      const drive = binlessFolders.get(folderId);
      if (drive) binless.set(item.id, drive);
      recount();
      steps.push({ op: "copy", item, into: folderId });
    }
  }
  const jobId = nextCopyJob++;
  const copied: Copied = {
    jobId,
    folderId,
    to,
    batch: record(steps),
    whole: carried.files,
    refused,
    cancelled: false,
    stopped: null,
  };
  setTimeout(() => void emit("copy-done", copied));
  return { kind: "started", jobId, to, carried };
}

/** The zips exports have written, so a second to the same name is refused as Rust refuses it. */
const ZIPS = new Set<string>();
let nextExportJob = 9000;
const exporting = new Map<number, Exporting>();

/** A moment as an export names it: a camera's clock as written, any other in the local zone. */
function exportStamp(at: number, floating: boolean) {
  const time = new Date(at * 1000);
  const part = (local: number, utc: number) => String(floating ? utc : local).padStart(2, "0");
  return [
    floating ? time.getUTCFullYear() : time.getFullYear(),
    part(time.getMonth() + 1, time.getUTCMonth() + 1),
    part(time.getDate(), time.getUTCDate()),
    part(time.getHours(), time.getUTCHours()),
    part(time.getMinutes(), time.getUTCMinutes()),
    part(time.getSeconds(), time.getUTCSeconds()),
  ].join("-");
}

/** A scope's files as an export gathers them, in the zip's order, and those on a drive that is away. */
function gatherExport(scope: Scope) {
  const rows =
    scope.kind === "branch"
      ? branch(scope.folderId)
      : everyItem().filter((row) => scope.itemIds.includes(row.id));
  const entries: { row: ItemRow; dir: string[]; keep: string; folders: string }[] = [];
  const away: Stayed[] = [];
  const offline: string[] = [];
  for (const row of rows) {
    const { folders, home } = crumbs(row.folderId);
    if (!home) continue;
    const titles = folders.map((crumb) => crumb.title);
    if (!home.reachable) {
      if (!offline.includes(home.title)) offline.push(home.title);
      away.push({
        kind: "file",
        id: row.id,
        name: row.diskName,
        at: { kind: "folder", folderId: row.folderId, path: titles },
        reason: { kind: "offline", source: home.title },
      });
      continue;
    }
    const from =
      scope.kind === "branch"
        ? Math.max(
            folders.findIndex((c) => c.id === scope.folderId),
            0,
          )
        : 0;
    const named =
      folders.length > 1
        ? (titles.at(-1) ?? "")
        : home.kind === "sorting"
          ? "Sorting Box"
          : home.title;
    const taken = takenAt(row);
    const stamp = exportStamp(taken ?? row.mtime, taken !== null && row.kind !== "video");
    entries.push({
      row,
      dir: titles.slice(from),
      keep: row.diskName,
      folders: `${named} - ${stamp}.${row.ext}`,
    });
  }
  const key = (entry: (typeof entries)[number]) =>
    [...entry.dir.map((title) => `1${title.toLowerCase()}`), `0${entry.keep.toLowerCase()}`].join(
      "\u0000",
    );
  entries.sort((a, b) => (key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : a.row.id - b.row.id));
  return { entries, away, offline };
}

function exportPlanOf(scope: Scope): Plan {
  const { entries, away, offline } = gatherExport(scope);
  const [first] = entries;
  if (!first)
    return away.length > 0 ? { kind: "away", files: away.length, offline } : { kind: "empty" };
  return {
    kind: "ready",
    whole: entries.length + away.length,
    away: away.length,
    offline,
    first: { dir: `${first.dir.join("/")}/`, keep: first.keep, folders: first.folders },
  };
}

function zipNamed(path: string) {
  const dir = path.replace(/[\\/][^\\/]*$/, "");
  return { zip: lastName(path), place: lastName(dir), dir };
}

function sendExports() {
  void emit("job-progress", COMMANDS.index_progress?.({}) as Progress);
}

/** One file moved into a folder, or refused there as a name taken. */
function moveOne(item: ItemRow, to: number, steps: Step[], refused: Stayed[]) {
  if (item.folderId === to) return;
  if (taken(to, item.diskName, item)) {
    const reason = { kind: "nameTaken" as const, place: placeName(to), folder: false };
    refused.push(stayedIn(item, { ...reason, name: item.diskName }));
    return;
  }
  steps.push({ op: "move", item, from: item.folderId });
  relocate(item, to);
}

// `?failures` fills the list of what the walk could not read, one of each kind of row.
const FAILURES: Failure[] = [
  {
    jobId: 1,
    kind: "thumb",
    path: ["Trips", "Cairo", "_DSC4411.ARW"],
    itemId: 1,
    folderId: 6,
    reason: { kind: "unsupported" },
    attempts: 1,
  },
  {
    jobId: 2,
    kind: "thumb",
    path: ["Trips", "Cairo", "clip_0007.mov"],
    itemId: 2,
    folderId: 6,
    reason: { kind: "noFfmpeg" },
    attempts: 1,
  },
  {
    jobId: 3,
    kind: "thumb",
    path: ["People", "scan 03.tif"],
    itemId: 3,
    folderId: 5,
    reason: { kind: "permissionDenied" },
    attempts: 2,
  },
  {
    jobId: 4,
    kind: "index_folder",
    path: ["People"],
    itemId: null,
    folderId: 5,
    reason: { kind: "busy" },
    attempts: 2,
  },
  {
    jobId: 5,
    kind: "index",
    path: [],
    itemId: null,
    folderId: null,
    reason: { kind: "other" },
    attempts: 2,
  },
];
const failures = () => (new URLSearchParams(location.search).has("failures") ? FAILURES : []);

// `?walking` has a walk reading the first source, so its row in Settings says so.
const walkingSource = () =>
  new URLSearchParams(location.search).has("walking") ? (SOURCES[0]?.id ?? null) : null;

// `?undo-fails` has every undo fail on a full disk, its act left in the journal.
let undoFailing = false;
let lookupFailing = false;
let redoFailing = false;
let redoStopsAfter: number | null = null;
let redoStays = 0;
const undoFails = () => undoFailing || new URLSearchParams(location.search).has("undo-fails");
const diskFull = () => Promise.reject<AppError>({ kind: "io", reason: { kind: "diskFull" } });

// `?across` makes every move of files one between drives: a job with its line, so its Cancel
// can be reached.
const movesAcross = () => new URLSearchParams(location.search).has("across");
let nextMoveJob = 8000;
const moving = new Map<number, Moving>();
const cancelMoves = new Map<number, () => void>();
const MOVE_STEP_MS = 900;

/** A move between drives, a file a step, ending as the Rust job ends: what went, as one batch. */
function startMoveJob(going: ItemRow[], to: number): ItemsMoved {
  const jobId = nextMoveJob++;
  const whole = going.length;
  const steps: Step[] = [];
  const refused: Stayed[] = [];
  moving.set(jobId, {
    jobId,
    folderId: to,
    to: placeName(to),
    done: 0,
    whole,
    back: false,
    redo: false,
  });
  const ended = (cancelled: boolean) => {
    moving.delete(jobId);
    cancelMoves.delete(jobId);
    sendExports();
    const batch = record(steps);
    const moved: Moved = {
      jobId,
      folderId: to,
      to: placeName(to),
      batch,
      whole,
      refused,
      cancelled,
      stopped: null,
    };
    void emit("move-done", moved);
  };
  const step = () => {
    const line = moving.get(jobId);
    if (!line) return;
    const item = going[line.done];
    if (!item) return ended(false);
    moveOne(item, to, steps, refused);
    moving.set(jobId, { ...line, done: line.done + 1 });
    sendExports();
    setTimeout(step, MOVE_STEP_MS);
  };
  setTimeout(() => {
    sendExports();
    setTimeout(step, MOVE_STEP_MS);
  });
  cancelMoves.set(jobId, () => ended(true));
  return { kind: "started", jobId };
}

/** An undo, which under `?across` moves files back between drives as a job with its line. */
function undoNow(at: number): Undoing {
  const one = journal[at];
  if (movesAcross() && one?.steps.some((step) => step.op === "move")) return startUndoJob(at);
  return { kind: "done", report: takeBack(at) };
}

/**
 * An undo moving files back, a file a step, ending as the Rust job ends: what came back, or,
 * cancelled, nothing, the act still for Ctrl+Z.
 */
function startUndoJob(at: number): Undoing {
  const [entry] = journal.splice(at, 1) as [(typeof journal)[number]];
  const batch = describeBatch(entry.batchId, entry.steps);
  const jobId = nextMoveJob++;
  const whole = entry.steps.length;
  const to = batch.act.kind === "move" ? (batch.act.from ?? "") : "";
  const [first] = entry.steps;
  const folderId = first?.op === "move" ? first.from : 0;
  moving.set(jobId, { jobId, folderId, to, done: 0, whole, back: true, redo: false });
  const ended = (cancelled: boolean) => {
    moving.delete(jobId);
    cancelMoves.delete(jobId);
    journal.push(entry);
    sendExports();
    const report: UndoReport = cancelled
      ? { batch, filesBack: 0, foldersBack: 0, stayed: [], stopped: false }
      : takeBack(journal.length - 1);
    const undid: Undid = { jobId, report, cancelled, stopped: null, redo: !cancelled };
    void emit("undo-done", undid);
  };
  const step = () => {
    const line = moving.get(jobId);
    if (!line) return;
    if (line.done >= whole) return ended(false);
    moving.set(jobId, { ...line, done: line.done + 1 });
    sendExports();
    setTimeout(step, MOVE_STEP_MS);
  };
  setTimeout(() => {
    sendExports();
    setTimeout(step, MOVE_STEP_MS);
  });
  cancelMoves.set(jobId, () => ended(true));
  const itemIds = entry.steps.flatMap((one) => (one.op === "move" ? [one.item.id] : []));
  return { kind: "started", jobId, itemIds };
}

/** A redo, which under `?across` moves files between drives again as a job with its line. */
function redoNow(at: number): Undoing {
  const one = undone[at];
  if (movesAcross() && one?.steps.some((step) => step.op === "move")) return startRedoJob(at);
  return { kind: "done", report: carryOutAgain(at) };
}

/**
 * A redo moving files again, a file a step, ending as the Rust job ends: what went, or,
 * cancelled, nothing, the act still for Ctrl+Y.
 */
function startRedoJob(at: number): Undoing {
  const [entry] = undone.splice(at, 1) as [(typeof undone)[number]];
  const { batch } = entry;
  const jobId = nextMoveJob++;
  const whole = entry.steps.length;
  const to = batch.act.kind === "move" ? batch.act.to : "";
  const folderId = entry.into;
  moving.set(jobId, { jobId, folderId, to, done: 0, whole, back: false, redo: true });
  const ended = (cancelled: boolean) => {
    moving.delete(jobId);
    cancelMoves.delete(jobId);
    const kept = Math.min(at, undone.length);
    undone.splice(kept, 0, entry);
    sendExports();
    const report: UndoReport = cancelled
      ? { batch, filesBack: 0, foldersBack: 0, stayed: [], stopped: false }
      : carryOutAgain(kept);
    const redid: Redid = { jobId, report, cancelled, stopped: null, redo: cancelled };
    void emit("redo-done", redid);
  };
  const step = () => {
    const line = moving.get(jobId);
    if (!line) return;
    if (line.done >= whole) return ended(false);
    moving.set(jobId, { ...line, done: line.done + 1 });
    sendExports();
    setTimeout(step, MOVE_STEP_MS);
  };
  setTimeout(() => {
    sendExports();
    setTimeout(step, MOVE_STEP_MS);
  });
  cancelMoves.set(jobId, () => ended(true));
  const itemIds = entry.steps.flatMap((one) => (one.op === "move" ? [one.item.id] : []));
  return { kind: "started", jobId, itemIds };
}

/** An export that takes a few moments, its line moving, so its Cancel can be reached. */
function startExportJob(scope: Scope, path: string): ExportStart {
  const named = zipNamed(path);
  if (ZIPS.has(path)) return { kind: "taken", zip: named.zip, place: named.place };
  const { entries, away } = gatherExport(scope);
  const jobId = nextExportJob++;
  const whole = entries.length + away.length;
  exporting.set(jobId, { jobId, zip: named.zip, path, done: away.length, whole });
  const ended = (end: End, written: number) => {
    exporting.delete(jobId);
    sendExports();
    const done: Exported = { jobId, path, ...named, whole, written, skipped: away, end };
    void emit("export-done", done);
  };
  const step = () => {
    const line = exporting.get(jobId);
    if (!line) return;
    if (line.done >= whole) {
      ZIPS.add(path);
      ended({ kind: entries.length > 0 ? "written" : "nothing" }, entries.length);
      return;
    }
    exporting.set(jobId, { ...line, done: line.done + 1 });
    sendExports();
    setTimeout(step, EXPORT_STEP_MS);
  };
  setTimeout(step, EXPORT_STEP_MS);
  cancelExports.set(jobId, () => ended({ kind: "cancelled" }, 0));
  return { kind: "started", jobId };
}

const EXPORT_STEP_MS = 600;
const cancelExports = new Map<number, () => void>();

let storedPreferences: unknown = null;

/** The backups the sheet draws: a week of them, newest first, the 9 October one unreadable. */
function backupsDrawn(): Backup[] {
  const day = new Date();
  day.setHours(0, 0, 0, 0);
  const at = (daysAgo: number, hours: number, minutes: number) =>
    Math.floor(day.getTime() / 1000) - daysAgo * 86_400 + hours * 3600 + minutes * 60;
  const drawn: [number, number, number, Taken, number][] = [
    [0, 9, 14, "hand", 48],
    [1, 9, 41, "launch", 48],
    [3, 9, 5, "launch", 47],
    [5, 19, 22, "launch", 47],
    [6, 9, 30, "launch", 46],
    [7, 8, 47, "launch", 46],
    [8, 8, 12, "launch", 45],
  ];
  return drawn.map(([daysAgo, hours, minutes, how, mb]) => {
    const takenAt = at(daysAgo, hours, minutes);
    return { name: `index-${takenAt}000-${how}.db`, takenAt, how, bytes: mb * MB, readable: true };
  });
}

const MB = 1024 * 1024;
const BACKUP_STEP_MS = 300;
// `?no-backups` empties the folder, `?backup-refused` refuses the launch's and Back Up Now.
const backupsWanted = () => new URLSearchParams(location.search);
let backups: Backup[] = backupsWanted().has("no-backups") ? [] : backupsDrawn();
let backupsKept = 7;
const unreadable = backupsDrawn()[4]?.name;

let launchRefusal: Reason | null = backupsWanted().has("backup-refused")
  ? { kind: "diskFull" }
  : null;

/** Puts the backups back as drawn, for tests, and says how the launch's backup ended. */
export function resetBackups(refused: Reason | null = null) {
  backups = backupsDrawn();
  backupsKept = 7;
  launchRefusal = refused;
  forgetting = null;
}

function takeBackup(how: Taken): Backup {
  const takenAt = Math.max(Math.floor(Date.now() / 1000), (backups[0]?.takenAt ?? 0) + 1);
  return { name: `index-${takenAt}000-${how}.db`, takenAt, how, bytes: 48 * MB, readable: true };
}

function rotateBackups(spare?: string) {
  backups = backups.filter((backup, at) => at < backupsKept || backup.name === spare);
}

function backUpNow(): Promise<Backup | null> {
  if (backupsWanted().has("backup-refused")) {
    const full: AppError = { kind: "refused", reason: { kind: "diskFull" } };
    return Promise.reject(full);
  }
  return new Promise((resolve) =>
    setTimeout(() => {
      const taken = takeBackup("hand");
      backups = [taken, ...backups];
      rotateBackups();
      resolve(taken);
    }, BACKUP_STEP_MS * 3),
  );
}

// `?restore-forgets` has every restore forget Archive's three files in the Recycle Bin.
/** What every restore forgets of the Trash, as Archive added since with three files there;
 * `unknown` has asking what it forgets fail. */
type Forgetting = { forgets: Forgets; unknown?: boolean };
let forgetting: Forgetting | null = backupsWanted().has("restore-forgets")
  ? { forgets: { sources: ["Archive"], files: 3 } }
  : null;

/** Has every restore forget files in the Trash, for tests. */
export function forgetOnRestore(next: Forgetting | null) {
  forgetting = next;
}

// The Recycle Bin as far as the Trash sees it, for tests and for looking. `?bin-refuses` has it
// refuse whatever Delete sends it.
let binRefuses = new Set<number>();
/** Trashed files emptied from the bin outside the app, which an undo still finds gone. */
const emptiedOutside = new Set<number>();

// Commands made to fail with a reason, for tests and for looking: `?fails=reveal_item` has each
// one named fail as Windows refusing access.
const failing = new Map<string, Reason>();

/** Has a command fail with this reason, or work again with `null`. */
export function failCommand(cmd: string, reason: Reason | null) {
  if (reason) failing.set(cmd, reason);
  else failing.delete(cmd);
}

function failureOf(cmd: string): Reason | undefined {
  const named = new URLSearchParams(location.search).get("fails")?.split(",") ?? [];
  return failing.get(cmd) ?? (named.includes(cmd) ? { kind: "permissionDenied" } : undefined);
}

/** Has every redo fail on a full disk, or succeed again. */
export function failRedo(failing: boolean) {
  redoFailing = failing;
}

/**
 * Has every redo stop after this many rows, as a newer act journalled meanwhile does, the first
 * `stays` of them open in another app; or not.
 */
export function stopRedoAfter(rows: number | null, stays = 0) {
  redoStopsAfter = rows;
  redoStays = stays;
}

/** Has every undo fail, or succeed again, as `?undo-fails` does; and the look for its act, too. */
export function failUndo(failing: boolean, lookupToo = false) {
  undoFailing = failing;
  lookupFailing = failing && lookupToo;
}

/** Has the Recycle Bin refuse these files when Delete sends them there. */
export function refuseRecycling(itemIds: readonly number[]) {
  binRefuses = new Set(itemIds);
}

/** Empties these trashed files from the Recycle Bin behind the app's back, as Explorer would. */
export function emptyOutside(itemIds: readonly number[]) {
  for (const id of itemIds) if (trashed.has(id)) emptiedOutside.add(id);
}

/** Files on a drive with no Recycle Bin, by the drive's name. `?no-bin` puts Cairo's on one. */
const binless = new Map<number, string>();
/** Folders on such a drive, so what is copied or restored into them is on it too. */
const binlessFolders = new Map<number, string>();
/** Files that would not go when permanently deleted, as one open in another app. */
const undeletable = new Set<number>();
/** Files permanently deleted, which only a test's reset brings back. */
let goneForGood: ItemRow[] = [];
/** Folders deleted with nothing journalled, every file in them permanently deleted. */
let foldersGoneForGood: { node: FolderNode; parent: number }[] = [];

/** Puts these files on a drive with no Recycle Bin. */
export function onDriveWithoutBin(itemIds: readonly number[], drive: string) {
  for (const id of itemIds) binless.set(id, drive);
}

/** Has these files refuse to be permanently deleted. */
export function refuseDeleting(itemIds: readonly number[]) {
  for (const id of itemIds) undeletable.add(id);
}

/** The Recycle Bin as it starts: it takes everything, and nothing was emptied from it. */
export function resetBin() {
  binRefuses = new Set();
  emptiedOutside.clear();
  binless.clear();
  binlessFolders.clear();
  undeletable.clear();
  for (const item of goneForGood) ITEMS[item.folderId] = [...(ITEMS[item.folderId] ?? []), item];
  goneForGood = [];
  for (const { node, parent } of foldersGoneForGood) attach(node, parent);
  foldersGoneForGood = [];
  recount();
}

if (backupsWanted().has("bin-refuses")) refuseRecycling(allItems().map((item) => item.id));
if (backupsWanted().has("no-bin")) {
  onDriveWithoutBin(
    (ITEMS[6] ?? []).map((item) => item.id),
    "USB Drive (E:)",
  );
  binlessFolders.set(6, "USB Drive (E:)");
}

/** Which of these files are on drives with no Recycle Bin, under each drive. */
function binlessAmong(rows: readonly ItemRow[]): BinlessDrive[] {
  const drives: BinlessDrive[] = [];
  for (const item of rows) {
    const drive = binless.get(item.id);
    if (!drive) continue;
    const file = { id: item.id, name: item.diskName, bytes: item.sizeBytes };
    const held = drives.find((one) => one.drive === drive);
    if (held) held.files.push(file);
    else drives.push({ drive, files: [file] });
  }
  return drives;
}

/** Deletes a file outright, as a walk would then find it gone: nothing keeps it. */
function deleteOutright(item: ItemRow) {
  undone.length = 0;
  ITEMS[item.folderId] = (ITEMS[item.folderId] ?? []).filter((other) => other !== item);
  binless.delete(item.id);
  goneForGood.push(item);
  recount();
}

/** A trashed row whose file is gone from the bin leaves the Trash, its tags with it. */
function retireGone(item: ItemRow) {
  ITEMS[TRASH] = (ITEMS[TRASH] ?? []).filter((other) => other !== item);
  trashed.delete(item.id);
  recount();
}

/** What Restore or Undo says of a file emptied from the bin outside the app, its row retired. */
function goneFromBin(item: ItemRow, to = item.folderId): Stayed | null {
  if (!emptiedOutside.has(item.id)) return null;
  retireGone(item);
  const reason = { kind: "goneFromBin" as const, name: item.diskName, place: placeName(to) };
  return { kind: "file", id: item.id, name: item.diskName, at: { kind: "recycleBin" }, reason };
}

function lookInBin(): Looked {
  const gone = (ITEMS[TRASH] ?? []).filter((item) => emptiedOutside.has(item.id));
  for (const item of gone) {
    dropFromJournal(item);
    retireGone(item);
  }
  return { retired: gone.length, restored: 0 };
}

/** How long the mock takes over each file it empties, so the head is seen counting. */
const EMPTY_STEP_MS = 150;

/** Where the mock's Recycle Bin keeps a trashed file, named afresh each time it is sent. */
const binPathOf = (item: ItemRow) => {
  const went = trashed.get(item.id);
  return went ? `C:\\$Recycle.Bin\\S-1-5-21\\$R${item.id}-${went.at}` : null;
};

function toEmpty(): ToEmpty {
  const held = [...(ITEMS[TRASH] ?? [])].sort(
    (a, b) => (trashed.get(a.id)?.at ?? 0) - (trashed.get(b.id)?.at ?? 0) || a.id - b.id,
  );
  return {
    files: held.map((item) => ({ itemId: item.id, binPath: binPathOf(item) })),
    held: { count: held.length, bytes: held.reduce((sum, item) => sum + item.sizeBytes, 0) },
  };
}

/** Takes an emptied file out of every act, so an undo passes over it. */
function dropFromJournal(item: ItemRow) {
  for (const batch of journal) {
    const held = batch.steps.some((step) => "item" in step && step.item === item);
    batch.steps = batch.steps.flatMap((step): Step[] => {
      if ("item" in step) return step.item === item ? [] : [step];
      if (step.op === "tag") {
        const items = step.items.filter((one) => one !== item);
        return items.length > 0 ? [{ ...step, items }] : [];
      }
      if (step.op === "untag") {
        const items = step.items.filter((one) => one.item !== item);
        return items.length > 0 ? [{ ...step, items }] : [];
      }
      return [step];
    });
    if (held && batch.steps.every((step) => step.op === "deleteFolder")) batch.steps = [];
  }
  for (let at = journal.length - 1; at >= 0; at--) {
    if (journal[at]?.steps.length === 0) journal.splice(at, 1);
  }
}

/** Permanently deletes the files counted still in the Trash, one at a time, as the Rust job does. */
function emptyTrash(counted: readonly Counted[]): number {
  undone.length = 0;
  const emptied: Emptied = { deleted: 0, bytes: 0, gone: 0, kept: 0, stayed: [] };
  const jobId = nextDeleteJob++;
  deleting.set(jobId, { jobId, kind: "empty", name: "", done: 0, whole: counted.length });
  setTimeout(sendExports);
  let at = 0;
  const step = () => {
    const one = counted[at];
    if (!one) {
      deleting.delete(jobId);
      sendExports();
      const ended: Deleted = { kind: "empty", jobId, emptied, cancelled: false, stopped: null };
      void emit("delete-done", ended);
      return;
    }
    const item = (ITEMS[TRASH] ?? []).find((held) => held.id === one.itemId);
    if (item && binPathOf(item) === one.binPath) {
      if (emptiedOutside.has(item.id)) {
        dropFromJournal(item);
        retireGone(item);
        emptied.gone += 1;
      } else if (undeletable.has(item.id)) {
        emptied.kept += 1;
        emptied.stayed.push({
          kind: "file",
          id: item.id,
          name: item.diskName,
          at: { kind: "trash" },
          reason: { kind: "inUse" },
        });
      } else {
        dropFromJournal(item);
        retireGone(item);
        goneForGood.push(item);
        emptied.deleted += 1;
        emptied.bytes += item.sizeBytes;
      }
    }
    at += 1;
    const line = deleting.get(jobId);
    if (line) deleting.set(jobId, { ...line, done: at });
    sendExports();
    setTimeout(step, EMPTY_STEP_MS);
  };
  setTimeout(step, EMPTY_STEP_MS);
  return jobId;
}

// More files than a delete sends at once make it a job, as on the Rust side.
const AT_ONCE = 10;
let nextDeleteJob = 9000;
const deleting = new Map<number, Deleting>();
const cancelDeletes = new Map<number, () => void>();
const DELETE_STEP_MS = 300;

/** One file sent to the Recycle Bin, or refused as the bin or its drive would. */
function trashOne(item: ItemRow, steps: Step[], refused: Stayed[]) {
  const drive = binless.get(item.id);
  if (drive) {
    refused.push(stayedIn(item, { kind: "noBin", drive }));
    return;
  }
  if (binRefuses.has(item.id)) {
    refused.push(stayedIn(item, { kind: "binRefused" }));
    return;
  }
  steps.push({ op: "trash", item, from: item.folderId });
  toTrash(item);
}

/** A delete on the queue, a file a step, cancelled after the file in hand. */
function startDeleteJob(
  kind: Deleting["kind"],
  name: string,
  going: readonly ItemRow[],
  each: (item: ItemRow) => void,
  ended: (jobId: number, cancelled: boolean) => Deleted,
) {
  const jobId = nextDeleteJob++;
  deleting.set(jobId, { jobId, kind, name, done: 0, whole: going.length });
  const end = (cancelled: boolean) => {
    deleting.delete(jobId);
    cancelDeletes.delete(jobId);
    sendExports();
    void emit("delete-done", ended(jobId, cancelled));
  };
  const step = () => {
    const line = deleting.get(jobId);
    if (!line) return;
    const item = going[line.done];
    if (!item) return end(false);
    each(item);
    deleting.set(jobId, { ...line, done: line.done + 1 });
    sendExports();
    setTimeout(step, DELETE_STEP_MS);
  };
  setTimeout(() => {
    sendExports();
    setTimeout(step, DELETE_STEP_MS);
  });
  cancelDeletes.set(jobId, () => end(true));
  return jobId;
}

function withTrashCount(one: SourceSummary): SourceSummary {
  const trashCount = [...trashed.values()].filter((gone) => gone.home.id === one.id).length;
  return { ...one, trashCount };
}

/** Retitles a source as `sources::rename` does; its root folder and inherited tag read it off. */
function renameSource(id: number, title: string) {
  const one = SOURCES.find((candidate) => candidate.id === id);
  if (!one) return invalid();
  const name = title.trim();
  if (name) one.title = name;
  return null;
}

/** Makes a source a library or a sorting one, as `sources::set_kind` does. */
function setSourceKind(id: number, kind: SourceKind) {
  const one = SOURCES.find((candidate) => candidate.id === id);
  if (!one) return invalid();
  one.kind = kind;
  return null;
}

/** Forgets a source and its files in the Trash, which stay in the Recycle Bin. Its folders stay. */
function removeSource(id: number) {
  for (const item of (ITEMS[TRASH] ?? []).filter((one) => trashed.get(one.id)?.home.id === id))
    retireGone(item);
  const at = SOURCES.findIndex((one) => one.id === id);
  if (at >= 0) SOURCES.splice(at, 1);
  return null;
}

function restoreBackup(name: string): Promise<Restored> | Restored {
  const from = backups.find((backup) => backup.name === name);
  if (!from) return invalid() as never;
  if (from.name === unreadable || !from.readable) {
    from.readable = false;
    return { kind: "unreadable", from };
  }
  forgetting = null;
  return new Promise((resolve) => {
    let percent = 0;
    const step = () => {
      percent = Math.min(100, percent + 25);
      void emit("restore-progress", percent);
      if (percent < 100) {
        setTimeout(step, BACKUP_STEP_MS);
        return;
      }
      const back = takeBackup("restore");
      backups = [back, ...backups];
      rotateBackups(name);
      resolve({ kind: "restored", from, back });
    };
    setTimeout(step, BACKUP_STEP_MS);
  });
}

function shelved(): Shelved {
  return { backups, keep: backupsKept, dir: "D:\\Filmstrip\\data\\backups", writing: false };
}

const COMMANDS: Record<string, (args: Args) => unknown> = {
  ui_preferences: () => storedPreferences,
  set_ui_preferences: ({ preferences }) => {
    storedPreferences = preferences;
    return null;
  },
  // `?no-sources` empties the library, which is the only way to see the doorways it draws instead.
  list_sources: () =>
    new URLSearchParams(location.search).has("no-sources") ? [] : SOURCES.map(withTrashCount),
  add_source: () => invalid(),
  // The picker is the system's, so outside Tauri there is nothing to open and nothing chosen.
  pick_folder: () => null,
  rename_source: ({ id, title }) => renameSource(id as number, title as string),
  set_source_kind: ({ id, kind }) => setSourceKind(id as number, kind as SourceKind),
  reveal_source: () => null,
  remove_source: ({ id }) => removeSource(id as number),
  reveal_folder: () => null,
  reveal_held: () => null,
  read_folder_again: () => null,
  create_folder: ({ parentId, title }) => {
    const parent = parentId as number;
    const name = (title as string).trim();
    const refused = forbidden(name);
    if (refused) return refused;
    if (folderTaken(parent, name)) return refusedName(parent, name, true);
    const node = folder(nextFolderId++, name, 0, 0);
    attach(node, parent);
    return { folderId: node.id, batch: record([{ op: "createFolder", node, parent }]) };
  },
  rename_folder: ({ folderId, title }) => {
    const found = live(folderId as number);
    if (!found) return invalid();
    const { node, parent } = found;
    const name = (title as string).trim();
    const refused = forbidden(name);
    if (refused) return refused;
    if (name === node.title) return null;
    if (folderTaken(parent, name, node)) return refusedName(parent, name, true);
    const from = node.title;
    node.title = name;
    detach(node);
    attach(node, parent);
    return record([{ op: "renameFolder", node, from, to: name }]);
  },
  move_folder: ({ folderId, parentId }) => {
    const found = live(folderId as number);
    const to = parentId as number;
    if (!found) return invalid();
    const { node, parent } = found;
    if (parent === to) return null;
    if (crumbs(to).folders.some((crumb) => crumb.id === node.id)) return invalid();
    if (folderTaken(to, node.title)) return refusedName(to, node.title, true);
    detach(node);
    attach(node, to);
    return record([{ op: "moveFolder", node, from: parent, to }]);
  },
  move_items: ({ itemIds, folderId }): ItemsMoved => {
    const to = folderId as number;
    const going = everyItem().filter((one) => (itemIds as number[]).includes(one.id));
    if (movesAcross()) return startMoveJob(going, to);
    const steps: Step[] = [];
    const refused: Stayed[] = [];
    for (const item of going) moveOne(item, to, steps, refused);
    return { kind: "done", batch: record(steps), report: { moved: steps.length, refused } };
  },
  rename_item: ({ itemId, name }) => {
    const item = everyItem().find((one) => one.id === itemId);
    const wanted = (name as string).trim();
    const refused = forbidden(wanted);
    if (refused) return refused;
    if (!item || wanted === item.diskName) return null;
    if (taken(item.folderId, wanted, item)) return refusedName(item.folderId, wanted, false);
    const from = item.diskName;
    item.diskName = wanted;
    return record([{ op: "rename", item, from, to: wanted }]);
  },
  trash_items: ({ itemIds, asked }): ItemsTrashed => {
    const steps: Step[] = [];
    const refused: Stayed[] = [];
    const going = everyItem().filter((one) => (itemIds as number[]).includes(one.id));
    if (going.length > AT_ONCE) {
      const jobId = startDeleteJob(
        "files",
        "",
        going,
        (item) => trashOne(item, steps, refused),
        (jobId, cancelled): Deleted => ({
          kind: "files",
          jobId,
          batch: record(steps),
          report: { trashed: steps.length, refused },
          whole: going.length,
          asked: asked as number,
          cancelled,
          stopped: null,
        }),
      );
      return { kind: "started", jobId };
    }
    for (const item of going) trashOne(item, steps, refused);
    return { kind: "done", batch: record(steps), report: { trashed: steps.length, refused } };
  },
  binless_items: ({ itemIds }) =>
    binlessAmong((itemIds as number[]).flatMap((id) => everyItem().filter((one) => one.id === id))),
  binless_under: ({ folderId }) => binlessAmong(under(folderId as number)),
  delete_for_good: ({ itemIds, drives }): ItemsGone => {
    const report: GoneReport = { deleted: 0, refused: [] };
    const going = everyItem().filter((one) => (itemIds as number[]).includes(one.id));
    const each = (item: ItemRow) => {
      if (!binless.has(item.id) || undeletable.has(item.id)) {
        report.refused.push(stayedIn(item, { kind: "inUse" }));
        return;
      }
      deleteOutright(item);
      report.deleted += 1;
    };
    if ((itemIds as number[]).length > AT_ONCE) {
      const jobId = startDeleteJob(
        "forGood",
        "",
        going,
        each,
        (jobId, cancelled): Deleted => ({
          kind: "forGood",
          jobId,
          report,
          whole: (itemIds as number[]).length,
          drives: drives as string[],
          cancelled,
          stopped: null,
        }),
      );
      return { kind: "started", jobId };
    }
    for (const item of going) each(item);
    return { kind: "done", report };
  },
  look_in_bin: () => lookInBin(),
  trash_to_empty: () => toEmpty(),
  empty_trash: ({ counted }) => emptyTrash(counted as Counted[]),
  restore_items: ({ itemIds, folderId }) => {
    const steps: Step[] = [];
    const refused: Stayed[] = [];
    const wanted = itemIds as number[];
    for (const item of (ITEMS[TRASH] ?? []).filter((one) => wanted.includes(one.id))) {
      const gone = goneFromBin(item, (folderId as number | null) ?? item.folderId);
      if (gone) {
        refused.push(gone);
        continue;
      }
      const went = trashed.get(item.id);
      const to = (folderId as number | null) ?? item.folderId;
      const at = { kind: "trash" as const };
      const stayed = (reason: Reason) =>
        refused.push({ kind: "file", id: item.id, name: item.diskName, at, reason });
      if (!went || !liveFolder(to)) {
        stayed({ kind: "folderGone", name: went?.folders.at(-1)?.title ?? "" });
      } else if (taken(to, item.diskName, item)) {
        const place = placeName(to);
        stayed({ kind: "nameTaken", place, name: item.diskName, folder: false });
      } else {
        steps.push({ op: "restore", item, left: item.folderId, to, went });
        fromTrash(item, to);
      }
    }
    return { batch: record(steps), report: { restored: steps.length, refused } };
  },
  folder_file_count: ({ folderId }) => under(folderId as number).length,
  // Everything under the folder goes where `contents` says, then the folder, as the Rust side does.
  delete_folder: ({ folderId, contents }) => {
    const found = live(folderId as number);
    if (!found) return invalid();
    const { node, parent } = found;
    const held = under(node.id);
    const how = contents as Contents | null;
    if (held.length > 0 && !how) return invalid();
    const steps: Step[] = [];
    const refused: Stayed[] = [];
    let outright = 0;
    const sendOne = (item: ItemRow) => {
      if (binless.has(item.id) && how?.kind === "permanently") {
        if (undeletable.has(item.id)) refused.push(stayedIn(item, { kind: "inUse" }));
        else {
          deleteOutright(item);
          outright += 1;
        }
        return;
      }
      trashOne(item, steps, refused);
    };
    const takeAway = () => {
      if (refused.length > 0) return;
      detach(node);
      if (outright === 0 || steps.length > 0) steps.push({ op: "deleteFolder", node, parent });
      else foldersGoneForGood.push({ node, parent });
    };
    if (held.length > AT_ONCE && (how?.kind === "trash" || how?.kind === "permanently")) {
      const jobId = startDeleteJob("folder", node.title, held, sendOne, (jobId, cancelled) => {
        if (!cancelled) takeAway();
        return {
          kind: "folder",
          jobId,
          folderId: node.id,
          name: node.title,
          contents: how,
          batch: record(steps),
          report: { deleted: !cancelled && refused.length === 0, refused, outright },
          whole: held.length,
          cancelled,
          stopped: null,
        };
      });
      return { kind: "started", jobId };
    }
    if (held.length > 0 && (how?.kind === "trash" || how?.kind === "permanently")) {
      for (const item of held) sendOne(item);
    }
    if (held.length > 0 && how?.kind === "moveTo") {
      const to = SOURCES.find((one) => one.id === how.sourceId)?.rootFolderId ?? 0;
      for (const child of [...(FOLDERS[node.id] ?? [])]) {
        if (folderTaken(to, child.title)) {
          const reason = { kind: "nameTaken" as const, place: placeName(to), folder: true };
          refused.push(stayedFolder(child, node.id, { ...reason, name: child.title }));
          continue;
        }
        steps.push({ op: "moveFolder", node: child, from: node.id, to });
        detach(child);
        attach(child, to);
      }
      for (const item of [...(ITEMS[node.id] ?? [])]) {
        if (taken(to, item.diskName, item)) {
          const reason = { kind: "nameTaken" as const, place: placeName(to), folder: false };
          refused.push(stayedIn(item, { ...reason, name: item.diskName }));
          continue;
        }
        steps.push({ op: "move", item, from: item.folderId });
        relocate(item, to);
      }
    }
    takeAway();
    return {
      kind: "done",
      batch: record(steps),
      report: { deleted: refused.length === 0, refused, outright },
    };
  },
  undo_last: () => {
    if (journal.length === 0) return null;
    return undoFails() ? diskFull() : undoNow(journal.length - 1);
  },
  undo_batch: ({ batchId }) => {
    const at = journal.findIndex((batch) => batch.batchId === batchId);
    if (at < 0) return invalid();
    return undoFails() ? diskFull() : undoNow(at);
  },
  can_undo: ({ batchId }) => journal.some((batch) => batch.batchId === batchId),
  redo_last: () => {
    if (undone.length === 0) return null;
    return redoFailing ? diskFull() : redoNow(undone.length - 1);
  },
  redo_batch: ({ batchId }) => {
    const at = undone.findIndex((one) => one.batch.batchId === batchId);
    if (at < 0) return invalid();
    return redoFailing ? diskFull() : redoNow(at);
  },
  can_redo: ({ batchId }) => undone.some((one) => one.batch.batchId === batchId),
  act_to_redo: ({ batchId }) => {
    const one = batchId ? undone.find((it) => it.batch.batchId === batchId) : undone.at(-1);
    return one?.batch ?? null;
  },
  act_to_undo: ({ batchId }) => {
    if (lookupFailing) return diskFull();
    const one = batchId ? journal.find((batch) => batch.batchId === batchId) : journal.at(-1);
    return one ? describeBatch(one.batchId, one.steps) : null;
  },
  folder_children: ({ folderId }) => FOLDERS[folderId as number] ?? [],
  // A source's favourite is its own folder's, as the Rust side keeps it.
  set_folder_favorite: ({ folderId, favorite }) => {
    const id = folderId as number;
    const node = live(id)?.node;
    if (node) node.favorite = favorite as boolean;
    for (const one of SOURCES) if (one.rootFolderId === id) one.favorite = favorite as boolean;
    return null;
  },
  folder_detail: ({ folderId }) => folderDetail(folderId as number),
  set_folder_status: ({ folderId, status }) => {
    const own = ownOf(folderId as number);
    own.status = status as FolderStatus | null;
    own.statusSetAt = status ? Math.floor(Date.now() / 1000) : null;
    return null;
  },
  tag_offers: ({ typed }) => {
    const word = fold(String(typed));
    const carried = new Map<string, number>();
    const places = [...SOURCES.map((one) => one.rootFolderId), ...parents().keys()];
    for (const id of places) {
      const name = crumbs(id).folders.at(-1)?.title.toLowerCase() ?? "";
      const own = ownOf(id).tags.filter((tag) => tag.key === null);
      for (const value of [name, ...own.map((tag) => tag.value)]) {
        carried.set(value, (carried.get(value) ?? 0) + under(id).length);
      }
    }
    for (const values of ITEM_TAGS.values()) {
      for (const value of values) carried.set(value, (carried.get(value) ?? 0) + 1);
    }
    return [...carried]
      .filter(([value]) => value !== "" && value.startsWith(word))
      .sort(([a, one], [b, two]) => two - one || a.localeCompare(b))
      .slice(0, 7)
      .map(([value, files]) => ({ value, files }));
  },
  add_folder_tag: ({ folderId, value }) => {
    const own = ownOf(folderId as number);
    const folded = fold(String(value));
    if (!own.tags.some((tag) => tag.key === null && tag.value === folded)) {
      own.tags.push({ key: null, value: folded });
    }
    return null;
  },
  remove_folder_tag: ({ folderId, tagId: id }) => {
    const own = ownOf(folderId as number);
    own.tags = own.tags.filter((tag) => tagId(tag.key, tag.value) !== id);
    return null;
  },
  label_key_offers: ({ typed }) => labelOffers((label) => label.key, String(typed)),
  label_value_offers: ({ key, typed }) =>
    labelOffers((label) => (label.key === fold(String(key)) ? label.value : ""), String(typed)),
  set_folder_label: ({ folderId, key, value }) => {
    const own = ownOf(folderId as number);
    const label = {
      key: fold(String(key)),
      value: fold(String(value)),
    };
    const held = own.tags.findIndex((tag) => tag.key === label.key);
    if (held >= 0) own.tags[held] = label;
    else {
      const refused = keyHeldElsewhere(folderId as number, label.key);
      if (refused) return invalid();
      own.tags.push(label);
    }
    return null;
  },
  folder_cover_choices: ({ folderId }) =>
    coverChoices(folderId as number).map((item) => ({ itemId: item.id, thumb: item.thumb })),
  set_folder_cover: ({ folderId, itemId }) => {
    ownOf(folderId as number).cover = itemId as number | null;
    return null;
  },
  set_folder_note: ({ folderId, note }) => {
    ownOf(folderId as number).note = (note as string | null)?.trim() || null;
    return null;
  },
  favourite_places: (): FavouritePlace[] =>
    [
      ...SOURCES.filter((one) => one.favorite).map((one) => ({
        folderId: one.rootFolderId,
        itemCount: ITEMS[one.rootFolderId]?.length ?? 0,
      })),
      ...[...parents().keys()].flatMap((id) => {
        const node = live(id)?.node;
        return node?.favorite ? [{ folderId: id, itemCount: node.itemCount }] : [];
      }),
    ]
      .map(({ folderId, itemCount }) => {
        const { folders, home } = crumbs(folderId);
        return {
          folderId,
          sourceId: home?.id ?? 0,
          path: folders,
          itemCount,
          allCount: under(folderId).length,
          reachable: home?.reachable ?? false,
        };
      })
      .sort((a, b) =>
        (a.path.at(-1)?.title ?? "").localeCompare(b.path.at(-1)?.title ?? "", undefined, {
          sensitivity: "base",
        }),
      ),
  destination_keys: (): DestinationKey[] =>
    [...KEYS.entries()]
      .sort(([a], [b]) => keyOrder(a) - keyOrder(b))
      .map(([key, held]) => {
        const node = live(held.folderId)?.node;
        const root = SOURCES.find((one) => one.rootFolderId === held.folderId);
        const gone = !node && !root;
        // A folder that went keeps the path it last had, as the retired row keeps its ancestry.
        if (!gone) {
          const { folders, home } = crumbs(held.folderId);
          Object.assign(held, {
            path: folders,
            sourceId: home?.id ?? 0,
            reachable: !!home?.reachable,
          });
        }
        const itemCount = node ? node.itemCount : (ITEMS[held.folderId]?.length ?? 0);
        const allCount = gone ? 0 : under(held.folderId).length;
        return { key, ...held, itemCount: gone ? 0 : itemCount, allCount, gone };
      }),
  set_destination_key: ({ key, folderId }) => {
    const [digit, id] = [key as string, folderId as number];
    for (const [other, held] of KEYS)
      if (other === digit || held.folderId === id) KEYS.delete(other);
    const { folders, home } = crumbs(id);
    KEYS.set(digit, {
      folderId: id,
      path: folders,
      sourceId: home?.id ?? 0,
      reachable: !!home?.reachable,
    });
    return null;
  },
  remove_destination_key: ({ key }) => {
    KEYS.delete(key as string);
    return null;
  },
  list_folders: (): FolderEntry[] => [
    ...SOURCES.map((one) => ({
      id: one.rootFolderId,
      parentId: null,
      sourceId: one.id,
      title: one.title,
      itemCount: ITEMS[one.rootFolderId]?.length ?? 0,
      allCount: under(one.rootFolderId).length,
    })),
    ...[...parents()].map(([id, { parent, title }]) => ({
      id,
      parentId: parent,
      sourceId: crumbs(id).home?.id ?? 0,
      title,
      itemCount: ITEMS[id]?.length ?? 0,
      allCount: under(id).length,
    })),
  ],
  folder_items: ({ folderId, sort }) => sorted(ITEMS[folderId as number] ?? [], sort),
  folder_branch_files: ({ folderId }): BranchFile[] =>
    branch(folderId as number).map(({ id, folderId, sizeBytes, favorite }) => ({
      id,
      folderId,
      sizeBytes,
      favorite,
    })),
  trash_listing: (): Trashed[] =>
    (ITEMS[TRASH] ?? [])
      .map((item) => {
        const gone = trashed.get(item.id);
        const from = {
          folderId: item.folderId,
          path: (gone?.folders ?? []).map((crumb, at) =>
            at === 0 ? placeName(crumb.id) : crumb.title,
          ),
          gone: !liveFolder(item.folderId),
        };
        return { ...item, trashedAt: gone?.at ?? 0, from };
      })
      .sort((a, b) => b.trashedAt - a.trashedAt || b.id - a.id),
  library_totals: (): LibraryTotals => {
    const tally = (rows: readonly ItemRow[]): Tally => ({
      count: rows.length,
      bytes: rows.reduce((sum, item) => sum + item.sizeBytes, 0),
    });
    const held = (kind: SourceKind) =>
      SOURCES.filter((one) => one.kind === kind).flatMap((one) => under(one.rootFolderId));
    const library = held("library");
    const of = (kind: string) => library.filter((item) => item.kind === kind);
    return {
      pictures: tally(of("image")),
      videos: tally(of("video")),
      other: tally(library.filter((item) => item.kind !== "image" && item.kind !== "video")),
      all: tally(library),
      sorting: tally(held("sorting")),
      trash: tally(ITEMS[TRASH] ?? []),
    };
  },
  read_query: ({ text }) => readQuery(text as string),
  search: ({ query, sort }) => searchFor(query as string, sort),
  search_suggestions: ({ scope, text }) => suggestionsFor(scope as string | null, text as string),
  item_tags: ({ itemId }) => itemTags(itemId as number),
  add_item_tag: ({ itemId, value }) => {
    const own = ITEM_TAGS.get(itemId as number) ?? [];
    const folded = fold(String(value));
    if (!own.includes(folded)) ITEM_TAGS.set(itemId as number, [...own, folded]);
    return null;
  },
  remove_item_tag: ({ itemId, tagId: id }) => {
    const own = ITEM_TAGS.get(itemId as number) ?? [];
    ITEM_TAGS.set(
      itemId as number,
      own.filter((value) => tagId(null, value) !== id),
    );
    return null;
  },
  selection_tag_coverage: ({ itemIds }) => coverage(itemIds as number[]),
  add_items_tag: ({ itemIds, value }) => {
    const folded = fold(String(value));
    const lacking = everyItem().filter(
      (item) =>
        (itemIds as number[]).includes(item.id) &&
        !itemTags(item.id).some((tag) => tag.key === null && tag.value === folded),
    );
    for (const item of lacking) {
      ITEM_TAGS.set(item.id, [...(ITEM_TAGS.get(item.id) ?? []), folded]);
    }
    return record(lacking.length > 0 ? [{ op: "tag", value: folded, items: lacking }] : []);
  },
  remove_items_tag: ({ itemIds, tagId: id }) => {
    const holding = everyItem().filter(
      (item) =>
        (itemIds as number[]).includes(item.id) &&
        itemTags(item.id).some((tag) => tag.tagId === id && tag.from === null),
    );
    const value =
      holding.length > 0
        ? itemTags(holding[0]?.id ?? 0).find((tag) => tag.tagId === id)?.value
        : undefined;
    if (value === undefined) return null;
    const items = holding.map((item) => {
      const own = ITEM_TAGS.get(item.id) ?? [];
      ITEM_TAGS.set(
        item.id,
        own.filter((one) => one !== value),
      );
      return { item, at: own.indexOf(value) };
    });
    return record([{ op: "untag", value, items }]);
  },
  list_tags: () => vocabulary(),
  rename_tag: ({ tagId: id, value }) => {
    const term = termOf(id);
    const to = fold(String(value));
    if (!term || term.key !== null) return invalid();
    if (!to) return invalid();
    if (to === term.value) return null;
    if (vocabulary().tags.some((row) => row.value === to)) return invalid();
    if (UNUSED.delete(term.value)) UNUSED.add(to);
    const was = same(null, term.value);
    return retag(
      { kind: "renameTag", from: term.value, to },
      (tag) => (was(tag) ? { key: null, value: to } : tag),
      (value) => (value === term.value ? to : value),
    );
  },
  merge_tags: ({ fromId, intoId }) => {
    const [from, into] = [termOf(fromId), termOf(intoId)];
    if (!from || !into) return invalid();
    UNUSED.delete(from.value);
    const was = same(null, from.value);
    return retag(
      { kind: "mergeTags", from: from.value, into: into.value },
      (tag) => (was(tag) ? { key: null, value: into.value } : tag),
      (value) => (value === from.value ? into.value : value),
    );
  },
  delete_tag: ({ tagId: id }) => {
    const term = termOf(id);
    if (!term) return invalid();
    UNUSED.delete(term.value);
    const was = same(null, term.value);
    return retag(
      { kind: "deleteTag", tag: term.value },
      (tag) => (was(tag) ? null : tag),
      (value) => (value === term.value ? null : value),
    );
  },
  label_key_clashes: ({ key }): KeyClashFor[] => {
    const from = fold(String(key));
    return vocabulary().keys.flatMap(({ key: into }) => {
      const clash = into === from ? null : keyClash(from, into);
      return clash ? [{ into, clash }] : [];
    });
  },
  rename_label_key: ({ key, to }) => {
    const [from, next] = [fold(String(key)), fold(String(to))];
    if (!next) return invalid();
    if (vocabulary().keys.some((row) => row.key === next)) {
      return invalid();
    }
    return retag(
      { kind: "renameKey", from, to: next },
      (tag) => (tag.key === from ? { key: next, value: tag.value } : tag),
      (value) => value,
    );
  },
  merge_label_keys: ({ key, into }) => {
    const [from, kept] = [fold(String(key)), fold(String(into))];
    if (keyClash(from, kept)) return invalid();
    return retag(
      { kind: "mergeKeys", from, into: kept },
      (tag) => (tag.key === from ? { key: kept, value: tag.value } : tag),
      (value) => value,
    );
  },
  delete_label_key: ({ key }) => {
    const gone = fold(String(key));
    return retag(
      { kind: "deleteKey", key: gone },
      (tag) => (tag.key === gone ? null : tag),
      (value) => value,
    );
  },
  rename_label_value: ({ tagId: id, value }) => {
    const term = termOf(id);
    const to = fold(String(value));
    if (!term?.key) return invalid();
    const key = term.key;
    if (!to) return invalid();
    if (to === term.value) return null;
    const was = same(key, term.value);
    return retag(
      { kind: "renameValue", key, from: term.value, to },
      (tag) => (was(tag) ? { key, value: to } : tag),
      (one) => one,
    );
  },
  merge_label_values: ({ fromId, intoId }) => {
    const [from, into] = [termOf(fromId), termOf(intoId)];
    if (!from?.key || from.key !== into?.key) return invalid();
    const key = from.key;
    const was = same(key, from.value);
    return retag(
      { kind: "mergeValues", key, from: from.value, into: into.value },
      (tag) => (was(tag) ? { key, value: into.value } : tag),
      (one) => one,
    );
  },
  delete_label_value: ({ tagId: id }) => {
    const term = termOf(id);
    if (!term?.key) return invalid();
    const was = same(term.key, term.value);
    return retag(
      { kind: "deleteValue", key: term.key, value: term.value },
      (tag) => (was(tag) ? null : tag),
      (one) => one,
    );
  },
  item_detail: ({ itemId }) => detail(itemId as number),
  items_detail: ({ itemIds }) => (itemIds as number[]).map((id) => detail(id)),
  item_path: ({ itemId }) => detail(itemId as number)?.path ?? null,
  sorting_items: ({ sort }) =>
    sorted(
      SOURCES.filter((one) => one.kind === "sorting").flatMap((one) => under(one.rootFolderId)),
      sort,
    ),
  // The bar acts on the mock library as it would on a real one, so the dev window shows the state.
  set_item_favorite: ({ itemIds, favorite }) => {
    const wanted = new Set(itemIds as number[]);
    for (const item of everyItem()) {
      if (wanted.has(item.id)) item.favorite = favorite as boolean;
    }
    return null;
  },
  reveal_item: () => null,
  open_item: () => null,
  copy_items: ({ itemIds }) => {
    clipboard = (itemIds as number[]).flatMap((id) => detail(id)?.path ?? []);
    return null;
  },
  clipboard_files: () => (clipboard.length > 0 ? carriedBy(clipboard) : null),
  count_carried: ({ paths }) => carriedBy(paths as string[]),
  paste_files: ({ folderId }) => copyIn(folderId as number, clipboard),
  drop_files: ({ folderId, paths }) => copyIn(folderId as number, paths as string[]),
  cancel_copy: () => false,
  cancel_delete: ({ jobId }) => {
    const cancel = cancelDeletes.get(jobId as number);
    if (!cancel) return false;
    cancel();
    return true;
  },
  cancel_move: ({ jobId }) => {
    const cancel = cancelMoves.get(jobId as number);
    if (!cancel) return false;
    cancel();
    return true;
  },
  export_plan: ({ scope }) => exportPlanOf(scope as Scope),
  pick_export_zip: ({ name, dir }): ZipPick => {
    const path = `${(dir as string | null) ?? "D:\\Exports"}\\${name as string}.zip`;
    const named = zipNamed(path);
    return ZIPS.has(path)
      ? { kind: "taken", zip: named.zip, place: named.place }
      : { kind: "picked", path, ...named };
  },
  start_export: ({ scope, path }) => startExportJob(scope as Scope, path as string),
  cancel_export: ({ jobId }) => {
    const cancel = cancelExports.get(jobId as number);
    if (!cancel || !exporting.has(jobId as number)) return false;
    cancel();
    return true;
  },
  reveal_path: () => null,
  copy_item_paths: () => null,
  start_index: () => null,
  index_progress: (): Progress => {
    const walkedSource = walkingSource();
    const walking = walkedSource !== null;
    return {
      phase: walking ? "walking" : "idle",
      pending: walking ? 4119 : 0,
      running: walking ? 1 : 0,
      failed: failures().length,
      completed: walking ? 2526 : 0,
      copies: [],
      exports: [...exporting.values()],
      moves: [...moving.values()],
      deletes: [...deleting.values()],
      walks: 0,
      walkedSource,
      thumbed: [],
    };
  },
  index_failures: () => failures(),
  retry_failed_jobs: () => 0,
  list_backups: () => shelved(),
  back_up_now: () => backUpNow(),
  restore_backup: ({ name }) => restoreBackup(name as string),
  restore_forgets: (): Promise<Forgets> | Forgets =>
    forgetting?.unknown ? (invalid() as never) : (forgetting?.forgets ?? { sources: [], files: 0 }),
  set_backups_kept: ({ kept }) => {
    backupsKept = kept as number;
    return null;
  },
  launch_backup_refusal: (): Reason | null => launchRefusal,
};

mockWindows("main");
// Events are the mock's own, so the copies it makes can say how they ended.
mockIPC(
  (cmd, payload) => {
    if (cmd.startsWith("plugin:")) return undefined;
    const command = COMMANDS[cmd];
    if (!command) throw new Error(`the dev mock does not know the command "${cmd}"`);
    const reason = failureOf(cmd);
    if (reason) return Promise.reject<AppError>({ kind: "io", reason });
    return command((payload ?? {}) as Args);
  },
  { shouldMockEvents: true },
);
// Tauri's own mock would turn each path into an asset URL that nothing here answers.
(
  window as unknown as { __TAURI_INTERNALS__: { convertFileSrc: (path: string) => string } }
).__TAURI_INTERNALS__.convertFileSrc = drawn;
