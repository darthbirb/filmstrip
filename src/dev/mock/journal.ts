import { emit } from "@tauri-apps/api/event";
import type { Act } from "../../ipc/bindings/Act";
import type { Batch } from "../../ipc/bindings/Batch";
import type { Change } from "../../ipc/bindings/Change";
import type { FolderNode } from "../../ipc/bindings/FolderNode";
import type { ItemRow } from "../../ipc/bindings/ItemRow";
import type { Redid } from "../../ipc/bindings/Redid";
import type { Stayed } from "../../ipc/bindings/Stayed";
import type { Undid } from "../../ipc/bindings/Undid";
import type { Undoing } from "../../ipc/bindings/Undoing";
import type { UndoReport } from "../../ipc/bindings/UndoReport";
import type { AppError } from "../../ipc/commands";
import { movesAcross, undoFails } from "./controls";
import { MOVE_STEP_MS, sendProgress } from "./jobs";
import {
  attach,
  detach,
  FOLDERS,
  folderTaken,
  fromTrash,
  goneFromBin,
  type Handlers,
  ITEM_TAGS,
  ITEMS,
  invalid,
  placeName,
  putWords,
  recount,
  relocate,
  stayedFolder,
  stayedIn,
  toTrash,
  under,
  type Words,
  words,
} from "./library";
import {
  binless,
  binlessFolders,
  cancelMoves,
  moving,
  state,
  type Trashing,
  trashed,
} from "./state";

// A journal as the Rust one keeps it, small enough to read: each act is a batch of steps, and
// an undo takes the newest batch back.
export type Step =
  | { op: "move"; item: ItemRow; from: number }
  | { op: "trash"; item: ItemRow; from: number }
  | { op: "rename"; item: ItemRow; from: string; to: string }
  | { op: "createFolder"; node: FolderNode; parent: number }
  | { op: "renameFolder"; node: FolderNode; from: string; to: string }
  | { op: "moveFolder"; node: FolderNode; from: number; to: number }
  | { op: "deleteFolder"; node: FolderNode; parent: number }
  | { op: "restore"; item: ItemRow; left: number; to: number; went: Trashing }
  | { op: "tag"; value: string; items: ItemRow[] }
  /** Each file a tag came off, and where it stood among the file's own. */
  | { op: "untag"; value: string; items: { item: ItemRow; at: number }[] }
  /** An act on the tags screen, and the vocabulary as it was before it, to put back whole. */
  | { op: "retag"; change: Change; files: number; folders: number; before: Words }
  /** A file copied in from outside, and the folder the copy was made into. */
  | { op: "copy"; item: ItemRow; into: number }
  | { op: "copyFolder"; node: FolderNode; parent: number; into: number };
const journal: { batchId: string; steps: Step[] }[] = [];
let nextBatch = 1;

/**
 * What each undo took back, the last undone last, how to carry each step out again, and the folder
 * a file it moved back goes to again.
 */
export const undone: { batch: Batch; steps: Step[]; again: (() => void)[]; into: number }[] = [];

function describeBatch(batchId: string, steps: Step[]): Batch {
  const files = steps.reduce(
    (sum, step) =>
      sum +
      ("item" in step
        ? 1
        : "items" in step
          ? step.items.length
          : step.op === "moveFolder"
            ? under(step.node.id).length
            : step.op === "retag"
              ? step.files
              : 0),
    0,
  );
  const folders = steps.reduce(
    (sum, step) =>
      sum + ("item" in step || "items" in step ? 0 : step.op === "retag" ? step.folders : 1),
    0,
  );
  return { batchId, act: act(steps), files, folders };
}

