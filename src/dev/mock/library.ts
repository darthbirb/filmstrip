import type { Backup } from "../../ipc/bindings/Backup";
import type { Crumb } from "../../ipc/bindings/Crumb";
import type { FolderNode } from "../../ipc/bindings/FolderNode";
import type { FolderStatus } from "../../ipc/bindings/FolderStatus";
import type { ItemDetail } from "../../ipc/bindings/ItemDetail";
import type { ItemRow } from "../../ipc/bindings/ItemRow";
import type { Reason } from "../../ipc/bindings/Reason";
import type { Sort } from "../../ipc/bindings/Sort";
import type { SourceKind } from "../../ipc/bindings/SourceKind";
import type { SourceSummary } from "../../ipc/bindings/SourceSummary";
import type { Stayed } from "../../ipc/bindings/Stayed";
import type { Taken } from "../../ipc/bindings/Taken";
import type { AppError } from "../../ipc/commands";
import { FIRST_SORT, isSortKey } from "../../ipc/sort";
import { emptiedOutside, trashed } from "./state";

// A small library for the dev server and component tests, typed by the Rust bindings so it
// cannot drift from them. DEVELOPMENT.md "Seeing the app".

export type Args = Record<string, unknown>;
export type Handlers = Record<string, (args: Args) => unknown>;

/** Invalid, as the Rust side answers a command it will not carry out: its words go to the log. */
export const invalid = () =>
  Promise.reject<AppError>({ kind: "invalid", reason: { kind: "other" } });

/** What a folder gone from the index is refused with. */
export const notIndexed = () =>
  Promise.reject<AppError>({ kind: "refused", reason: { kind: "notIndexed" } });

let nextItemId = 1;

/** Landscape, portrait, square and panorama, so layouts and the pane have real shapes to fit. */
const SHAPES = [
  [4000, 3000],
  [3000, 4000],
  [4000, 4000],
  [6000, 2000],
];

export function source(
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
    childCount: 0,
    totalBytes,
    trashCount: 0,
    favorite: false,
  };
}

export function folder(
  id: number,
  title: string,
  childCount: number,
  itemCount: number,
): FolderNode {
  return { id, title, childCount, itemCount, allCount: itemCount, favorite: false };
}

const SCRUB_FRAMES = 10;

