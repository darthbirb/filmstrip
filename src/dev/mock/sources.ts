import { emit } from "@tauri-apps/api/event";
import type { AddOutcome } from "../../ipc/bindings/AddOutcome";
import type { Crumb } from "../../ipc/bindings/Crumb";
import type { DestinationKey } from "../../ipc/bindings/DestinationKey";
import type { FavouritePlace } from "../../ipc/bindings/FavouritePlace";
import type { Filled } from "../../ipc/bindings/Filled";
import type { Filling } from "../../ipc/bindings/Filling";
import type { FolderEntry } from "../../ipc/bindings/FolderEntry";
import type { FolderHolds } from "../../ipc/bindings/FolderHolds";
import type { ItemRow } from "../../ipc/bindings/ItemRow";
import type { ItemsMoved } from "../../ipc/bindings/ItemsMoved";
import type { LibraryTotals } from "../../ipc/bindings/LibraryTotals";
import type { Moved } from "../../ipc/bindings/Moved";
import type { Reason } from "../../ipc/bindings/Reason";
import type { SourceKind } from "../../ipc/bindings/SourceKind";
import type { SourceSummary } from "../../ipc/bindings/SourceSummary";
import type { Stayed } from "../../ipc/bindings/Stayed";
import type { Tally } from "../../ipc/bindings/Tally";
import type { AppError } from "../../ipc/commands";
import { refusedTitle, tidied } from "../../lib/folder-name";
import { restoreInto } from "./bin";
import { movesAcross, nextPick, PICKING_MS } from "./controls";
import { MOVE_STEP_MS, sendProgress } from "./jobs";
import { record, type Step } from "./journal";
import {
  attach,
  byNoCase,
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
  lastName,
  live,
  parents,
  placeName,
  relocate,
  retireGone,
  retitle,
  SOURCES,
  sorted,
  source,
  stayedFolder,
  stayedIn,
  TRASH,
  taken,
  under,
} from "./library";
import { cancelMoves, moving, state, trashed } from "./state";
import { startWalk } from "./walk";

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

const refuse = (reason: Reason) => Promise.reject<AppError>({ kind: "refused", reason });

/** A name holding a character Windows refuses, refused with it named as the Rust side does. */
function forbidden(name: string) {
  const reason = refusedTitle(name);
  return reason?.kind === "forbiddenCharacter" ? refuse(reason) : null;
}