function act(steps: Step[]): Act {
  const copies = steps.flatMap((step) =>
    step.op === "copy" || step.op === "copyFolder" ? [step] : [],
  );
  const [firstCopy] = copies;
  if (firstCopy) {
    const into = firstCopy.into;
    const tops = copies.flatMap((step) =>
      step.op === "copyFolder" && step.parent === into ? [step.node] : [],
    );
    const loose = copies.flatMap((step) =>
      step.op === "copy" && step.item.folderId === into ? [step.item] : [],
    );
    const [top] = tops;
    return {
      kind: "copy",
      to: placeName(into),
      one: tops.length === 0 && loose.length === 1 ? (loose[0]?.diskName ?? null) : null,
      folder: tops.length === 1 && loose.length === 0 && top ? top.title : null,
      folders: tops.length,
    };
  }
  const gone = steps.find((step) => step.op === "deleteFolder");
  if (gone) {
    const moved = steps.find((step) => step.op === "move" || step.op === "moveFolder");
    const into =
      moved?.op === "move"
        ? placeName(moved.item.folderId)
        : moved?.op === "moveFolder"
          ? placeName(moved.to)
          : null;
    return { kind: "deleteFolder", name: gone.node.title, parent: placeName(gone.parent), into };
  }
  const [first, ...rest] = steps;
  if (first?.op === "createFolder" && rest.length > 0) {
    const { node, parent } = first;
    return { kind: "fillFolder", name: node.title, parent: placeName(parent), filled: act(rest) };
  }
  if (first?.op === "retag") return { kind: "retag", change: first.change };
  if (first?.op === "tag") return { kind: "addTag", tag: first.value };
  if (first?.op === "untag") return { kind: "removeTag", tag: first.value };
  const restores = steps.filter((step) => step.op === "restore");
  if (restores.length > 0) {
    const homes = new Set(restores.map((step) => step.to));
    const [home] = homes;
    const one = steps.length === 1 && first?.op === "restore" ? first.item.diskName : null;
    return { kind: "restore", to: homes.size === 1 ? placeName(home ?? 0) : null, one };
  }
  if (first?.op === "createFolder")
    return { kind: "createFolder", name: first.node.title, parent: placeName(first.parent) };
  if (first?.op === "renameFolder") return { kind: "renameFolder", from: first.from, to: first.to };
  if (first?.op === "rename") return { kind: "renameFile", from: first.from, to: first.to };
  if (first?.op === "moveFolder" && steps.length === 1) {
    const { node, from, to } = first;
    return { kind: "moveFolder", name: node.title, from: placeName(from), to: placeName(to) };
  }
  const from = new Set(
    steps.map((step) =>
      step.op === "move" || step.op === "trash" || step.op === "moveFolder" ? step.from : 0,
    ),
  );
  const only = from.size === 1 ? placeName([...from][0] ?? 0) : null;
  const files = steps.flatMap((step) => ("item" in step ? [step.item] : []));
  const one = steps.length === 1 ? (files[0]?.diskName ?? null) : null;
  if (first?.op === "trash") return { kind: "delete", from: only, one };
  const to = steps.map((step) =>
    step.op === "move" ? step.item.folderId : step.op === "moveFolder" ? step.to : 0,
  )[0];
  return { kind: "move", from: only, to: placeName(to ?? 0), one };
}

export function record(steps: Step[]) {
  if (steps.length === 0) return null;
  undone.length = 0;
  const batchId = `mock-batch-${nextBatch++}`;
  journal.push({ batchId, steps });
  return describeBatch(batchId, steps);
}