export function items(folderId: number, names: string[]): ItemRow[] {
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

export const SOURCES: SourceSummary[] = [
  source(1, "D:\\Pictures", "Pictures", "library", 6),
  source(2, "D:\\Incoming", "Incoming", "sorting", 3),
  { ...source(3, "E:\\Archive", "Archive", "library", 0), reachable: false, childCount: 1 },
];

export const FOLDERS: Record<number, FolderNode[]> = {
  1: [folder(5, "People", 0, 0), folder(4, "Trips", 1, 2)],
  4: [folder(6, "Cairo", 0, 3)],
  // A folder an offline source still knows, from when it was last indexed.
  3: [folder(7, "Scans", 0, 0)],
};

export const ITEMS: Record<number, ItemRow[]> = {
  1: items(1, ["cover.jpg"]),
  2: items(2, ["DSC_0001.jpg", "DSC_0002.jpg", "clip.mp4"]),
  4: items(4, ["boarding-pass.png", "hotel.jpg"]),
  6: items(6, ["felucca.mp4", "pyramid.jpg", "sphinx.jpg"]),
};
recount();

/** Each live folder's parent and title, read off the tree from each source's own folder down. */
export function parents() {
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
export const TRASH = -1;

export const everyItem = () =>
  Object.entries(ITEMS).flatMap(([folder, rows]) => (Number(folder) === TRASH ? [] : rows));

/** Everything, the trash's too. */
export const allItems = () => Object.values(ITEMS).flat();

/** Now, in seconds, and one later than the last file sent, so the newest is always first. */
let lastTrashed = 0;

/** Every file in a folder and the folders under it. */
export function under(folderId: number): ItemRow[] {
  return [
    ...(ITEMS[folderId] ?? []),
    ...(FOLDERS[folderId] ?? []).flatMap((child) => under(child.id)),
  ];
}

/** Every file in a folder's branch, by name whatever the case and then by id, as SQLite orders them. */
export function branch(folderId: number): ItemRow[] {
  const name = (row: ItemRow) => row.diskName.toLowerCase();
  return under(folderId).sort((a, b) =>
    name(a) === name(b) ? a.id - b.id : name(a) < name(b) ? -1 : 1,
  );
}

/** When a file was taken: a minute apart, the first to arrive the newest. PNGs, as screenshots, carry none. */
export const takenAt = (row: ItemRow) => (row.ext === "png" ? null : 1_718_188_401 - row.id * 60);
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
export function sorted<T extends ItemRow>(rows: readonly T[], value: unknown): T[] {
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
export function crumbs(folderId: number) {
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
export function detail(itemId: number): ItemDetail | null {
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
export function drawn(path: string) {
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

export const folderName = (id: number) => crumbs(id).folders.at(-1)?.title ?? "";

/** A folder as an act names it, as the Rust side does: a sorting source's own is the Sorting Box. */
export const placeName = (id: number) =>
  SOURCES.some((one) => one.rootFolderId === id && one.kind === "sorting")
    ? "Sorting Box"
    : folderName(id);

/** Every count in the tree, made true again after a change. */
export function recount() {
  for (const node of Object.values(FOLDERS).flat()) {
    node.childCount = FOLDERS[node.id]?.length ?? 0;
    node.itemCount = ITEMS[node.id]?.length ?? 0;
    node.allCount = under(node.id).length;
  }
  // An offline source keeps the count it was last indexed with.
  for (const one of SOURCES.filter((source) => source.reachable)) {
    one.rootCount = ITEMS[one.rootFolderId]?.length ?? 0;
    one.childCount = FOLDERS[one.rootFolderId]?.length ?? 0;
    const held = under(one.rootFolderId);
    one.itemCount = held.length;
    one.totalBytes = held.reduce((sum, item) => sum + item.sizeBytes, 0);
  }
}

/** Puts an item in another folder. */
export function relocate(item: ItemRow, to: number) {
  const from = item.folderId;
  ITEMS[from] = (ITEMS[from] ?? []).filter((other) => other !== item);
  item.folderId = to;
  ITEMS[to] = [...(ITEMS[to] ?? []), item];
  recount();
}

/** Sends an item to the trash. It keeps its folder, as the Rust side's row does. */
export function toTrash(item: ItemRow) {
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
export const liveFolder = (id: number) =>
  SOURCES.some((one) => one.rootFolderId === id) || parents().has(id);

/** Takes an item out of the trash into a folder. */
export function fromTrash(item: ItemRow, to: number) {
  ITEMS[TRASH] = (ITEMS[TRASH] ?? []).filter((other) => other !== item);
  trashed.delete(item.id);
  item.folderId = to;
  ITEMS[to] = [...(ITEMS[to] ?? []), item];
  recount();
}

/** A trashed row whose file is gone from the bin leaves the Trash, its tags with it. */
export function retireGone(item: ItemRow) {
  ITEMS[TRASH] = (ITEMS[TRASH] ?? []).filter((other) => other !== item);
  trashed.delete(item.id);
  recount();
}

/** What Restore or Undo says of a file emptied from the bin outside the app, its row retired. */
export function goneFromBin(item: ItemRow, to = item.folderId): Stayed | null {
  if (!emptiedOutside.has(item.id)) return null;
  retireGone(item);
  const reason = { kind: "goneFromBin" as const, name: item.diskName, place: placeName(to) };
  return { kind: "file", id: item.id, name: item.diskName, at: { kind: "recycleBin" }, reason };
}

/** Names as SQLite's `NOCASE` orders them: A to Z as a to z, and every other letter after those. */
export function byNoCase(a: string, b: string) {
  const [one, two] = [a, b].map((name) => name.replace(/[A-Z]/g, (letter) => letter.toLowerCase()));
  return one === two ? 0 : (one ?? "") < (two ?? "") ? -1 : 1;
}

/** Puts a folder, with everything under it, inside another, in the order the Rust side lists them. */
export function attach(node: FolderNode, parent: number) {
  FOLDERS[parent] = [...(FOLDERS[parent] ?? []), node].sort((a, b) => byNoCase(a.title, b.title));
  recount();
}

export function detach(node: FolderNode) {
  for (const [parent, children] of Object.entries(FOLDERS)) {
    FOLDERS[Number(parent)] = children.filter((child) => child !== node);
  }
  recount();
}

/** Renames a folder, which takes its new name's place among its siblings. */
export function retitle(node: FolderNode, title: string) {
  const parent = live(node.id)?.parent;
  node.title = title;
  if (parent === undefined) return;
  detach(node);
  attach(node, parent);
}

export function taken(folderId: number, name: string, item: ItemRow) {
  const lower = name.toLowerCase();
  return (ITEMS[folderId] ?? []).some((o) => o !== item && o.diskName.toLowerCase() === lower);
}

export function folderTaken(parent: number, title: string, node?: FolderNode) {
  const lower = title.toLowerCase();
  return (FOLDERS[parent] ?? []).some((o) => o !== node && o.title.toLowerCase() === lower);
}

const pathOf = (folderId: number) =>
  crumbs(folderId).folders.map((crumb, at) => (at === 0 ? placeName(crumb.id) : crumb.title));

export function stayedIn(item: ItemRow, reason: Reason): Stayed {
  const at = { kind: "folder" as const, folderId: item.folderId, path: pathOf(item.folderId) };
  return { kind: "file", id: item.id, name: item.diskName, at, reason };
}

export function stayedFolder(node: FolderNode, parent: number, reason: Reason): Stayed {
  const at = { kind: "folder" as const, folderId: parent, path: pathOf(parent) };
  return { kind: "folder", id: node.id, name: node.title, at, reason };
}

/** The live folder with this id, and the folder it is in. */
export function live(folderId: number) {
  const at = parents().get(folderId);
  const node = at && FOLDERS[at.parent]?.find((child) => child.id === folderId);
  return at && node ? { node, parent: at.parent } : null;
}

/** Every live folder: each source's own, and every one under it. */
export const everyFolder = () => [...SOURCES.map((one) => one.rootFolderId), ...parents().keys()];

export const lastName = (path: string) =>
  path
    .split(/[\\/]+/)
    .filter(Boolean)
    .at(-1) ?? path;

/** What a folder knows about itself beyond its place, as the band reads it. */
type Own = {
  status: FolderStatus | null;
  statusSetAt: number | null;
  note: string | null;
  cover: number | null;
  /** Its hand-made tags and labels, in the order they were added; its name is not among them. */
  tags: { key: string | null; value: string }[];
};

export const OWN = new Map<number, Own>([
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

export function ownOf(folderId: number): Own {
  const found = OWN.get(folderId) ?? blank();
  OWN.set(folderId, found);
  return found;
}

/** Each file's own tags, in the order they were added. */
export const ITEM_TAGS = new Map<number, string[]>();

/** A tag nothing carries any more, as a folder renamed leaves its old name behind. */
export const UNUSED = new Set(["winter"]);

/** The vocabulary's own state: what the tags screen changes, and what its undo puts back. */
export type Words = {
  folders: [number, { key: string | null; value: string }[]][];
  items: [number, string[]][];
  unused: string[];
};

export function words(): Words {
  return {
    folders: [...OWN].map(([id, own]) => [id, own.tags.map((tag) => ({ ...tag }))]),
    items: [...ITEM_TAGS].map(([id, values]) => [id, [...values]]),
    unused: [...UNUSED],
  };
}

export function putWords(before: Words) {
  for (const own of OWN.values()) own.tags = [];
  for (const [id, held] of before.folders) ownOf(id).tags = held;
  ITEM_TAGS.clear();
  for (const [id, values] of before.items) ITEM_TAGS.set(id, values);
  UNUSED.clear();
  for (const value of before.unused) UNUSED.add(value);
}

export const MB = 1024 * 1024;

/** A week of backups, newest first, the 9 October one unreadable. */
export function backupsDrawn(): Backup[] {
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
