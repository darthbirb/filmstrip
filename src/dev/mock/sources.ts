import { emit } from "@tauri-apps/api/event";
import type { AddOutcome } from "../../ipc/bindings/AddOutcome";
import type { BranchFile } from "../../ipc/bindings/BranchFile";
import type { Crumb } from "../../ipc/bindings/Crumb";
import type { DestinationKey } from "../../ipc/bindings/DestinationKey";
import type { FavouritePlace } from "../../ipc/bindings/FavouritePlace";
import type { FolderEntry } from "../../ipc/bindings/FolderEntry";
import type { ItemRow } from "../../ipc/bindings/ItemRow";
import type { ItemsMoved } from "../../ipc/bindings/ItemsMoved";
import type { LibraryTotals } from "../../ipc/bindings/LibraryTotals";
import type { Moved } from "../../ipc/bindings/Moved";
import type { SourceKind } from "../../ipc/bindings/SourceKind";
import type { SourceSummary } from "../../ipc/bindings/SourceSummary";
import type { Stayed } from "../../ipc/bindings/Stayed";
import type { Tally } from "../../ipc/bindings/Tally";
import type { AppError } from "../../ipc/commands";
import { movesAcross, nextPick, PICKING_MS } from "./controls";
import { MOVE_STEP_MS, sendProgress } from "./jobs";
import { record, type Step } from "./journal";
import {
  attach,
  branch,
  crumbs,
  detach,
  detail,
  everyItem,
  FOLDERS,
  folder,
  folderTaken,
  type Handlers,
  ITEMS,
  invalid,
  items,
  lastName,
  live,
  parents,
  placeName,
  recount,
  relocate,
  retireGone,
  SOURCES,
  sorted,
  source,
  stayedIn,
  TRASH,
  taken,
  under,
} from "./library";
import { cancelMoves, moving, state, trashed } from "./state";

let storedPreferences: unknown = null;

/** Destination keys: the digit, and the folder it names with the path it last had. */
const KEYS = new Map<
  string,
  { folderId: number; path: Crumb[]; sourceId: number; reachable: boolean }
>();
/** 1 to 9, then 0, as the keys sit on the keyboard. */
const keyOrder = (key: string) => (key === "0" ? 10 : Number(key));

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

const APP_DIR = "D:\\Filmstrip";

/** Why a folder is not taken as a source, as `sources::checked_root` answers. */
function refusalOf(root: string): AddOutcome | null {
  const at = (path: string) => `${path.toLowerCase().replace(/\\+$/, "")}\\`;
  const holds = (outer: string, inner: string) => at(inner).startsWith(at(outer));
  if (holds(APP_DIR, root)) return { kind: "refused", why: "appFolder", clash: null };
  for (const one of SOURCES) {
    const [inside, contains] = [holds(one.root, root), holds(root, one.root)];
    if (!inside && !contains) continue;
    const why = inside && contains ? "same" : inside ? "inside" : "contains";
    return { kind: "refused", why, clash: one.title };
  }
  return null;
}

/** Files a new source's walk finds at a step, some in the source's own folder and some in one below. */
const WALK_STEP_MS = 700;
const FOUND = [
  ["harbour.jpg", "lighthouse.jpg", "tide.mp4"],
  ["ferry.jpg", "market.jpg"],
  ["rooftops.jpg", "sunset.jpg", "tram.jpg"],
];

/** Takes a folder as a source and walks it a step at a time, as the Rust side's queue would. */
function addSource(root: string, kind: SourceKind): AddOutcome {
  const refused = refusalOf(root);
  if (refused) return refused;
  const id = state.nextFolderId++;
  const added: SourceSummary = { ...source(id, root, lastName(root), kind, 0), indexedAt: null };
  SOURCES.push(added);
  const below = folder(state.nextFolderId++, "2025", 0, 0);
  const whole = FOUND.flat().length;
  let read = 0;
  const step = (at: number) => {
    const names = FOUND[at];
    if (!names || !SOURCES.includes(added)) {
      added.indexedAt = Math.floor(Date.now() / 1000);
      state.walk = null;
      state.walks += 1;
      sendProgress();
      return;
    }
    if (at === 1) attach(below, id);
    const into = at === 1 ? below.id : id;
    ITEMS[into] = [...(ITEMS[into] ?? []), ...items(into, names)];
    recount();
    read += names.length;
    state.walk = { sourceId: id, read, left: whole - read };
    sendProgress();
    setTimeout(step, WALK_STEP_MS, at + 1);
  };
  setTimeout(() => {
    state.walk = { sourceId: id, read, left: whole };
    sendProgress();
    setTimeout(step, WALK_STEP_MS, 0);
  }, WALK_STEP_MS);
  const { title, addedAt, indexedAt } = added;
  return { kind: "added", source: { id, root, title, kind, addedAt, indexedAt } };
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

/** A move between drives, a file a step, ending as the Rust job ends: what went, as one batch. */
function startMoveJob(going: ItemRow[], to: number): ItemsMoved {
  const jobId = state.nextMoveJob++;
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
    sendProgress();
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
    sendProgress();
    setTimeout(step, MOVE_STEP_MS);
  };
  setTimeout(() => {
    sendProgress();
    setTimeout(step, MOVE_STEP_MS);
  });
  cancelMoves.set(jobId, () => ended(true));
  return { kind: "started", jobId };
}

export const commands: Handlers = {
  ui_preferences: () => storedPreferences,
  set_ui_preferences: ({ preferences }) => {
    storedPreferences = preferences;
    return null;
  },
  list_sources: () => SOURCES.map(withTrashCount),
  add_source: ({ root, kind }) => addSource(root as string, kind as SourceKind),
  // The picker is the system's, so outside Tauri nothing opens; what it chose is in the address.
  pick_folder: () => {
    const picked = nextPick();
    if (picked === null) return null;
    return new Promise((resolve) => setTimeout(() => resolve(picked), PICKING_MS));
  },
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
    const node = folder(state.nextFolderId++, name, 0, 0);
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
  folder_children: ({ folderId }) => FOLDERS[folderId as number] ?? [],
  // A source's favourite is its own folder's, as the Rust side keeps it.
  set_folder_favorite: ({ folderId, favorite }) => {
    const id = folderId as number;
    const node = live(id)?.node;
    if (node) node.favorite = favorite as boolean;
    for (const one of SOURCES) if (one.rootFolderId === id) one.favorite = favorite as boolean;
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
  reveal_path: () => null,
};