function takeBack(at: number): UndoReport {
  const [{ batchId, steps }] = journal.splice(at, 1) as [{ batchId: string; steps: Step[] }];
  // Described before anything comes back, as the Rust journal is.
  const batch = describeBatch(batchId, steps);
  // What a redo has left to do where the folder made first stays.
  const [, ...putIn] = steps;
  const rest = putIn.length > 0 ? describeBatch(batchId, putIn) : batch;
  let stays = false;
  const stayed: Stayed[] = [];
  const back: Step[] = [];
  const again: (() => void)[] = [];
  let into = 0;
  const came = (step: Step, redo: () => void) => {
    back.unshift(step);
    again.unshift(redo);
  };
  for (const step of [...steps].reverse()) {
    switch (step.op) {
      case "move": {
        const to = step.item.folderId;
        into = to;
        relocate(step.item, step.from);
        came(step, () => relocate(step.item, to));
        break;
      }
      case "trash": {
        const gone = goneFromBin(step.item);
        if (gone) stayed.push(gone);
        else {
          fromTrash(step.item, step.from);
          came(step, () => toTrash(step.item));
        }
        break;
      }
      case "rename":
        step.item.diskName = step.from;
        came(step, () => {
          step.item.diskName = step.to;
        });
        break;
      case "createFolder": {
        const held = [...(FOLDERS[step.node.id] ?? []), ...(ITEMS[step.node.id] ?? [])];
        const [other] = held;
        if (other) {
          const name = "title" in other ? other.title : other.diskName;
          const reason = { kind: "holds" as const, name, more: held.length - 1 };
          stayed.push(stayedFolder(step.node, step.parent, reason));
          stays = true;
          came(step, () => undefined);
          break;
        }
        detach(step.node);
        came(step, () => attach(step.node, step.parent));
        break;
      }
      case "renameFolder":
        step.node.title = step.from;
        came(step, () => {
          step.node.title = step.to;
        });
        break;
      case "moveFolder":
        detach(step.node);
        attach(step.node, step.from);
        came(step, () => {
          detach(step.node);
          attach(step.node, step.to);
        });
        break;
      case "deleteFolder":
        attach(step.node, step.parent);
        came(step, () => detach(step.node));
        break;
      case "restore": {
        const drive = binlessFolders.get(step.item.folderId);
        if (drive) {
          stayed.push(stayedIn(step.item, { kind: "noBin", drive }));
          break;
        }
        toTrash(step.item);
        step.item.folderId = step.left;
        trashed.set(step.item.id, step.went);
        came(step, () => fromTrash(step.item, step.to));
        break;
      }
      case "tag":
        for (const item of step.items) {
          const own = ITEM_TAGS.get(item.id) ?? [];
          ITEM_TAGS.set(
            item.id,
            own.filter((value) => value !== step.value),
          );
        }
        came(step, () => {
          for (const item of step.items) {
            const own = ITEM_TAGS.get(item.id) ?? [];
            if (!own.includes(step.value)) ITEM_TAGS.set(item.id, [...own, step.value]);
          }
        });
        break;
      case "untag":
        for (const { item, at } of step.items) {
          const own = [...(ITEM_TAGS.get(item.id) ?? [])];
          if (!own.includes(step.value)) own.splice(at, 0, step.value);
          ITEM_TAGS.set(item.id, own);
        }
        came(step, () => {
          for (const { item } of step.items) {
            const own = ITEM_TAGS.get(item.id) ?? [];
            ITEM_TAGS.set(
              item.id,
              own.filter((value) => value !== step.value),
            );
          }
        });
        break;
      case "retag": {
        const after = words();
        putWords(step.before);
        came(step, () => putWords(after));
        break;
      }
      case "copy": {
        const drive = binless.get(step.item.id);
        if (drive) stayed.push(stayedIn(step.item, { kind: "noBin", drive }));
        else {
          toTrash(step.item);
          came(step, () => fromTrash(step.item, step.item.folderId));
        }
        break;
      }
      case "copyFolder":
        detach(step.node);
        came(step, () => attach(step.node, step.parent));
        break;
    }
  }
  const files = stayed.filter((row) => row.kind === "file").length;
  const filesBack = batch.files - files;
  if (back.length > 0) {
    const left = stays ? rest : batch;
    undone.push({ batch: { ...left, files: filesBack }, steps: back, again, into });
  }
  const foldersBack = batch.folders - (stayed.length - files);
  return { batch, filesBack, foldersBack, stayed, stopped: false };
}

