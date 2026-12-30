import { useEffect, useRef, useState } from "react";

import type { SourceSummary } from "../../ipc/bindings/SourceSummary";
import {
  createFolder,
  readFolderAgain,
  renameFolder,
  renameSource,
  revealFolder,
  revealSource,
  setFolderFavorite,
} from "../../ipc/commands";
import { freshTitle } from "../../lib/folder-name";
import { pathTerm } from "../../lib/queryTerm";
import type { HeadedMenu, MenuAction } from "../../ui/Menu";
import { Tree, type TreeRow } from "../../ui/Tree";
import { exportFiles } from "../export/export";
import { failed, sayFailed } from "../failure";
import { type Landing, type Resolver, setDropResolver, useDrag } from "../grid/drag";
import type { CheckedFile } from "../grid/selection";
import { libraryChanged } from "../library";
import { type Against, fromFocus, type PlaceMenu, setPlaceMenu } from "../menus/ground";
import { setFullScreen } from "../pane/full-screen";
import { openMovePicker } from "../pane/move-picker";
import { showFolderInPane } from "../pane/pane-store";
import { counted, getClipboard } from "../paste/clipboard";
import { openPick, pasteInto, sortingPlaces } from "../paste/copy";
import {
  landingInto,
  type Landing as OutsideLanding,
  setOutsideResolver,
  sortingLanding,
  useOutsideDrag,
} from "../paste/drop";
import { pasteKey } from "../paste/keys";
import { type Place, placeFolder, setPlace, usePlace } from "../place";
import { searchIn } from "../search/SearchField";
import { openSettings } from "../settings/settings-store";
import { SORTING_BOX } from "../sorting-box";
import { favouriteFailed, refusedName, shownFailed } from "../undo/lines";
import { afterAct } from "../undo/undo";
import { addFolder } from "./add-source";
import { deleteFolderAsking } from "./delete-folder";
import { ensureChildren, openIndex, refreshIndex, useIndex } from "./index-store";
import { openFolders, setOpenFolders, useOpenFolders } from "./open-folders";
import { folderFacts, type Held, sortingFacts } from "./place-facts";
import {
  addFolderRows,
  DRAFT_ID,
  type Draft,
  favouritePlace,
  favouriteRow,
  folderRowId,
  libraries,
  NoLibrary,
  QUIET_ROWS,
  rowFolder,
  SORTING_ID,
  selectedRowId,
  sortingRow,
  sourcePlace,
  sourceRow,
  TRASH_ID,
  TRASH_ROW,
  Unopened,
} from "./shared";

