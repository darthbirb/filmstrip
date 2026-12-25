import { listen } from "@tauri-apps/api/event";
import { useSyncExternalStore } from "react";
import type { DestinationKey } from "../../ipc/bindings/DestinationKey";
import type { FavouritePlace } from "../../ipc/bindings/FavouritePlace";
import type { FolderEntry } from "../../ipc/bindings/FolderEntry";
import type { FolderNode } from "../../ipc/bindings/FolderNode";
import type { LibraryTotals } from "../../ipc/bindings/LibraryTotals";
import type { Progress } from "../../ipc/bindings/Progress";
import type { SourceSummary } from "../../ipc/bindings/SourceSummary";
import {
  destinationKeys,
  favouritePlaces,
  folderChildren,
  libraryTotals,
  listFolders,
  listSources,
} from "../../ipc/commands";
import { unasked } from "../failure";
import {
  dropPaneFolder,
  getPaneItem,
  getPaneOrigin,
  movePaneOrigin,
  showInPane,
} from "../pane/pane-store";
import { type Crumb, getPlace, type Place, setPlace } from "../place";
import { whyFailed } from "../undo/lines";
import { openFolders, setOpenFolders } from "./open-folders";

/**
 * The index as navigation reads it: the sources, each folder's children once asked for, the
 * library's totals, the favourite places, and the destination keys; or why it could not be opened.
 */
type Snapshot = {
  sources: SourceSummary[] | null;
  unopened: string | null;
  children: ReadonlyMap<number, FolderNode[]>;
  totals: LibraryTotals | null;
  favourites: FavouritePlace[];
  keys: DestinationKey[];
};

const EMPTY: Snapshot = {
  sources: null,
  unopened: null,
  children: new Map(),
  totals: null,
  favourites: [],
  keys: [],
};
let snapshot: Snapshot = EMPTY;
const listeners = new Set<() => void>();

// Every read of the library takes the next number as it begins, so one that ends late can tell that
// a later one has been shown. DECISIONS.md "Reads that overlap".
let begun = 0;
let shown = 0;
let settled = 0;
/** The sources the place was last settled against. */
let settledOn: SourceSummary[] | null = null;
/** The folders whose children are being asked for. */
const pending = new Set<number>();

/**
 * Reads the sources and every folder already known, so what is open stays open, then settles where
 * the window is looking. One that a later read has overtaken shows nothing, a failure included, and
 * still settles. DECISIONS.md "Reads that overlap".
 */
export async function loadIndex() {
  const mine = ++begun;
  const known = [...new Set([...snapshot.children.keys(), ...pending])];
  const read = await Promise.all([
    listSources(),
    Promise.all(known.map((id) => folderChildren(id).catch(unasked))),
    libraryTotals().catch(unasked),
    favouritePlaces().catch(() => []),
    destinationKeys().catch(() => []),
  ]).catch((error: unknown) => {
    if (mine < shown) return null;
    throw error;
  });
  if (read && mine > shown) {
    shown = mine;
    const [sources, lists, totals, favourites, keys] = read;
    // A folder opened since this read began, or that could not be read, keeps what it holds.
    const children = new Map(snapshot.children);
    known.forEach((id, at) => {
      const list = lists[at];
      if (list) children.set(id, list);
    });
    publish({ sources, unopened: null, children, totals, favourites, keys });
    ensureChildren(sources.map((source) => source.rootFolderId));
  }
  await settle();
}

/**
 * A place follows its folder: moved, it goes with it, opened down to; gone, it is the nearest
 * folder above it still there; and with its source gone it is left, so nothing waits on a folder
 * that no longer exists. A source of another kind takes it to where that kind is shown. With no
 * sources at all there is no place; an empty window settles on the first library or, with none, the
 * Sorting Box, and so does any window as the first source arrives. DECISIONS.md "Places, not queries".
 */
async function settle() {
  const mine = ++begun;
  const folders = await listFolders().catch(unasked);
  const { sources } = snapshot;
  if (!sources || mine < settled) return;
  if (folders) settled = mine;
  const was = settledOn;
  settledOn = sources;
  // The app's own places and a search hold nothing either, so none of them is kept.
  if (sources.length === 0) {
    if (getPlace() !== null) setPlace(null);
    if (getPaneItem() !== null) showInPane(null);
    dropPaneFolder(() => true);
    return;
  }
  const held = (place: Place | null) =>
    place?.kind !== "folder" || sources.some((source) => source.id === place.sourceId);
  const now = (place: Place | null) =>
    folders ? follow(place, folders) : held(place) ? place : null;

  const place = getPlace();
  const here = regrouped(now(place), sources, was);
  if (here !== place) {
    setPlace(here);
    const moved = here?.kind === "folder" && place?.kind === "folder" && !samePlace(place, here);
    if (moved) openFolders(here.path.slice(0, -1).map((crumb) => crumb.id));
  }
  // The pane's file went with a folder that went, so the pane has nothing left to show.
  const origin = getPaneOrigin();
  const from = now(origin);
  if (origin !== null && (from === null || leaf(from) !== leaf(origin))) showInPane(null);
  else if (from && from !== origin) movePaneOrigin(from);
  dropPaneFolder((shown) => !sources.some((source) => source.id === shown.sourceId));

  if (getPlace() !== null && was?.length !== 0) return;
  const library = sources.find((source) => source.kind === "library");
  setPlace(
    library
      ? {
          kind: "folder",
          sourceId: library.id,
          path: [{ id: library.rootFolderId, title: library.title }],
        }
      : { kind: "sorting" },
  );
}