/** Carries out again what an undo took back, journalled again as the newest act. */
function carryOutAgain(at: number): UndoReport {
  const [make] = undone[at]?.steps ?? [];
  if (make?.op === "createFolder" && folderTaken(make.parent, make.node.title, make.node)) {
    const { node, parent } = make;
    const place = placeName(parent);
    const reason = { kind: "nameTaken" as const, place, name: node.title, folder: true };
    const { batch } = undone[at] as (typeof undone)[number];
    const stayed = [stayedFolder(node, parent, reason)];
    return { batch, filesBack: 0, foldersBack: 0, stayed, stopped: false };
  }
  const [{ batch, steps, again }] = undone.splice(at, 1) as [(typeof undone)[number]];
  const went = state.redoStopsAfter ?? steps.length;
  const stays = state.redoStopsAfter === null ? 0 : state.redoStays;
  for (const step of again.slice(stays, went)) step();
  recount();
  journal.push({ batchId: batch.batchId, steps: steps.slice(stays, went) });
  if (went < steps.length) {
    const stayed = steps
      .slice(0, stays)
      .flatMap((step) => ("item" in step ? [stayedIn(step.item, { kind: "inUse" })] : []));
    const filesBack = steps.slice(stays, went).filter((step) => "item" in step).length;
    return { batch, filesBack, foldersBack: 0, stayed, stopped: true };
  }
  return { batch, filesBack: batch.files, foldersBack: batch.folders, stayed: [], stopped: false };
}

/** Takes an emptied file out of every act, so an undo passes over it. */
export function dropFromJournal(item: ItemRow) {
  for (const batch of journal) {
    const held = batch.steps.some((step) => "item" in step && step.item === item);
    batch.steps = batch.steps.flatMap((step): Step[] => {
      if ("item" in step) return step.item === item ? [] : [step];
      if (step.op === "tag") {
        const items = step.items.filter((one) => one !== item);
        return items.length > 0 ? [{ ...step, items }] : [];
      }
      if (step.op === "untag") {
        const items = step.items.filter((one) => one.item !== item);
        return items.length > 0 ? [{ ...step, items }] : [];
      }
      return [step];
    });
    if (held && batch.steps.every((step) => step.op === "deleteFolder")) batch.steps = [];
  }
  for (let at = journal.length - 1; at >= 0; at--) {
    if (journal[at]?.steps.length === 0) journal.splice(at, 1);
  }
}

const diskFull = () => Promise.reject<AppError>({ kind: "io", reason: { kind: "diskFull" } });

/** An undo, which under `?across` moves files back between drives as a job with its line. */
function undoNow(at: number): Undoing {
  const one = journal[at];
  if (movesAcross() && one?.steps.some((step) => step.op === "move")) return startUndoJob(at);
  return { kind: "done", report: takeBack(at) };
}

/**
 * An undo moving files back, a file a step, ending as the Rust job ends: what came back, or,
 * cancelled, nothing, the act still for Ctrl+Z.
 */
function startUndoJob(at: number): Undoing {
  const [entry] = journal.splice(at, 1) as [(typeof journal)[number]];
  const batch = describeBatch(entry.batchId, entry.steps);
  const jobId = state.nextMoveJob++;
  const moves = entry.steps.filter((step) => step.op === "move");
  const whole = moves.length;
  const files = batch.act.kind === "fillFolder" ? batch.act.filled : batch.act;
  const to = files.kind === "move" ? (files.from ?? "") : "";
  const folderId = moves[0]?.from ?? 0;
  moving.set(jobId, { jobId, folderId, to, done: 0, whole, back: true, redo: false });
  const ended = (cancelled: boolean) => {
    moving.delete(jobId);
    cancelMoves.delete(jobId);
    journal.push(entry);
    sendProgress();
    const report: UndoReport = cancelled
      ? { batch, filesBack: 0, foldersBack: 0, stayed: [], stopped: false }
      : takeBack(journal.length - 1);
    const undid: Undid = { jobId, report, cancelled, stopped: null, redo: !cancelled };
    void emit("undo-done", undid);
  };
  const step = () => {
    const line = moving.get(jobId);
    if (!line) return;
    if (line.done >= whole) return ended(false);
    moving.set(jobId, { ...line, done: line.done + 1 });
    sendProgress();
    setTimeout(step, MOVE_STEP_MS);
  };
  setTimeout(() => {
    sendProgress();
    setTimeout(step, MOVE_STEP_MS);
  });
  cancelMoves.set(jobId, () => ended(true));
  const itemIds = entry.steps.flatMap((one) => (one.op === "move" ? [one.item.id] : []));
  return { kind: "started", jobId, itemIds };
}

