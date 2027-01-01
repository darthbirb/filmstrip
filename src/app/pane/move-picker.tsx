import { useEffect, useState, useSyncExternalStore } from "react";

import type { FolderEntry } from "../../ipc/bindings/FolderEntry";
import { listFolders, setDestinationKey } from "../../ipc/commands";
import { byTitle, freshTitle, holdsTitle, refusedTitle, tidied } from "../../lib/folder-name";
import type { MenuAnchor } from "../../ui/Menu";
import {
  type OpenPicker,
  opensOn,
  Picker,
  type PickerName,
  type PickerRow,
  type PickerSection,
} from "../../ui/Picker";
import { failed, sayFailed, unasked } from "../failure";
import { refreshIndex, useIndex } from "../navigation/index-store";
import { libraries } from "../navigation/shared";
import { usePreferences } from "../preferences";
import { saidPath, saidWhere, sortingDetail } from "../sorting-box";
import {
  createdFailed,
  makesLine,
  notMade,
  reasonSentence,
  reasonText,
  refusedName,
} from "../undo/lines";
import { keepFocusThrough } from "./act-focus";
import { type MovingFolder, moveFiles, moveFolderTo, type Sent, sendToNew } from "./moves";
import { restoreFiles } from "./restore";

/**
 * Files or a folder to move, or files to take out of the Trash; the folder they are in now, or
 * came from, when it is one folder; and what asked for the picker.
 */
export type MoveRequest = (
  | { itemIds: number[]; folderId: number | null }
  | { folder: MovingFolder; folderId: number }
  | { restoring: number[]; folderId: number | null }
  /** A destination key to give a folder: the tree is the same, and nothing moves. */
  | { binding: string; folderId: number | null }
) & {
  anchor: MenuAnchor;
  /** Asked for from inside Settings, whose dialog holds the only part of the window not inert. */
  inDialog?: boolean;
  /** The pane's button that asked, whose namesake on the next file's bar takes the focus. */
  keepFocus?: string;
};

// One picker at a time, opened from the bar or a menu and drawn once at the app's root.
let request: MoveRequest | null = null;
let opened = 0;
const listeners = new Set<() => void>();

export function openMovePicker(next: MoveRequest | null) {
  request = next;
  opened++;
  for (const listener of listeners) listener();
}