/** Why no folder of this name can be made there, refused as `folders::make` refuses it. */
function unmakeable(parent: number, name: string) {
  const reason = refusedTitle(name);
  if (reason) return refuse(reason);
  const { home } = crumbs(parent);
  if (!home) return refuse({ kind: "notIndexed" });
  if (!home.reachable) return refuse({ kind: "offline", source: home.title });
  return folderTaken(parent, name) ? refusedName(parent, name, true) : null;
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

/** Takes a folder as a source and queues its walk, as `register_source` does. */
function addSource(root: string, kind: SourceKind): AddOutcome {
  const refused = refusalOf(root);
  if (refused) return refused;
  const id = state.nextFolderId++;
  const added: SourceSummary = { ...source(id, root, lastName(root), kind, 0), indexedAt: null };
  SOURCES.push(added);
  startWalk();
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

/** One file moved into a folder, or refused there as a name taken or for what holds it. */
function moveOne(item: ItemRow, to: number, steps: Step[], refused: Stayed[]) {
  if (item.folderId === to) return;
  if (state.staysPut.has(item.diskName)) {
    refused.push(stayedIn(item, { kind: "inUse" }));
    return;
  }
  if (taken(to, item.diskName, item)) {
    const reason = { kind: "nameTaken" as const, place: placeName(to), folder: false };
    refused.push(stayedIn(item, { ...reason, name: item.diskName }));
    return;
  }
  steps.push({ op: "move", item, from: item.folderId });
  relocate(item, to);
}

type Making = Extract<Step, { op: "createFolder" }>;

/** An act's steps after the folder made for them, or nothing with the folder taken away again. */
function filledWith(made: Making, steps: Step[]) {
  if (steps.length > 0) return record([made, ...steps]);
  detach(made.node);
  return null;
}

/**
 * A move between drives, a file a step, ending as the Rust job ends: what went, as one batch, with
 * the folder `made` for them.
 */
function startMoveJob(going: ItemRow[], to: number, made?: Making) {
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
    const name = placeName(to);
    const batch = made ? filledWith(made, steps) : record(steps);
    const at = made && !batch ? made.parent : null;
    const moved: Moved = {
      jobId,
      folderId: to,
      to: name,
      batch,
      whole,
      refused,
      cancelled,
      stopped: null,
      unmade: at === null ? null : { parentId: at, parent: placeName(at), title: name },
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
  return jobId;
}

/** Makes a folder and puts what is sent in it, as `fill::fill` does. */
function fillNewFolder(parent: number, name: string, filling: Filling): Filled {
  const node = folder(state.nextFolderId++, name, 0, 0);
  const made: Making = { op: "createFolder", node, parent };
  attach(node, parent);
  let steps: Step[] = [];
  let refused: Stayed[] = [];
  if (filling.kind === "files") {
    const going = everyItem().filter((one) => filling.itemIds.includes(one.id));
    if (movesAcross())
      return { kind: "started", folderId: node.id, jobId: startMoveJob(going, node.id, made) };
    for (const item of going) moveOne(item, node.id, steps, refused);
  } else if (filling.kind === "trashed") {
    ({ steps, refused } = restoreInto(filling.itemIds, node.id));
  } else {
    const sent = live(filling.folderId);
    if (sent && state.staysPut.has(sent.node.title)) {
      refused.push(stayedFolder(sent.node, sent.parent, { kind: "inUse" }));
    } else if (sent) {
      detach(sent.node);
      attach(sent.node, node.id);
      steps.push({ op: "moveFolder", node: sent.node, from: sent.parent, to: node.id });
    }
  }
  const batch = filledWith(made, steps);
  return { kind: "done", folderId: batch && node.id, batch, refused, stopped: null };
}

export const commands: Handlers = {
  ui_preferences: () => storedPreferences,
  set_ui_preferences: ({ preferences }) => {
    storedPreferences = preferences;
    return null;
  },
  dress_window: () => null,
  set_interface_size: () => null,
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
    const name = tidied(title as string);
    const refused = unmakeable(parent, name);
    if (refused) return refused;
    const node = folder(state.nextFolderId++, name, 0, 0);
    attach(node, parent);
    return { folderId: node.id, batch: record([{ op: "createFolder", node, parent }]) };
  },
  fill_new_folder: ({ parentId, title, filling }) => {
    const [parent, name, sent] = [parentId as number, tidied(title as string), filling as Filling];
    const inside = sent.kind === "folder" ? sent.folderId : null;
    if (inside !== null && crumbs(parent).folders.some((crumb) => crumb.id === inside))
      return invalid();
    return unmakeable(parent, name) ?? fillNewFolder(parent, name, sent);
  },
  rename_folder: ({ folderId, title }) => {
    const found = live(folderId as number);
    if (!found) return invalid();
    const { node, parent } = found;
    if (title === node.title) return null;
    const name = tidied(title as string);
    const reason = refusedTitle(name);
    if (reason) return refuse(reason);
    if (name === node.title) return null;
    if (folderTaken(parent, name, node)) return refusedName(parent, name, true);
    const from = node.title;
    retitle(node, name);
    return record([{ op: "renameFolder", node, from, to: name }]);
  },
  move_folder: ({ folderId, parentId }) => {
    const found = live(folderId as number);
    const to = parentId as number;
    if (!found) return invalid();
    const { node, parent } = found;
    if (parent === to) return null;
    if (crumbs(to).folders.some((crumb) => crumb.id === node.id)) return invalid();
    if (state.staysPut.has(node.title)) return refuse({ kind: "inUse" });
    if (folderTaken(to, node.title)) return refusedName(to, node.title, true);
    detach(node);
    attach(node, to);
    return record([{ op: "moveFolder", node, from: parent, to }]);
  },
  move_items: ({ itemIds, folderId }): ItemsMoved => {
    const to = folderId as number;
    const going = everyItem().filter((one) => (itemIds as number[]).includes(one.id));
    if (movesAcross()) return { kind: "started", jobId: startMoveJob(going, to) };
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
        childCount: one.childCount,
        itemCount: one.rootCount,
      })),
      ...[...parents().keys()].flatMap((id) => {
        const node = live(id)?.node;
        return node?.favorite
          ? [{ folderId: id, childCount: node.childCount, itemCount: node.itemCount }]
          : [];
      }),
    ]
      .map(({ folderId, childCount, itemCount }) => {
        const { folders, home } = crumbs(folderId);
        return {
          folderId,
          sourceId: home?.id ?? 0,
          path: folders,
          childCount,
          itemCount,
          allCount: under(folderId).length,
          reachable: home?.reachable ?? false,
        };
      })
      .sort((a, b) => {
        const [one = "", two = ""] = [a, b].map(({ path }) => path.at(-1)?.title.toLowerCase());
        return one === two ? 0 : one < two ? -1 : 1;
      }),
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
        return { key, ...held, gone };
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
  // Every source's own folder, then level by level, each in name order.
  list_folders: (): FolderEntry[] => {
    const depth = (id: number) => crumbs(id).folders.length;
    return [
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
    ].sort((a, b) => depth(a.id) - depth(b.id) || byNoCase(a.title, b.title));
  },
  folder_items: ({ folderId, sort }) => sorted(ITEMS[folderId as number] ?? [], sort),
  folder_holds: ({ folderId }): FolderHolds => {
    const id = folderId as number;
    const all = under(id);
    return {
      folders: FOLDERS[id]?.length ?? 0,
      files: ITEMS[id]?.length ?? 0,
      allFiles: all.length,
      allBytes: all.reduce((sum, item) => sum + item.sizeBytes, 0),
    };
  },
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