/** Loads what is indexed, and again each time the background work goes quiet. */
export async function startIndex() {
  await openIndex();
  // A copy's or an export's line moves while the walk stays idle, and a job that ends between two
  // ticks only counts one more done.
  let was: Progress | null = null;
  await listen<Progress>("job-progress", (event) => {
    const { phase, completed } = event.payload;
    const quiet = was?.phase !== "idle" || completed !== was.completed;
    if (phase === "idle" && quiet) void loadIndex().catch(unasked);
    was = event.payload;
  }).catch(unasked);
}

/**
 * Loads what is indexed, or, with nothing shown to fall back on, keeps why it could not, for
 * navigation to say with Retry. A list with no sources in it is nothing: one may just have been added.
 */
export async function openIndex() {
  try {
    await loadIndex();
  } catch (error) {
    if (!snapshot.sources?.length)
      publish({ ...snapshot, sources: null, unopened: whyFailed(error) });
  }
}

export function getIndex() {
  return snapshot;
}

export function useIndex() {
  return useSyncExternalStore(subscribe, () => snapshot);
}

/** `loadIndex`, after the app itself changed the library. */
export const refreshIndex = loadIndex;

/** A folder place in a source whose kind changed: the Sorting Box, or the source's own folder. */
function regrouped(
  place: Place | null,
  sources: readonly SourceSummary[],
  was: readonly SourceSummary[] | null,
): Place | null {
  if (place?.kind !== "folder") return place;
  const source = sources.find((one) => one.id === place.sourceId);
  const before = was?.find((one) => one.id === place.sourceId);
  if (!source || !before || before.kind === source.kind) return place;
  if (source.kind === "sorting") return { kind: "sorting" };
  return {
    kind: "folder",
    sourceId: source.id,
    path: [{ id: source.rootFolderId, title: source.title }],
  };
}

/** Where a place is now, read off every live folder; the same object when nothing changed. */
function follow(place: Place | null, folders: readonly FolderEntry[]): Place | null {
  if (place?.kind !== "folder") return place;
  const byId = new Map(folders.map((folder) => [folder.id, folder]));
  for (const crumb of [...place.path].reverse()) {
    const found = byId.get(crumb.id);
    if (!found) continue;
    const path: Crumb[] = [];
    for (let at: FolderEntry | undefined = found; at; ) {
      path.unshift({ id: at.id, title: at.title });
      at = at.parentId === null ? undefined : byId.get(at.parentId);
    }
    const next: Place = { kind: "folder", sourceId: found.sourceId, path };
    return sameCrumbs(place.path, path) ? place : next;
  }
  return null;
}

const leaf = (place: Place) => (place.kind === "folder" ? place.path.at(-1)?.id : place.kind);

/** The same folders, whatever they are called now. */
function samePlace(a: Place & { kind: "folder" }, b: Place & { kind: "folder" }) {
  return a.path.map((crumb) => crumb.id).join() === b.path.map((crumb) => crumb.id).join();
}

function sameCrumbs(a: readonly Crumb[], b: readonly Crumb[]) {
  return (
    a.length === b.length &&
    a.every((crumb, at) => crumb.id === b[at]?.id && crumb.title === b[at]?.title)
  );
}

/** Asks for any of these folders' children not yet known. */
export function ensureChildren(folderIds: number[]) {
  for (const id of folderIds) {
    if (snapshot.children.has(id) || pending.has(id)) continue;
    pending.add(id);
    folderChildren(id)
      .then((list) => {
        // A read of the library that began meanwhile has read it since.
        if (snapshot.children.has(id)) return;
        const children = new Map(snapshot.children);
        children.set(id, list);
        publish({ ...snapshot, children });
      })
      .catch(unasked)
      .finally(() => pending.delete(id));
  }
}

/** Forgets everything, for tests. */
export function resetIndex() {
  pending.clear();
  settledOn = null;
  setOpenFolders(new Set());
  publish(EMPTY);
}

function publish(next: Snapshot) {
  snapshot = next;
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
