import { listen } from "@tauri-apps/api/event";
import { useEffect } from "react";

import type { Batch } from "../../ipc/bindings/Batch";
import type { Redid } from "../../ipc/bindings/Redid";
import type { Stayed } from "../../ipc/bindings/Stayed";
import type { Undid } from "../../ipc/bindings/Undid";
import type { Undoing } from "../../ipc/bindings/Undoing";
import type { UndoReport } from "../../ipc/bindings/UndoReport";
import {
  actToRedo,
  actToUndo,
  canRedo,
  canUndo,
  redoBatch,
  redoLast,
  undoBatch,
  undoLast,
} from "../../ipc/commands";
import { unasked } from "../failure";
import { libraryChanged } from "../library";
import { getNews, sayOnce, setNews } from "../navigation/foot-slot";
import { goingUntilEnd, jobEnded } from "../pane/going";
import {
  actLine,
  keptItsFolder,
  letGo,
  notRemade,
  redoBannerLine,
  redoCancelledLine,
  redoFailedLine,
  redoStopped,
  redoStoppedLine,
  undoBannerLine,
  undoCancelledLine,
  undoFailedLine,
  undoneLine,
} from "./lines";
import { showReport } from "./report-store";

// What follows an act, and the way back from it. DECISIONS.md "Undo".

/** After an act: its line at the foot with Undo, the newest news there. */
export function afterAct(batch: Batch, line = actLine(batch)) {
  setNews({ kind: "done", line, batchId: batch.batchId });
}

/** Takes Undo off the foot's line once its act has left the journal, keeping what it did. */
export async function settleLine() {
  const shown = getNews();
  if (shown?.kind !== "done") return;
  const held = await canUndo(shown.batchId).catch(() => true);
  if (!held && getNews() === shown) setNews({ kind: "said", line: shown.line });
}

/** Takes Redo off the foot's line once a newer act has dropped what it would carry out again. */
export async function settleRedo() {
  const shown = getNews();
  if (shown?.kind !== "undone" || !shown.batchId) return;
  const held = await canRedo(shown.batchId).catch(() => true);
  if (!held && getNews() === shown) setNews({ kind: "said", line: shown.line });
}

let undoing = false;
let redoing = false;

/**
 * Takes back one batch, or the newest when none is named, and says what came back. What was gone
 * from the Recycle Bin or the index is listed until the banner goes, and only what is still there
 * is tried again. Whether it was sent.
 */
export async function undo(batchId?: string, earlier: readonly Stayed[] = []) {
  if (undoing || redoing) return false;
  undoing = true;
  try {
    let undone: Undoing | null;
    try {
      undone = batchId ? await undoBatch(batchId) : await undoLast();
    } catch (error) {
      await failed(batchId, error);
      return false;
    }
    if (!undone) {
      sayNothing();
      return false;
    }
    // Moving files back between drives is a job, whose line at the foot takes the act's place.
    if (undone.kind === "started") {
      setNews(null);
      void goingUntilEnd(undone.jobId, undone.itemIds);
      return true;
    }
    await libraryChanged();
    answer(undone.report, earlier);
    return true;
  } finally {
    undoing = false;
  }
}

/**
 * What came back: the line with Redo, or the banner for what stayed, but for a folder the act made
 * that is no longer empty, which the line names. A cancelled undo counts what came back against its
 * act, and says nothing when nothing did; one a newer act overtook has no Redo.
 */
function answer(report: UndoReport, earlier: readonly Stayed[], cancelled = false, redo = true) {
  const left = report.stayed.filter((row) => !letGo(row));
  const gone = [...earlier, ...report.stayed.filter(letGo)];
  if (left.length + gone.length === 0 || (keptItsFolder(report) && gone.length === 0)) {
    if (cancelled && report.filesBack + report.foldersBack === 0) return;
    const line = cancelled ? undoCancelledLine(report) : undoneLine(report);
    const { batchId } = report.batch;
    setNews(redo ? { kind: "undone", line, batchId } : { kind: "said", line });
    return;
  }
  // The banner is the answer to an undo that came back in part; the foot says nothing.
  setNews(null);
  const again = report.batch.batchId;
  showReport({
    sentence: undoBannerLine(report),
    rows: [...left, ...gone],
    retry: left.length > 0 ? () => undo(again, gone) : undefined,
  });
}

/**
 * How an undo moving files back between drives ended: as an undo inside the command does, or,
 * cancelled, counting what came back with Redo, the rest still for Ctrl+Z. One that stopped on its
 * own fails as an undo does, its Undo kept. Its files are free once its end is heard.
 * DECISIONS.md "Background work".
 */
export async function afterUndid({ jobId, report, cancelled, stopped, redo }: Undid) {
  jobEnded(jobId);
  await libraryChanged();
  if (stopped) {
    await failed(report.batch.batchId, { reason: stopped });
    return;
  }
  answer(report, [], cancelled, redo);
}

/** Hears how each undo on the queue ended. */
export async function watchUndos() {
  await listen<Undid>("undo-done", ({ payload }) => void afterUndid(payload)).catch(unasked);
}

/**
 * An undo that failed names its act and why, and keeps its Undo; one whose act is already taken
 * back had nothing left to undo. What came back before it failed is drawn.
 */
async function failed(batchId: string | undefined, error: unknown) {
  await libraryChanged();
  let batch: Batch | null;
  try {
    batch = await actToUndo(batchId ?? null);
  } catch {
    setNews({ kind: "undoFailed", line: undoFailedLine(null, error), batchId });
    return;
  }
  if (!batch) {
    sayNothing();
    return;
  }
  setNews({ kind: "undoFailed", line: undoFailedLine(batch, error), batchId: batch.batchId });
}

