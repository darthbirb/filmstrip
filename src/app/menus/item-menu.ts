import { copyItemPaths, openItem, revealItem } from "../../ipc/commands";
import { formatCounted } from "../../lib/format";
import type { HeadedMenu, MenuAction, MenuAnchor, MenuGroups } from "../../ui/Menu";
import type { Key } from "../../ui/tooltip";
import { escapeKey } from "../escape";
import { exportChecked } from "../export/export";
import { failed } from "../failure";
import { isFavourite, setFavourite, setFavourites } from "../favourites";
import { oneFolder } from "../grid/selection";
import { fileKey } from "../keys";
import { deleteFiles } from "../pane/delete";
import { getFullScreen, setFullScreen } from "../pane/full-screen";
import { openMovePicker } from "../pane/move-picker";
import { paneShowsAlone } from "../pane/pane-store";
import { startRename } from "../pane/rename";
import { restoreFiles } from "../pane/restore";
import { copyFiles } from "../paste/clipboard";
import { openTagSheet } from "../tags/TagSheet";
import { copiedFailed, nameOrCount, openFailed, pathsFailed, shownFailed } from "../undo/lines";

/** A file, with when it went to the Trash when it is there; a checked branch's go unnamed. */
type Item = {
  id: number;
  folderId: number;
  diskName?: string;
  favorite: boolean;
  trashedAt?: number | null;
};

// The menu has handed the focus back by now, so the picker opens against the file.
const anchor = (against?: MenuAnchor): MenuAnchor => {
  if (against) return against;
  const element = document.activeElement;
  return element instanceof HTMLElement ? { element } : { x: 0, y: 0 };
};

/**
 * The menu on a checked tile: the files it will act on, counted at its head, and only the verbs
 * that mean something for a set. In the Trash, the way back. DECISIONS.md "Right-click menus".
 */
export function setMenu(items: readonly Item[], trash: boolean): HeadedMenu {
  const ids = items.map((item) => item.id);
  const count = formatCounted(ids.length, "File");
  const folderId = oneFolder(items);
  if (trash) {
    return {
      heading: count,
      groups: [
        [
          {
            id: "restore",
            label: "Restore",
            glyph: "putBack",
            kind: "move",
            onSelect: () => void restoreFiles(ids),
          },
          {
            id: "restore-to",
            label: "Restore to…",
            glyph: "moveTo",
            kind: "move",
            onSelect: () => openMovePicker({ restoring: ids, folderId, anchor: anchor() }),
          },
        ],
      ],
    };
  }
  const favourite = items.every((item) => isFavourite(item.id, item.favorite));
  return {
    heading: count,
    groups: [
      [
        {
          id: "favourite",
          label: favourite ? "Remove Favourite" : "Favourite",
          glyph: "star",
          kind: "favourite",
          filled: favourite,
          onSelect: () => setFavourites(items, !favourite),
        },
        { id: "tag", label: "Tag…", glyph: "tag", kind: "tag", onSelect: openTagSheet },
        {
          id: "move",
          label: "Move to…",
          glyph: "moveTo",
          kind: "move",
          onSelect: () => openMovePicker({ itemIds: ids, folderId, anchor: anchor() }),
        },
      ],
      [
        {
          id: "copy",
          label: "Copy",
          glyph: "copy",
          shortcut: fileKey("copy", ids),
          onSelect: () => void copyFiles(ids).catch(failed(copiedFailed(nameOrCount(items)))),
        },
        {
          id: "copy-path",
          label: "Copy as Path",
          glyph: "copy",
          shortcut: fileKey("copyPath", ids),
          onSelect: () => void copyItemPaths(ids).catch(failed(pathsFailed(nameOrCount(items)))),
        },
        { id: "export", label: "Export…", glyph: "zip", onSelect: () => exportChecked(ids) },
      ],
      [
        {
          id: "delete",
          label: `Delete ${count}`,
          glyph: "trash",
          kind: "danger",
          shortcut: fileKey("delete", ids),
          onSelect: () => void deleteFiles(ids),
        },
      ],
    ],
  };
}

