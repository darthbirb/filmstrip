import type { FavouritePlace } from "../../ipc/bindings/FavouritePlace";
import type { FolderNode } from "../../ipc/bindings/FolderNode";
import type { SourceSummary } from "../../ipc/bindings/SourceSummary";
import { Button } from "../../ui/Button";
import { EmptyState } from "../../ui/EmptyState";
import { TreeNote, type TreeRow } from "../../ui/Tree";
import type { Crumb, Place } from "../place";

export const SORTING_ID = "sorting";
export const TRASH_ID = "trash";
export const folderRowId = (id: number) => `folder-${id}`;
export const favouriteRowId = (id: number) => `favourite-${id}`;

export function libraries(sources: SourceSummary[]) {
  return sources.filter((source) => source.kind === "library");
}

export function sourcePlace(source: SourceSummary): Place {
  return {
    kind: "folder",
    sourceId: source.id,
    path: [{ id: source.rootFolderId, title: source.title }],
  };
}

/** The Sorting Box: every sorting source shown as one place, counted together. */
export function sortingRow(sources: SourceSummary[]): TreeRow {
  const waiting = sources
    .filter((source) => source.kind === "sorting")
    .reduce((sum, source) => sum + source.itemCount, 0);
  return {
    id: SORTING_ID,
    label: "Sorting Box",
    level: 1,
    expandable: false,
    glyph: "sortingBox",
    waiting,
  };
}

export const TRASH_ROW: TreeRow = {
  id: TRASH_ID,
  label: "Trash",
  level: 1,
  expandable: false,
  glyph: "trash",
};

/** A source, heading its folders. One that cannot be read says so, but keeps them. */
export function sourceRow(source: SourceSummary, row: Partial<TreeRow> = {}): TreeRow {
  return {
    id: folderRowId(source.rootFolderId),
    label: source.title,
    level: 1,
    expandable: false,
    glyph: "source",
    heading: true,
    offline: !source.reachable,
    ...row,
  };
}

/** A folder New Folder is about to make: a row in its place, not yet on disk. */
export type Draft = { parent: number; title: string };

export const DRAFT_ID = "draft";

type Walk = {
  children: ReadonlyMap<number, FolderNode[]>;
  expanded: ReadonlySet<number>;
  sourceId: number;
  /** The source cannot be read, so its folders are as quiet as its heading. */
  offline: boolean;
  rows: TreeRow[];
  places: Map<string, Place>;
  draft?: Draft | null;
};

/** A folder's subtree as rows, down through whichever folders are open. */
export function addFolderRows(walk: Walk, parent: Crumb[], level: number) {
  const parentId = parent.at(-1)?.id;
  if (parentId === undefined) return;
  const nodes: (FolderNode | Draft)[] = [...(walk.children.get(parentId) ?? [])];
  // The draft lands where its name puts it, as the folder will once it is made.
  if (walk.draft?.parent === parentId) nodes.push(walk.draft);
  nodes.sort((a, b) => a.title.localeCompare(b.title, undefined, { sensitivity: "base" }));
  for (const node of nodes) {
    if (!("id" in node)) {
      walk.rows.push({
        id: DRAFT_ID,
        label: node.title,
        level,
        expandable: false,
        glyph: "folder",
        quiet: walk.offline,
      });
      continue;
    }
    const path = [...parent, { id: node.id, title: node.title }];
    const id = folderRowId(node.id);
    const expandable = node.childCount > 0 || walk.draft?.parent === node.id;
    const expanded = walk.expanded.has(node.id);
    walk.rows.push({
      id,
      label: node.title,
      level,
      expandable,
      expanded,
      glyph: expandable && expanded ? "folderOpen" : "folder",
      quiet: walk.offline,
    });
    walk.places.set(id, { kind: "folder", sourceId: walk.sourceId, path });
    if (expanded) addFolderRows(walk, path, level + 1);
  }
}

/** The name a new folder starts with: the first of Windows' own that is free there. */
export function freshTitle(siblings: readonly FolderNode[]) {
  const held = new Set(siblings.map((one) => one.title.toLowerCase()));
  for (let n = 1; ; n++) {
    const title = n === 1 ? "New folder" : `New folder (${n})`;
    if (!held.has(title.toLowerCase())) return title;
  }
}

/**
 * A favourite place's row, in a group of its own between the app's places and the sources: a
 * filled star, its name, and the folder it is in; a source has none. DECISIONS.md "Navigation".
 */
export function favouriteRow(
  place: FavouritePlace,
  standing: Place | null,
  first: boolean,
): TreeRow {
  const own = place.path.at(-1);
  const source = place.path.length === 1;
  const here = standing?.kind === "folder" && standing.path.at(-1)?.id === place.folderId;
  return {
    id: favouriteRowId(place.folderId),
    label: own?.title ?? "",
    level: 1,
    expandable: false,
    glyph: "star",
    note: source ? undefined : place.path.at(-2)?.title,
    offline: !place.reachable,
    separated: first,
    here,
  };
}

/** Where a favourite place's row goes. */
export function favouritePlace(place: FavouritePlace): Place {
  return { kind: "folder", sourceId: place.sourceId, path: place.path };
}

/** The row that stands for a place, in a tree that shows every folder. */
export function selectedRowId(place: Place | null) {
  if (!place) return null;
  if (place.kind === "sorting") return SORTING_ID;
  if (place.kind === "trash") return TRASH_ID;
  // No row is a search's place, so none is lit. Artboards › A search is a place.
  if (place.kind === "search") return null;
  const folder = place.path.at(-1);
  return folder ? folderRowId(folder.id) : null;
}

/** The folder a row id names, if it names one: its own row, or its favourite's. */
export function rowFolder(id: string) {
  for (const prefix of ["folder-", "favourite-"]) {
    if (id.startsWith(prefix)) return Number(id.slice(prefix.length));
  }
  return undefined;
}

/** The index could not be opened at all, so there is nothing to list: why, and Retry. */
export function Unopened({ why, onRetry }: { why: string; onRetry: () => void }) {
  return (
    <EmptyState
      glyph="warning"
      title="Could Not Open the Index"
      note={`Filmstrip could not open its index. ${why}`}
    >
      <Button glyph="readAgain" onClick={onRetry}>
        Retry
      </Button>
    </EmptyState>
  );
}

/** The app's own two places before there is any source: where they will be, and nothing to open. */
export const QUIET_ROWS: TreeRow[] = [sortingRow([]), TRASH_ROW].map((row) => ({
  ...row,
  disabled: true,
}));

/** Where the library sources will be, while there is none. Artboards › Sources, first. */
export function NoLibrary() {
  return <TreeNote>The folders you add are listed here.</TreeNote>;
}
