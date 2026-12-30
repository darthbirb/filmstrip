import { emit } from "@tauri-apps/api/event";
import type { AskedDrive } from "../../ipc/bindings/AskedDrive";
import type { AskedFolder } from "../../ipc/bindings/AskedFolder";
import type { BinlessDrive } from "../../ipc/bindings/BinlessDrive";
import type { Contents } from "../../ipc/bindings/Contents";
import type { Counted } from "../../ipc/bindings/Counted";
import type { Deleted } from "../../ipc/bindings/Deleted";
import type { Deleting } from "../../ipc/bindings/Deleting";
import type { Emptied } from "../../ipc/bindings/Emptied";
import type { GoneReport } from "../../ipc/bindings/GoneReport";
import type { ItemRow } from "../../ipc/bindings/ItemRow";
import type { ItemsGone } from "../../ipc/bindings/ItemsGone";
import type { ItemsTrashed } from "../../ipc/bindings/ItemsTrashed";
import type { Looked } from "../../ipc/bindings/Looked";
import type { Reason } from "../../ipc/bindings/Reason";
import type { Stayed } from "../../ipc/bindings/Stayed";
import type { ToDelete } from "../../ipc/bindings/ToDelete";
import type { ToEmpty } from "../../ipc/bindings/ToEmpty";
import type { Trashed } from "../../ipc/bindings/Trashed";
import type { AppError } from "../../ipc/commands";
import { sendProgress } from "./jobs";
import { dropFromJournal, record, type Step, undone } from "./journal";
import {
  attach,
  detach,
  everyItem,
  FOLDERS,
  folderTaken,
  fromTrash,
  goneFromBin,
  type Handlers,
  ITEMS,
  invalid,
  live,
  liveFolder,
  notIndexed,
  placeName,
  recount,
  relocate,
  retireGone,
  SOURCES,
  stayedFolder,
  stayedIn,
  TRASH,
  taken,
  toTrash,
  under,
} from "./library";
import { binless, deleting, emptiedOutside, heldOpen, state, trashed, undeletable } from "./state";

/** The one drive everything here is on, by its serial, under a source. */
const ON = { 1: ["1a2b3c4d"] };

/** Which of these files are on drives with no Recycle Bin, under each drive. */
function binlessAmong(rows: readonly ItemRow[]): BinlessDrive[] {
  const drives: BinlessDrive[] = [];
  for (const item of rows) {
    const drive = binless.get(item.id);
    if (!drive) continue;
    const file = { id: item.id, name: item.diskName, bytes: item.sizeBytes };
    const held = drives.find((one) => one.drive === drive);
    if (held) held.files.push(file);
    else drives.push({ drive, on: ON, files: [file] });
  }
  return drives;
}

/** Deletes a file outright, as a walk would then find it gone: nothing keeps it. */
function deleteOutright(item: ItemRow) {
  undone.length = 0;
  ITEMS[item.folderId] = (ITEMS[item.folderId] ?? []).filter((other) => other !== item);
  binless.delete(item.id);
  state.goneForGood.push(item);
  recount();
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

// More files than a delete sends at once make it a job, as on the Rust side.
const AT_ONCE = 10;
let nextDeleteJob = 9000;
const cancelDeletes = new Map<number, () => void>();
const DELETE_STEP_MS = 300;

/** Permanently deletes the files counted still in the Trash, one at a time, as the Rust job does. */
function emptyTrash(counted: readonly Counted[]): number {
  undone.length = 0;
  const emptied: Emptied = { deleted: 0, bytes: 0, gone: 0, kept: 0, stayed: [] };
  const jobId = nextDeleteJob++;
  deleting.set(jobId, { jobId, kind: "empty", name: "", done: 0, whole: counted.length });
  setTimeout(sendProgress);
  let at = 0;
  const step = () => {
    const one = counted[at];
    if (!one) {
      deleting.delete(jobId);
      sendProgress();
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
        state.goneForGood.push(item);
        emptied.deleted += 1;
        emptied.bytes += item.sizeBytes;
      }
    }
    at += 1;
    const line = deleting.get(jobId);
    if (line) deleting.set(jobId, { ...line, done: at });
    sendProgress();
    setTimeout(step, EMPTY_STEP_MS);
  };
  setTimeout(step, EMPTY_STEP_MS);
  return jobId;
}

