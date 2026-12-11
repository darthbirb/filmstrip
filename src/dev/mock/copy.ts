import { emit } from "@tauri-apps/api/event";
import type { Carried } from "../../ipc/bindings/Carried";
import type { Copied } from "../../ipc/bindings/Copied";
import type { CopyStart } from "../../ipc/bindings/CopyStart";
import type { Reason } from "../../ipc/bindings/Reason";
import type { Stayed } from "../../ipc/bindings/Stayed";
import { record, type Step } from "./journal";
import {
  attach,
  crumbs,
  detail,
  folder,
  folderTaken,
  type Handlers,
  ITEMS,
  items,
  lastName,
  placeName,
  recount,
  taken,
} from "./library";
import { binless, binlessFolders, state } from "./state";

// The clipboard and Explorer, as far as the mock has them: the app's own Copy puts its files'
// paths here, and a path outside the library is a file to copy in, or a folder when it has no dot.
let clipboard: string[] = [];
let nextCopyJob = 1;

const isFolderPath = (path: string) => !/\.[^\\/]+$/.test(path);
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
      const node = folder(state.nextFolderId++, name, 0, 0);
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

export const commands: Handlers = {
  copy_items: ({ itemIds }) => {
    clipboard = (itemIds as number[]).flatMap((id) => detail(id)?.path ?? []);
    return null;
  },
  clipboard_files: () => (clipboard.length > 0 ? carriedBy(clipboard) : null),
  count_carried: ({ paths }) => carriedBy(paths as string[]),
  paste_files: ({ folderId }) => copyIn(folderId as number, clipboard),
  drop_files: ({ folderId, paths }) => copyIn(folderId as number, paths as string[]),
  cancel_copy: () => false,
  copy_item_paths: () => null,
};