/** Once it has faded out, unless another was asked for meanwhile. */
function closed(one: MoveRequest) {
  if (request === one) openMovePicker(null);
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Where the picker is drawn: the app's root, and inside Settings for what Settings asks for. */
export function MovePickerHost({ inDialog = false }: { inDialog?: boolean }) {
  const shown = useSyncExternalStore(subscribe, () => request);
  return shown && Boolean(shown.inDialog) === inDialog ? (
    <MovePicker key={opened} request={shown} />
  ) : null;
}

/** A folder's name being typed: where it goes, and what the disk said of the name last sent. */
type Naming = Pick<PickerName, "inside" | "started" | "name"> & { refused: string | null };

/**
 * Move to…: Recent, then the whole tree, filtered as you type, and a folder made on the way. A
 * folder cannot go inside itself, so its own branch cannot be picked, and a source that is away is
 * only named. DECISIONS.md "Right-click menus", DECISIONS.md "A new folder while moving".
 */
function MovePicker({ request }: { request: MoveRequest }) {
  const [folders, setFolders] = useState<FolderEntry[] | null>(null);
  const [filter, setFilter] = useState("");
  const [open, setOpen] = useState<ReadonlySet<number>>(new Set());
  const [naming, setNaming] = useState<Naming | null>(null);
  const [making, setMaking] = useState(false);
  const index = useIndex();
  const { sources } = index;
  const recent = usePreferences().recent ?? [];

  useEffect(() => {
    let live = true;
    listFolders().then(
      (every) => {
        if (!live) return;
        setFolders(every);
        // Open down to the folder the files are in, and it too, so the tree starts where they are.
        const at = request.folderId;
        setOpen(new Set(at === null ? [] : [...ancestors(every, at), at]));
      },
      () => live && setFolders([]),
    );
    return () => {
      live = false;
    };
  }, [request.folderId]);

  // A name can be a while in typing, and says things of the folders around it: they are read again
  // with navigation. Not while its own folder is made, which would then be there to take its name.
  const typedIn = making ? undefined : naming?.inside;
  // biome-ignore lint/correctness/useExhaustiveDependencies: `index` is another one at each read.
  useEffect(() => {
    if (typedIn === undefined) return;
    let live = true;
    listFolders().then((every) => {
      if (!live) return;
      setFolders(every);
      // Moved, its folder can be in one that is shut.
      setOpen((was) => new Set([...was, ...ancestors(every, typedIn)]));
    }, unasked);
    return () => {
      live = false;
    };
  }, [index, typedIn]);

  if (!folders) return null;
  const every = sources ?? [];
  const sorting = new Map(
    every
      .filter((one) => one.kind === "sorting")
      .map((one) => [one.rootFolderId, sortingDetail(one, every)]),
  );
  const named = folders.map((folder) => {
    if (folder.parentId !== null) return folder;
    const [title = folder.title] = saidPath([folder], folder.sourceId, every);
    return { ...folder, title };
  });
  const byId = new Map(named.map((folder) => [folder.id, folder]));
  const reachable = new Set(every.filter((one) => one.reachable).map((one) => one.id));
  const away = new Map(
    every.filter((one) => !one.reachable).map((one) => [one.rootFolderId, one.title]),
  );
  // Navigation's order, its Sorting Box after its sources, where the folders come by title.
  const heads = [...libraries(every), ...every.filter(({ kind }) => kind === "sorting")];
  const listed = [
    ...heads.flatMap(({ rootFolderId }) => byId.get(rootFolderId) ?? []),
    ...named.filter(({ parentId, sourceId }) => parentId !== null && reachable.has(sourceId)),
  ];
  const own = "folder" in request ? branch(named, request.folder.id) : new Set<number>();
  const said = (folder: FolderEntry, depth: number, detail: string | undefined): PickerRow => {
    const { id } = folder;
    const source = away.get(id);
    const offline = source !== undefined;
    const current = id === request.folderId;
    const words = current ? "current" : [detail, offline && "offline"].filter(Boolean).join(" · ");
    return {
      id,
      label: folder.title,
      glyph: sorting.has(id) ? "sortingBox" : folder.parentId === null ? "source" : "folder",
      depth,
      detail: words || undefined,
      yields:
        !current &&
        detail !== undefined &&
        [id, folder.parentId].some((one) => one !== null && sorting.get(one)),
      disabled: current || offline || own.has(id),
      closed: offline
        ? reasonText({ kind: "offline", source })
        : own.has(id) && "folder" in request
          ? `${request.folder.name} cannot go inside itself`
          : undefined,
    };
  };
  const flat = (folder: FolderEntry) =>
    said(folder, 0, saidWhere(pathOf(byId, folder.id), folder.sourceId, every));

  const siblings = named.filter((folder) => folder.parentId === naming?.inside);
  const refused = naming && (naming.refused ?? unusable(naming.name, naming.inside));
  const typing: PickerName | null =
    naming && !away.has(naming.inside) && !own.has(naming.inside)
      ? {
          ...naming,
          depth: ancestors(named, naming.inside).length,
          says: refused || (tidied(naming.name) ? makesLine(whatGoes(request)) : null),
          refused: Boolean(refused),
          onType: (name) => setNaming({ ...naming, name, refused: null }),
          onMake: (picker) => void make(naming, picker),
          onDrop: () => setNaming(null),
        }
      : null;

  /** Why a name cannot be used, as far as can be told before it is sent. */
  function unusable(typed: string, inside: number) {
    const wrong = refusedTitle(typed);
    if (wrong) return reasonSentence(wrong);
    const name = tidied(typed);
    if (!holdsTitle(siblings, name)) return null;
    const place = byId.get(inside)?.title ?? "";
    return refusedName({
      kind: "refused",
      reason: { kind: "nameTaken", place, name, folder: true },
    });
  }

  const known = recent.flatMap((id) => {
    const folder = byId.get(id);
    return folder && reachable.has(folder.sourceId) ? [flat(folder)] : [];
  });
  const whole: PickerSection[] = [
    ...(known.length > 0 ? [{ heading: "Recent", rows: known }] : []),
    ...tree(listed, open, typing, (folder, depth) => said(folder, depth, sorting.get(folder.id))),
  ];
  // Its folder gone from the tree, shut away in it or now closed to a new one, the name goes too.
  const inTree = typing && whole.some(({ rows }) => rows.includes(typing));
  if (naming && !making && !inTree) setNaming(null);
  const typed = filter.trim().toLowerCase();
  const matches = listed.filter((folder) => folder.title.toLowerCase().includes(typed));
  const sections = typed ? [{ rows: matches.map(flat) }] : whole;

  const start = (inside: number, name: string | null) => {
    const held = named.filter((folder) => folder.parentId === inside);
    const started = name ?? freshTitle(held);
    setOpen(new Set([...open, ...ancestors(named, inside), inside]));
    setFilter("");
    setNaming({ inside, name: started, started, refused: null });
  };

  const make = async ({ inside, ...typed }: Naming, picker: OpenPicker) => {
    const parent = byId.get(inside);
    const name = tidied(typed.name);
    if (!parent || !name || refused || making) return;
    setMaking(true);
    let made = false;
    const act = sendToNew(whatIsSent(request), { parent, name }, () => {
      made = true;
      picker.close();
      if (request.keepFocus) keepFocusThrough(request.keepFocus, act);
    });
    await act.catch((error: unknown) => {
      // Past that, whatever failed is not the folder.
      if (made) return unasked();
      if (picker.hasName()) {
        const line = notMade(name, parent.title, error);
        setNaming((was) => was && { ...was, refused: line });
      } else sayFailed(createdFailed(name, parent.title), error);
      setMaking(false);
    });
  };

  return (
    <Picker
      label={
        "restoring" in request
          ? "Restore to"
          : "binding" in request
            ? `Folder for Key ${request.binding}`
            : "Move to"
      }
      placeholder="Filter folders"
      anchor={request.anchor}
      sections={sections}
      filter={filter}
      onFilter={setFilter}
      onToggle={(id) => {
        const next = new Set(open);
        if (next.has(id)) next.delete(id);
        else next.add(id);
        setOpen(next);
      }}
      onNew={start}
      newIn={(chosen) => {
        const folder = listed.find(({ id }) => id === chosen);
        return folder ? flat(folder) : opensOn(whole);
      }}
      waiting={making}
      onPick={(id) => {
        const to = byId.get(id);
        if (!to) return;
        const act = (done: Promise<unknown>) => {
          if (request.keepFocus) keepFocusThrough(request.keepFocus, done);
        };
        if ("restoring" in request) return act(restoreFiles(request.restoring, to));
        if ("binding" in request) {
          return void setDestinationKey(request.binding, to.id)
            .then(() => refreshIndex())
            .catch(failed(`Could not give ${to.title} key ${request.binding}.`));
        }
        if (!("folder" in request)) return act(moveFiles(request.itemIds, to));
        const from = { folderId: request.folderId, path: pathOf(byId, request.folderId) };
        void moveFolderTo(request.folder, to, from);
      }}
      onClose={() => closed(request)}
    />
  );
}

/** What a request sends into a folder made for it. */
function whatIsSent(request: MoveRequest): Sent {
  if ("folder" in request) return { folder: request.folder };
  if ("restoring" in request) return { restoring: request.restoring };
  if ("binding" in request) return { binding: request.binding };
  return { itemIds: request.itemIds };
}

/** The same, as the line under its name says it. */
function whatGoes(request: MoveRequest): Parameters<typeof makesLine>[0] {
  if ("folder" in request) return { folder: request.folder.name };
  if ("restoring" in request) return { restoring: request.restoring.length };
  if ("binding" in request) return { key: request.binding };
  return { moving: request.itemIds.length };
}

/** A folder and every folder under it. */
function branch(folders: FolderEntry[], id: number) {
  const found = new Set([id]);
  let grew = true;
  while (grew) {
    grew = false;
    for (const folder of folders) {
      if (folder.parentId !== null && found.has(folder.parentId) && !found.has(folder.id)) {
        found.add(folder.id);
        grew = true;
      }
    }
  }
  return found;
}

/** A folder's names from its source's own folder down, as a stayed row's place is named. */
function pathOf(byId: ReadonlyMap<number, FolderEntry>, id: number) {
  const path: string[] = [];
  for (let at = byId.get(id); at; at = at.parentId === null ? undefined : byId.get(at.parentId)) {
    path.unshift(at.title);
  }
  return path;
}

/**
 * The tree, a source's own folder heading what is in it, down through whichever folders are open,
 * and the name being typed where the name it began with puts it.
 */
function tree(
  folders: FolderEntry[],
  open: ReadonlySet<number>,
  typing: PickerName | null,
  said: (folder: FolderEntry, depth: number) => PickerRow,
): PickerSection[] {
  const children = new Map<number | null, FolderEntry[]>();
  for (const folder of folders) {
    children.set(folder.parentId, [...(children.get(folder.parentId) ?? []), folder]);
  }
  const inside = (id: number | null) => children.get(id) ?? [];
  const opens = (folder: FolderEntry, depth: number): PickerRow => ({
    ...said(folder, depth),
    expanded:
      inside(folder.id).length > 0 || typing?.inside === folder.id
        ? open.has(folder.id)
        : undefined,
  });
  const under = (id: number, depth: number): (PickerRow | PickerName)[] => {
    if (!open.has(id)) return [];
    const rows = inside(id).map((folder) => ({
      title: folder.title,
      drawn: () => [opens(folder, depth), ...under(folder.id, depth + 1)],
    }));
    const name = typing?.inside === id ? [{ title: typing.started, drawn: () => [typing] }] : [];
    return [...rows, ...name].sort(byTitle).flatMap(({ drawn }) => drawn());
  };
  return inside(null).map((folder) => ({ source: opens(folder, 0), rows: under(folder.id, 0) }));
}

function ancestors(folders: FolderEntry[], id: number) {
  const byId = new Map(folders.map((folder) => [folder.id, folder]));
  const up: number[] = [];
  for (let at = byId.get(id)?.parentId ?? null; at !== null; at = byId.get(at)?.parentId ?? null) {
    up.push(at);
  }
  return up;
}