/** One file sent to the Recycle Bin, or refused as the bin or its drive would. */
function trashOne(item: ItemRow, steps: Step[], refused: Stayed[]) {
  const drive = binless.get(item.id);
  if (drive) {
    refused.push(stayedIn(item, { kind: "noBin", drive }));
    return;
  }
  if (state.binRefuses.has(item.id)) {
    refused.push(stayedIn(item, { kind: "binRefused" }));
    return;
  }
  steps.push({ op: "trash", item, from: item.folderId });
  toTrash(item);
}

/** A folder holding these files, as its delete is asked about it. */
const askedAbout = (held: readonly ItemRow[]): AskedFolder => ({
  made: 0,
  on: ON,
  files: held.map((item) => ({
    uuid: item.uuid,
    seen: { size: item.sizeBytes, mtime: item.mtime, dir: null },
  })),
});

/** What a folder's delete left, the files in a subfolder that stayed among them. */
const leftBy = (refused: readonly Stayed[]) =>
  askedAbout(
    refused.flatMap((row) =>
      row.kind === "folder" ? under(row.id) : everyItem().filter((item) => item.id === row.id),
    ),
  );

/**
 * A delete on the queue, a file asked for a step, cancelled after the file in hand. `each` is
 * handed nothing but its id for one no longer there when its turn comes.
 */
function startDeleteJob(
  kind: Deleting["kind"],
  name: string,
  asked: readonly number[],
  each: (item: ItemRow | undefined, id: number) => void,
  ended: (jobId: number, cancelled: boolean) => Deleted,
) {
  const jobId = nextDeleteJob++;
  deleting.set(jobId, { jobId, kind, name, done: 0, whole: asked.length });
  const end = (cancelled: boolean) => {
    deleting.delete(jobId);
    cancelDeletes.delete(jobId);
    sendProgress();
    void emit("delete-done", ended(jobId, cancelled));
  };
  const step = () => {
    const line = deleting.get(jobId);
    if (!line) return;
    const id = asked[line.done];
    if (id === undefined) return end(false);
    each(
      everyItem().find((one) => one.id === id),
      id,
    );
    deleting.set(jobId, { ...line, done: line.done + 1 });
    sendProgress();
    setTimeout(step, DELETE_STEP_MS);
  };
  setTimeout(() => {
    sendProgress();
    setTimeout(step, DELETE_STEP_MS);
  });
  cancelDeletes.set(jobId, () => end(true));
  return jobId;
}

/** Files taken out of the Trash into a folder, or back where they were, and those that stayed. */
export function restoreInto(wanted: readonly number[], folderId: number | null) {
  const steps: Step[] = [];
  const refused: Stayed[] = [];
  for (const item of (ITEMS[TRASH] ?? []).filter((one) => wanted.includes(one.id))) {
    const to = folderId ?? item.folderId;
    const gone = goneFromBin(item, to);
    if (gone) {
      refused.push(gone);
      continue;
    }
    const went = trashed.get(item.id);
    const at = { kind: "trash" as const };
    const stayed = (reason: Reason) =>
      refused.push({ kind: "file", id: item.id, name: item.diskName, at, reason });
    if (!went || !liveFolder(to)) {
      stayed({ kind: "folderGone", name: went?.folders.at(-1)?.title ?? "" });
    } else if (state.staysPut.has(item.diskName)) {
      stayed({ kind: "inUse" });
    } else if (taken(to, item.diskName, item)) {
      const place = placeName(to);
      stayed({ kind: "nameTaken", place, name: item.diskName, folder: false });
    } else {
      steps.push({ op: "restore", item, left: item.folderId, to, went });
      fromTrash(item, to);
    }
  }
  return { steps, refused };
}