/** The Sorting Box and the Trash, then each library source with its folders opening in place. DECISIONS.md "Navigation". */
export function Navigation() {
  const { sources, unopened, children, favourites } = useIndex();
  const place = usePlace();
  const expanded = useOpenFolders();
  const [renaming, setRenaming] = useState<string | null>(null);
  const [taken, setTaken] = useState<string | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const drag = useDrag();
  const outside = useOutsideDrag();

  useEffect(() => {
    ensureChildren([...expanded]);
  }, [expanded]);

  // A drop is answered by the rows of the newest render, and by none while there is no tree.
  const landing = useRef<Resolver>(() => null);
  landing.current = () => null;
  const landingOutside = useRef<(id: string, paths: readonly string[]) => OutsideLanding | null>(
    () => null,
  );
  landingOutside.current = () => null;
  const ground = useRef<PlaceMenu>(() => ({ groups: [] }));
  ground.current = () => ({ groups: [] });
  // A menu built at one render can run at a later one, by which time the tree may have shut.
  const drawn = useRef<readonly TreeRow[]>([]);
  useEffect(() => {
    setDropResolver((id, carried) => landing.current(id, carried));
    setOutsideResolver((id, paths) => landingOutside.current(id, paths));
    setPlaceMenu((place, against, held) => ground.current(place, against, held));
    return () => {
      setDropResolver(() => null);
      setOutsideResolver(() => null);
      setPlaceMenu(() => ({ groups: [] }));
    };
  }, []);

  if (!sources) return unopened && <Unopened why={unopened} onRetry={() => void openIndex()} />;
  if (sources.length === 0) {
    return (
      <>
        <Tree
          label="Places"
          rows={QUIET_ROWS}
          selectedId={null}
          onSelect={() => undefined}
          onExpand={() => undefined}
          onCollapse={() => undefined}
        />
        <NoLibrary />
      </>
    );
  }

  const rows: TreeRow[] = [sortingRow(sources), TRASH_ROW];
  drawn.current = rows;
  const places = new Map<string, Place>([
    [SORTING_ID, { kind: "sorting" }],
    [TRASH_ID, { kind: "trash" }],
  ]);
  // Their own group, between the app's places and the sources, under a rule.
  favourites.forEach((favourite, index) => {
    const row = favouriteRow(favourite, place, index === 0);
    rows.push(row);
    places.set(row.id, favouritePlace(favourite));
  });
  for (const source of libraries(sources)) {
    const root = source.rootFolderId;
    const row = sourceRow(source, {
      expandable: (children.get(root)?.length ?? 0) > 0 || draft?.parent === root,
      expanded: expanded.has(root),
    });
    rows.push(row);
    const at = sourcePlace(source);
    places.set(row.id, at);
    if (expanded.has(root) && at.kind === "folder") {
      const offline = !source.reachable;
      const walk = { children, expanded, sourceId: source.id, offline, rows, places, draft };
      addFolderRows(walk, at.path, 2);
    }
  }

  const setOpen = (id: string, open: boolean) => {
    const folder = rowFolder(id);
    if (folder === undefined) return;
    const next = new Set(expanded);
    if (open) next.add(folder);
    else next.delete(folder);
    setOpenFolders(next);
  };

  const sourceOf = (id: string) => {
    const at = places.get(id);
    if (at?.kind !== "folder") return undefined;
    return sources.find((source) => source.id === at.sourceId);
  };

  /**
   * What a row does with files dropped on it: a folder, a source or a favourite takes them, but
   * not the files' own folder, not the Trash, not a drive that is away, and the Sorting Box only
   * when it is one folder. DECISIONS.md "The grid".
   */
  const landingFor = (id: string, carried: readonly CheckedFile[]): Landing | null => {
    const refuse = (why: string): Landing => ({ kind: "refuse", why });
    const into = (folder: number, title: string, source: SourceSummary): Landing => {
      if (!source.reachable) return refuse(`${source.title} is offline`);
      if (carried.every((file) => file.folderId === folder)) return refuse(`Already in ${title}`);
      const row = rows.find((one) => one.id === id);
      const open = row?.expandable && !row.expanded ? () => setOpen(id, true) : undefined;
      return { kind: "accept", to: { id: folder, title }, open };
    };
    if (id === TRASH_ID) return refuse("Delete sends to the Trash");
    if (id === SORTING_ID) {
      const sorting = sources.filter((source) => source.kind === "sorting");
      const [one] = sorting;
      if (sorting.length > 1) return refuse("Use Move to… to pick one");
      return one ? into(one.rootFolderId, SORTING_BOX, one) : null;
    }
    const folder = rowFolder(id);
    const source = sourceOf(id);
    const title = placeFolderPath(places.get(id)).at(-1)?.title;
    if (folder === undefined || !source || title === undefined) return null;
    return into(folder, title, source);
  };

  landing.current = landingFor;

  /**
   * What a row does with files from Explorer: as for a move, a folder, a source or a favourite takes
   * them, the Trash never does, and the Sorting Box asks which source when it has more than one.
   * DECISIONS.md "Bringing files in".
   */
  landingOutside.current = (id, paths) => {
    if (id === TRASH_ID) return { kind: "refuse", why: "Only Delete sends to the Trash" };
    if (id === SORTING_ID) return sortingLanding(sources, paths);
    const source = sourceOf(id);
    const at = places.get(id);
    if (!source || at?.kind !== "folder") return null;
    const row = rows.find((one) => one.id === id);
    const open = row?.expandable && !row.expanded ? () => setOpen(id, true) : undefined;
    return landingInto(source, at.path, paths, open);
  };

  /** The Sorting Box's own menu: Paste while the clipboard holds files, Add Sorting Source…, Refresh. */
  const sortingMenu = (against: Against): HeadedMenu => {
    const facts = sortingFacts(sources);
    const nominate: MenuAction = {
      id: "add-sorting-source",
      label: "Add Sorting Source…",
      glyph: "plus",
      kind: "add",
      onSelect: () => void addFolder("sorting"),
    };
    const reachable = sources.filter((source) => source.kind === "sorting" && source.reachable);
    const refresh: MenuAction = {
      id: "read-again",
      label: "Refresh",
      glyph: "readAgain",
      onSelect: () =>
        void Promise.all(reachable.map((source) => readFolderAgain(source.rootFolderId))).catch(
          failed(`Could not refresh the ${SORTING_BOX}.`),
        ),
    };
    const own = reachable.length > 0 ? [nominate, refresh] : [nominate];
    const held = getClipboard();
    const boxes = sortingPlaces(sources);
    const [one] = boxes;
    if (!held || !one) return { facts, groups: [own] };
    const what = counted(held, true);
    const shortcut = against.keys === "ground" ? pasteKey(boxes) : null;
    if (boxes.length === 1) {
      const paste: MenuAction = {
        id: "paste",
        label: `Paste ${what}`,
        glyph: "paste",
        shortcut,
        onSelect: () => void pasteInto(one),
      };
      return { facts, groups: [[paste], own] };
    }
    // The pick takes the menu's place, against what it was opened on.
    const ask = () => {
      openPick({
        heading: `Copy ${what} Into`,
        anchor: against.anchor(),
        places: boxes,
        onPick: (to) => void pasteInto(to),
      });
    };
    return {
      facts,
      groups: [
        [{ id: "paste", label: `Paste ${what}…`, glyph: "paste", shortcut, onSelect: ask }],
        own,
      ],
    };
  };

  /** What the lists already say a folder holds, read off its parent's or off its favourite. */
  const heldIn = (path: readonly { id: number }[]): Held | undefined => {
    const [folder, parent] = [path.at(-1)?.id, path.at(-2)?.id];
    const node =
      (parent === undefined ? undefined : children.get(parent)?.find((one) => one.id === folder)) ??
      favourites.find((one) => one.folderId === folder);
    return node && { folders: node.childCount, files: node.itemCount, allFiles: node.allCount };
  };

  /**
   * A place's menu, on its row `id` or on the grid's ground, whose verbs open `against` it; `held`
   * is what whoever asks knows the place to hold.
   */
  const menuAt = (
    id: string,
    place: Place | undefined,
    against: Against,
    held?: Held,
  ): HeadedMenu => {
    if (place?.kind === "sorting") return sortingMenu(against);
    const path = placeFolderPath(place);
    const source =
      place?.kind === "folder" ? sources.find((one) => one.id === place.sourceId) : undefined;
    const folder = path.at(-1)?.id;
    if (!place || !source || folder === undefined) return { groups: [] };
    // From the ground the row may be inside a folder that is shut, so its parents open first.
    const rename = () => {
      setFullScreen(false);
      setTaken(null);
      setDraft(null);
      if (!drawn.current.some((row) => row.id === id))
        openFolders(path.slice(0, -1).map((crumb) => crumb.id));
      setRenaming(id);
    };
    // The parent opens if it was shut, down from its source, and the row arrives in its field.
    const newFolder: MenuAction = {
      id: "new-folder",
      label: "New Subfolder",
      glyph: "newFolder",
      kind: "add",
      onSelect: () => {
        setFullScreen(false);
        setTaken(null);
        setDraft({ parent: folder, title: freshTitle(children.get(folder) ?? []) });
        setRenaming(DRAFT_ID);
        openFolders(path.map((crumb) => crumb.id));
      },
    };
    // Read when the menu opens; with no files on the clipboard the row is absent.
    const copied = getClipboard();
    const pasteHere: MenuAction[] = copied
      ? [
          {
            id: "paste",
            label: `Paste ${counted(copied, true)}`,
            glyph: "paste",
            shortcut: against.keys === "ground" ? pasteKey([{ id: folder }]) : null,
            onSelect: () =>
              void pasteInto({ id: folder, title: path.at(-1)?.title ?? source.title }),
          },
        ]
      : [];
    // A favourite changes nothing on disk, so it is there whether the drive is or not.
    const favourite = favourites.some((one) => one.folderId === folder);
    const title = path.at(-1)?.title ?? source.title;
    const facts = folderFacts({ name: title, folder, source, held: held ?? heldIn(path) });
    const star: MenuAction = {
      id: "favourite",
      label: favourite ? "Remove Favourite" : "Favourite",
      glyph: "star",
      kind: "favourite",
      filled: favourite,
      onSelect: () =>
        void setFolderFavorite(folder, !favourite)
          .then(() => refreshIndex())
          .catch(failed(favouriteFailed(title, favourite))),
    };
    if (source.kind === "sorting") return { facts, groups: [[...pasteHere, star]] };
    // It only looks, as Full Screen heads a tile's menu; the pane reads the index, so offline too.
    const showInPane: MenuAction = {
      id: "show-in-pane",
      label: "Show in Pane",
      glyph: "panel",
      flip: true,
      onSelect: () => showFolderInPane(folder, source.id),
    };
    // Ctrl+F with the offer taken, for a place you are not in: the scope is written, nothing runs.
    const titles = path.length > 0 ? path.map((crumb) => crumb.title) : [source.title];
    const searchHere = (label: string): MenuAction => ({
      id: "search",
      label,
      glyph: "search",
      onSelect: () => searchIn(pathTerm(titles)),
    });
    const exportHere: MenuAction = {
      id: "export",
      label: "Export…",
      glyph: "zip",
      onSelect: () => {
        const anchor = against.sheet();
        void exportFiles({
          scope: { kind: "branch", folderId: folder },
          name: title,
          folder: title,
          anchor: () => (anchor?.isConnected ? anchor : null),
          below: true,
        });
      },
    };
    const naming: MenuAction = {
      id: "rename",
      label: "Rename",
      glyph: "rename",
      shortcut: against.keys === "row" ? "F2" : null,
      onSelect: rename,
    };
    const reveal: MenuAction = {
      id: "reveal",
      label: "Show in Explorer",
      glyph: "folderOpen",
      onSelect: () => {
        const own = folder === source.rootFolderId;
        const shown = own ? revealSource(source.id) : revealFolder(folder);
        void shown.catch(failed(shownFailed(title)));
      },
    };
    const readAgain: MenuAction = {
      id: "read-again",
      label: "Refresh",
      glyph: "readAgain",
      onSelect: () => void readFolderAgain(folder).catch(failed(`Could not refresh ${title}.`)),
    };
    const look = (search: string) => [showInPane, searchHere(search), reveal, readAgain];
    const add = [newFolder, ...pasteHere, star, exportHere];
    // One whose drive is away keeps what only the index holds.
    const away = [[showInPane], [star]];
    if (folder === source.rootFolderId) {
      return {
        facts,
        groups: [
          ...(source.reachable ? [look("Search in Source"), add] : away),
          [naming, manageSources],
          [removeSource(source)],
        ],
      };
    }
    if (!source.reachable) return { facts, groups: away };
    const moveTo: MenuAction = {
      id: "move",
      label: "Move to…",
      glyph: "moveTo",
      kind: "move",
      onSelect: () => {
        const [name, parent] = [path.at(-1)?.title ?? "", path.at(-2)?.id ?? folder];
        openMovePicker({
          folder: { id: folder, name },
          folderId: parent,
          anchor: against.anchor(),
        });
      },
    };
    const remove: MenuAction = {
      id: "delete",
      label: "Delete",
      glyph: "trash",
      kind: "danger",
      onSelect: () =>
        void deleteFolderAsking({ id: folder, name: path.at(-1)?.title ?? "" }, sources),
    };
    return { facts, groups: [look("Search in Folder"), add, [naming, moveTo, remove]] };
  };

  const menuFor = (id: string, focused = false) =>
    menuAt(id, places.get(id), focused ? { ...fromFocus, keys: "row" } : fromFocus);

  ground.current = (place, against, held) => {
    const folder = placeFolder(place);
    return menuAt(folder ? folderRowId(folder.id) : SORTING_ID, place, against, held);
  };

  const stopRenaming = () => {
    setRenaming(null);
    setTaken(null);
    setDraft(null);
  };

  // Nothing is on disk until the name is given; a name already there is said under the row.
  const make = async (made: Draft, name: string) => {
    try {
      const { batch } = await createFolder(made.parent, name);
      afterAct(batch);
      await libraryChanged();
      stopRenaming();
    } catch (error) {
      const refused = refusedName(error);
      if (refused) return setTaken(refused);
      stopRenaming();
      sayFailed(`Could not create ${name.trim()}.`, error);
    }
  };
  // A source's name is the app's own label; a folder's is its directory's, so it can be taken.
  const rename = async (id: string, name: string) => {
    const source = sourceOf(id);
    const folder = rowFolder(id);
    if (!source || folder === undefined) return stopRenaming();
    if (folder === source.rootFolderId) {
      stopRenaming();
      await renameSource(source.id, name).catch(failed(`Could not rename ${source.title}.`));
      await libraryChanged();
      return;
    }
    try {
      const batch = await renameFolder(folder, name);
      if (batch) afterAct(batch);
      await libraryChanged();
      stopRenaming();
    } catch (error) {
      const refused = refusedName(error);
      if (refused) return setTaken(refused);
      stopRenaming();
      sayFailed(
        `Could not rename ${placeFolderPath(places.get(id)).at(-1)?.title ?? name}.`,
        error,
      );
    }
  };

  return (
    <>
      <Tree
        label="Places"
        rows={rows}
        selectedId={selectedRowId(place)}
        onSelect={(id) => {
          const target = places.get(id);
          if (target) setPlace(target);
        }}
        onExpand={(id) => setOpen(id, true)}
        onCollapse={(id) => setOpen(id, false)}
        menuFor={menuFor}
        onRename={(id) => {
          const rename = menuFor(id)
            .groups.flat()
            .find((action) => action.id === "rename");
          rename?.onSelect();
        }}
        accepting={
          drag?.over?.landing.kind === "accept"
            ? drag.over.rowId
            : outside?.over && outside.over.landing.kind !== "refuse"
              ? outside.over.rowId
              : null
        }
        refusing={
          [drag?.over, outside?.over].find((over) => over?.landing.kind === "refuse")?.rowId ?? null
        }
        renaming={
          renaming
            ? {
                id: renaming,
                onCommit: (name) => void (draft ? make(draft, name) : rename(renaming, name)),
                fresh: draft !== null,
                onCancel: stopRenaming,
                taken,
                onEdit: () => setTaken(null),
              }
            : null
        }
      />
      {libraries(sources).length === 0 && <NoLibrary />}
    </>
  );
}

/** The two rows only a source has, which point at the Sources section rather than do it here. */
const manageSources: MenuAction = {
  id: "manage",
  label: "Manage Sources",
  glyph: "settings",
  onSelect: () => openSettings({ section: "sources" }),
};

const removeSource = (source: SourceSummary): MenuAction => ({
  id: "remove",
  label: "Remove Source",
  glyph: "minusCircle",
  onSelect: () => openSettings({ section: "sources", asking: source.id }),
});

const placeFolderPath = (place: Place | undefined) => (place?.kind === "folder" ? place.path : []);