/**
 * A file's right-click menu: the pane's bar in its own order, with only the verbs that exist.
 * `show` puts this item in the pane, as a click on it would, `renameKey` is F2 on a tile that
 * has the focus, and `against` where a picker opens for a file too large to hang one off.
 * DECISIONS.md "Right-click menus".
 */
export function itemMenu(
  item: Item & { diskName: string },
  show: () => void,
  { renameKey = null, against }: { renameKey?: Key | null; against?: MenuAnchor } = {},
): MenuGroups {
  const favourite = isFavourite(item.id, item.favorite);
  const saying = (work: Promise<void>, what: string) => void work.catch(failed(what));
  const full: MenuAction = getFullScreen()
    ? {
        id: "leave",
        label: "Exit Full Screen",
        glyph: "leaveFullScreen",
        shortcut: escapeKey("fullScreen"),
        onSelect: () => setFullScreen(false),
      }
    : {
        id: "full",
        label: "Full Screen",
        glyph: "fullScreen",
        // F11 is for what the pane shows, which is this file only while it stands there alone.
        shortcut: paneShowsAlone(item.id) ? "F11" : null,
        onSelect: () => {
          show();
          setFullScreen(true);
        },
      };
  // In the Trash the way back is all there is: anything else would act on a file not in the library.
  if (item.trashedAt != null) {
    return [
      [full],
      [
        {
          id: "restore",
          label: "Restore",
          glyph: "putBack",
          kind: "move",
          onSelect: () => void restoreFiles([item.id]),
        },
        {
          id: "restore-to",
          label: "Restore to…",
          glyph: "moveTo",
          kind: "move",
          onSelect: () =>
            openMovePicker({
              restoring: [item.id],
              folderId: item.folderId,
              anchor: anchor(against),
            }),
        },
      ],
    ];
  }
  return [
    [
      full,
      {
        id: "favourite",
        label: favourite ? "Remove Favourite" : "Favourite",
        glyph: "star",
        kind: "favourite",
        filled: favourite,
        onSelect: () => setFavourite(item, !favourite),
      },
      {
        id: "move",
        label: "Move to…",
        glyph: "moveTo",
        kind: "move",
        onSelect: () =>
          openMovePicker({ itemIds: [item.id], folderId: item.folderId, anchor: anchor(against) }),
      },
    ],
    [
      {
        id: "reveal",
        label: "Show in Explorer",
        glyph: "folderOpen",
        onSelect: () => saying(revealItem(item.id), shownFailed(item.diskName)),
      },
      {
        id: "copy",
        label: "Copy",
        glyph: "copy",
        shortcut: fileKey("copy", [item.id]),
        onSelect: () => saying(copyFiles([item.id]), copiedFailed(item.diskName)),
      },
      {
        id: "copy-path",
        label: "Copy as Path",
        glyph: "copy",
        shortcut: fileKey("copyPath", [item.id]),
        onSelect: () => saying(copyItemPaths([item.id]), pathsFailed(item.diskName)),
      },
      {
        id: "open",
        label: "Open with Default App",
        glyph: "openExternal",
        onSelect: () => saying(openItem(item.id), openFailed(item.diskName)),
      },
      {
        id: "rename",
        label: "Rename",
        glyph: "rename",
        shortcut: renameKey,
        // The pane's Name row is where a name is changed, so the file goes there first.
        onSelect: () => {
          show();
          startRename(item.id);
        },
      },
    ],
    [
      {
        id: "delete",
        label: "Delete",
        glyph: "trash",
        kind: "danger",
        shortcut: fileKey("delete", [item.id]),
        onSelect: () => void deleteFiles([item.id]),
      },
    ],
  ];
}