/** "Nothing to undo." answers a key, not an act, so it goes at the next key or click. */
function sayNothing(redo = false) {
  sayOnce({ kind: "nothing", redo });
}

/**
 * Carries out again what an undo took back, the batch named or the last undone, and says so as
 * the act did, with its Undo. What could not go again is in the banner, with Retry unless a newer
 * act stopped the redo and so dropped what was left of it. Whether it was sent.
 */
export async function redo(batchId?: string, earlier: readonly Stayed[] = []) {
  if (redoing || undoing) return false;
  redoing = true;
  try {
    let redone: Undoing | null;
    try {
      redone = batchId ? await redoBatch(batchId) : await redoLast();
    } catch (error) {
      await redoFailed(batchId, error);
      return false;
    }
    if (!redone) {
      sayNothing(true);
      return false;
    }
    // Moving files between drives again is a job, whose line at the foot takes the undo's place.
    if (redone.kind === "started") {
      setNews(null);
      void goingUntilEnd(redone.jobId, redone.itemIds);
      return true;
    }
    await libraryChanged();
    answerRedo(redone.report, earlier);
    return true;
  } finally {
    redoing = false;
  }
}

/**
 * What went again: the act's line with Undo, or the banner for what stayed. A cancelled redo
 * counts what went against what it held, and says nothing when nothing did; a redo on the queue a
 * newer act stopped before anything went says so, where a key's says there was nothing to redo.
 */
function answerRedo(
  report: UndoReport,
  earlier: readonly Stayed[],
  ending: "asked" | "ended" | "cancelled" = "asked",
) {
  const left = report.stayed.filter((row) => !letGo(row));
  const gone = [...earlier, ...report.stayed.filter(letGo)];
  const went = report.filesBack + report.foldersBack > 0;
  if (left.length + gone.length === 0) {
    if (ending === "cancelled") {
      if (went) afterAct(report.batch, redoCancelledLine(report));
    } else if (!report.stopped) afterAct(report.batch);
    else if (went) afterAct(report.batch, redoStoppedLine(report));
    else if (ending === "ended") setNews({ kind: "said", line: redoStopped });
    else sayNothing(true);
    return;
  }
  setNews(null);
  const again = report.batch.batchId;
  showReport({
    sentence: redoBannerLine(report),
    rows: [...left, ...gone],
    // Where it is to be made, there is no folder yet to be still anywhere.
    heading: notRemade(report) ? "Not Made" : undefined,
    retry: left.length > 0 && !report.stopped ? () => redo(again, gone) : undefined,
  });
}

/**
 * How a redo moving files between drives ended: as a redo inside the command does, or, cancelled,
 * counting what went with Undo, the rest still for Ctrl+Y. One that stopped on its own fails as a
 * redo does, its Redo kept while the redo holds any of the act. Its files are free once its end is
 * heard. DECISIONS.md "Background work".
 */
export async function afterRedid({ jobId, report, cancelled, stopped, redo }: Redid) {
  jobEnded(jobId);
  await libraryChanged();
  if (stopped) {
    const line = redoFailedLine(report.batch, { reason: stopped });
    const { batchId } = report.batch;
    setNews(redo ? { kind: "redoFailed", line, batchId } : { kind: "said", line });
    return;
  }
  answerRedo(report, [], cancelled ? "cancelled" : "ended");
}

/** Hears how each redo on the queue ended. */
export async function watchRedos() {
  await listen<Redid>("redo-done", ({ payload }) => void afterRedid(payload)).catch(unasked);
}

async function redoFailed(batchId: string | undefined, error: unknown) {
  await libraryChanged();
  let batch: Batch | null;
  try {
    batch = await actToRedo(batchId ?? null);
  } catch {
    setNews({ kind: "redoFailed", line: redoFailedLine(null, error), batchId });
    return;
  }
  if (!batch) {
    sayNothing(true);
    return;
  }
  setNews({ kind: "redoFailed", line: redoFailedLine(batch, error), batchId: batch.batchId });
}

/** Which of the two a key is: Ctrl+Z, or Ctrl+Y and Ctrl+Shift+Z. */
export function undoKeyOf(
  event: Pick<KeyboardEvent, "ctrlKey" | "altKey" | "metaKey" | "shiftKey" | "key">,
) {
  if (!event.ctrlKey || event.altKey || event.metaKey) return null;
  const key = event.key.toLowerCase();
  if (key === "y" && !event.shiftKey) return "redo";
  if (key === "z") return event.shiftKey ? "redo" : "undo";
  return null;
}

/**
 * Ctrl+Z takes back the newest act, and Ctrl+Y or Ctrl+Shift+Z carries out again what it took
 * back, wherever the focus is but in a field or over Settings.
 */
export function useUndoKey() {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const key = undoKeyOf(event);
      if (key === null || event.defaultPrevented) return;
      // A field keeps its own undo, and Settings sits over the window with the keyboard.
      if (inField(event.target) || document.querySelector("dialog[open]")) return;
      event.preventDefault();
      void (key === "undo" ? undo() : redo());
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
}

/** Whether a key belongs to a field, which keeps its own undo and paste. */
export function inField(target: EventTarget | null) {
  return (
    target instanceof HTMLElement &&
    (target.isContentEditable || target.matches("input, textarea, select"))
  );
}