export const commands: Handlers = {
  trash_items: ({ itemIds, asked }): ItemsTrashed => {
    const steps: Step[] = [];
    const refused: Stayed[] = [];
    const ids = itemIds as number[];
    if (ids.length > AT_ONCE) {
      let gone = 0;
      const jobId = startDeleteJob(
        "files",
        "",
        ids,
        (item, id) => {
          if (item) trashOne(item, steps, refused);
          else if (!trashed.has(id)) gone += 1;
        },
        (jobId, cancelled): Deleted => ({
          kind: "files",
          jobId,
          batch: record(steps),
          report: { trashed: steps.length, refused },
          gone,
          whole: ids.length,
          asked: asked as number,
          cancelled,
          stopped: null,
        }),
      );
      return { kind: "started", jobId };
    }
    for (const item of everyItem().filter((one) => ids.includes(one.id)))
      trashOne(item, steps, refused);
    return { kind: "done", batch: record(steps), report: { trashed: steps.length, refused } };
  },
  binless_items: ({ itemIds }) =>
    binlessAmong((itemIds as number[]).flatMap((id) => everyItem().filter((one) => one.id === id))),
  delete_for_good: ({ itemIds, drives }): ItemsGone => {
    const report: GoneReport = { deleted: 0, refused: [] };
    const ids = itemIds as number[];
    let gone = 0;
    const each = (item: ItemRow) => {
      if (!binless.has(item.id) || undeletable.has(item.id)) {
        report.refused.push(stayedIn(item, { kind: "inUse" }));
        return;
      }
      deleteOutright(item);
      report.deleted += 1;
    };
    if (ids.length > AT_ONCE) {
      const jobId = startDeleteJob(
        "forGood",
        "",
        ids,
        (item) => {
          if (item) each(item);
          else gone += 1;
        },
        (jobId, cancelled): Deleted => ({
          kind: "forGood",
          jobId,
          report,
          gone,
          whole: ids.length,
          drives: (drives as AskedDrive[]).map((asked) => asked.drive),
          cancelled,
          stopped: null,
        }),
      );
      return { kind: "started", jobId };
    }
    for (const item of everyItem().filter((one) => ids.includes(one.id))) each(item);
    return { kind: "done", report };
  },
  look_in_bin: () => lookInBin(),
  trash_to_empty: () => toEmpty(),
  empty_trash: ({ counted }) => emptyTrash(counted as Counted[]),
  restore_items: ({ itemIds, folderId }) => {
    const { steps, refused } = restoreInto(itemIds as number[], folderId as number | null);
    return { batch: record(steps), report: { restored: steps.length, refused } };
  },
  folder_file_count: ({ folderId }) => under(folderId as number).length,
  folder_to_delete: ({ folderId }) => {
    if (!live(folderId as number)) return notIndexed();
    const held = under(folderId as number);
    const found: ToDelete = { asked: askedAbout(held), binless: binlessAmong(held) };
    return found;
  },
  // Everything under the folder goes where `contents` says, then the folder, as the Rust side does.
  delete_folder: ({ folderId, contents, asked }) => {
    const found = live(folderId as number);
    if (!found) return notIndexed();
    const { node, parent } = found;
    const held = under(node.id);
    const how = contents as Contents | null;
    const known = (asked as AskedFolder | null)?.files;
    if (known && held.some((item) => !known.some((one) => one.uuid === item.uuid))) {
      return { kind: "unasked" };
    }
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
    /** Takes the folder once it is empty, or says why it would not go. */
    const takeAway = (): Reason | null => {
      if (refused.length > 0) return null;
      if (heldOpen.has(node.id)) return { kind: "inUse" };
      detach(node);
      if (outright === 0 || steps.length > 0) steps.push({ op: "deleteFolder", node, parent });
      else state.foldersGoneForGood.push({ node, parent });
      return null;
    };
    if (held.length > AT_ONCE && (how?.kind === "trash" || how?.kind === "permanently")) {
      const ids = held.map((item) => item.id);
      let gone = 0;
      const each = (item: ItemRow | undefined) => {
        if (item) sendOne(item);
        else gone += 1;
      };
      const jobId = startDeleteJob("folder", node.title, ids, each, (jobId, cancelled) => {
        const stopped = cancelled ? null : takeAway();
        return {
          kind: "folder",
          jobId,
          folderId: node.id,
          name: node.title,
          contents: how,
          batch: record(steps),
          report: {
            deleted: !cancelled && !stopped && refused.length === 0,
            refused,
            outright,
            left: leftBy(refused),
          },
          gone,
          whole: held.length,
          cancelled,
          stopped,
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
    const stopped = takeAway();
    if (stopped && steps.length + outright === 0) {
      return Promise.reject<AppError>({ kind: "io", reason: stopped });
    }
    const deleted = !stopped && refused.length === 0;
    return {
      kind: "done",
      batch: record(steps),
      report: { deleted, refused, outright, left: leftBy(refused) },
      stopped,
    };
  },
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
  cancel_delete: ({ jobId }) => {
    const cancel = cancelDeletes.get(jobId as number);
    if (!cancel) return false;
    cancel();
    return true;
  },
};