/** A redo, which under `?across` moves files between drives again as a job with its line. */
function redoNow(at: number): Undoing {
  const one = undone[at];
  if (movesAcross() && one?.steps.some((step) => step.op === "move")) return startRedoJob(at);
  return { kind: "done", report: carryOutAgain(at) };
}

/**
 * A redo moving files again, a file a step, ending as the Rust job ends: what went, or,
 * cancelled, nothing, the act still for Ctrl+Y.
 */
function startRedoJob(at: number): Undoing {
  const [entry] = undone.splice(at, 1) as [(typeof undone)[number]];
  const { batch } = entry;
  const jobId = state.nextMoveJob++;
  const whole = entry.steps.filter((step) => step.op === "move").length;
  const files = batch.act.kind === "fillFolder" ? batch.act.filled : batch.act;
  const to = files.kind === "move" ? files.to : "";
  const folderId = entry.into;
  moving.set(jobId, { jobId, folderId, to, done: 0, whole, back: false, redo: true });
  const ended = (cancelled: boolean) => {
    moving.delete(jobId);
    cancelMoves.delete(jobId);
    const kept = Math.min(at, undone.length);
    undone.splice(kept, 0, entry);
    sendProgress();
    const report: UndoReport = cancelled
      ? { batch, filesBack: 0, foldersBack: 0, stayed: [], stopped: false }
      : carryOutAgain(kept);
    const redid: Redid = { jobId, report, cancelled, stopped: null, redo: cancelled };
    void emit("redo-done", redid);
  };
  const step = () => {
    const line = moving.get(jobId);
    if (!line) return;
    if (line.done >= whole) return ended(false);
    moving.set(jobId, { ...line, done: line.done + 1 });
    sendProgress();
    setTimeout(step, MOVE_STEP_MS);
  };
  setTimeout(() => {
    sendProgress();
    setTimeout(step, MOVE_STEP_MS);
  });
  cancelMoves.set(jobId, () => ended(true));
  const itemIds = entry.steps.flatMap((one) => (one.op === "move" ? [one.item.id] : []));
  return { kind: "started", jobId, itemIds };
}

export const commands: Handlers = {
  undo_last: () => {
    if (journal.length === 0) return null;
    return undoFails() ? diskFull() : undoNow(journal.length - 1);
  },
  undo_batch: ({ batchId }) => {
    const at = journal.findIndex((batch) => batch.batchId === batchId);
    if (at < 0) return invalid();
    return undoFails() ? diskFull() : undoNow(at);
  },
  can_undo: ({ batchId }) => journal.some((batch) => batch.batchId === batchId),
  redo_last: () => {
    if (undone.length === 0) return null;
    return state.redoFailing ? diskFull() : redoNow(undone.length - 1);
  },
  redo_batch: ({ batchId }) => {
    const at = undone.findIndex((one) => one.batch.batchId === batchId);
    if (at < 0) return invalid();
    return state.redoFailing ? diskFull() : redoNow(at);
  },
  can_redo: ({ batchId }) => undone.some((one) => one.batch.batchId === batchId),
  act_to_redo: ({ batchId }) => {
    const one = batchId ? undone.find((it) => it.batch.batchId === batchId) : undone.at(-1);
    return one?.batch ?? null;
  },
  act_to_undo: ({ batchId }) => {
    if (state.lookupFailing) return diskFull();
    const one = batchId ? journal.find((batch) => batch.batchId === batchId) : journal.at(-1);
    return one ? describeBatch(one.batchId, one.steps) : null;
  },
};
