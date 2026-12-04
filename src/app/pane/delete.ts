import type { Batch } from "../../ipc/bindings/Batch";
import type { Deleted } from "../../ipc/bindings/Deleted";
import type { GoneReport } from "../../ipc/bindings/GoneReport";
import type { TrashReport } from "../../ipc/bindings/TrashReport";
import { binlessItems, deleteForGood, trashItems } from "../../ipc/commands";
import { sayFailed } from "../failure";
import { libraryChanged } from "../library";
import { setNews } from "../navigation/foot-slot";
import {
  binRefusedDetail,
  binRefusedLine,
  deletedBannerLine,
  deletedFailed,
  deleteStoppedLine,
  forGoodKeptLine,
  forGoodLine,
  forGoodPartLine,
  reasonSentence,
} from "../undo/lines";
import { showReport } from "../undo/report-store";
import { afterAct } from "../undo/undo";
import { goingUntilEnd, jobEnded, once } from "./going";
import { moveOn, moveOnFrom } from "./move-on";
import { askNoBin } from "./no-bin";

/**
 * Deletes files: those on a drive with no Recycle Bin are asked about, once for them all, and the
 * rest go to the Recycle Bin at once. Nothing goes while a delete or a move is still sending one
 * of them. DECISIONS.md "A drive with no Recycle Bin".
 */
export async function deleteFiles(itemIds: number[]) {
  await once(itemIds, () => askOrSend(itemIds));
}

async function askOrSend(itemIds: number[]) {
  const back = document.activeElement;
  const drives = await binlessItems(itemIds).catch((error: unknown) => {
    sayFailed(deletedFailed(itemIds.length), error);
    return null;
  });
  if (!drives) return;
  const asked = new Set(drives.flatMap((drive) => drive.files.map((file) => file.id)));
  const rest = itemIds.filter((id) => !asked.has(id));
  const went = rest.length > 0 ? await sendToBin(rest, asked.size) : 0;
  if (asked.size === 0) return;
  askNoBin({
    drives,
    whole: itemIds.length,
    went,
    back: back instanceof HTMLElement ? back : null,
    onDelete: () =>
      void deleteFilesForGood(
        drives.flatMap((drive) => drive.files),
        drives.map((drive) => drive.drive),
      ),
  });
}

/**
 * Sends files to the Recycle Bin and says what happened: the line at the foot for what went and
 * for what the bin alone would not take, the banner over the grid for what else did not go. When
 * the pane was showing one of them, it moves on to the file that takes its tile's place. `asked`
 * counts the files of the same selection waiting on the question. How many went. More than a
 * delete sends at once go as a job, which says so when it ends, and the pane moves on as it
 * starts. DECISIONS.md "Undo".
 */
async function sendToBin(itemIds: number[], asked: number) {
  const pane = await moveOnFrom(itemIds);
  const done = await trashItems(itemIds).catch((error: unknown) => {
    sayFailed(deletedFailed(itemIds.length), error);
    return null;
  });
  if (!done) return 0;
  if (done.kind === "started") {
    void goingUntilEnd(done.jobId, itemIds);
    sending.set(done.jobId, asked);
    moveOn(pane, []);
    return 0;
  }
  const { batch, report } = done;
  settleTrashed(batch, report, asked);
  moveOn(pane, report.refused);
  await libraryChanged();
  return report.trashed;
}

// Deletes on the queue, by job, with how many of the same selection waited on the question.
const sending = new Map<number, number>();

function settleTrashed(batch: Batch | null, report: TrashReport, asked: number) {
  const binOnly =
    report.refused.length > 0 && report.refused.every((one) => one.reason.kind === "binRefused");
  if (binOnly) {
    const line = binRefusedLine(report.refused, report.trashed, asked);
    if (batch) afterAct(batch, 0, line);
    else setNews({ kind: "binRefused", line, detail: binRefusedDetail(report.refused.length) });
  } else if (batch) afterAct(batch, report.refused.length + asked);
  const whole = report.trashed + report.refused.length;
  const [first] = report.refused;
  showReport(
    first && !binOnly
      ? {
          sentence: deletedBannerLine(report.trashed, whole, whole === 1 ? first.name : undefined),
          rows: report.refused,
          retry: () => void deleteFiles(report.refused.map((one) => one.id)),
        }
      : null,
  );
}

/**
 * How a delete of files on the queue ended: as one inside the command does, or, cancelled, the
 * Line counting what went against what it was asked. One that stopped on its own says why.
 */
export async function afterTrashed(deleted: Extract<Deleted, { kind: "files" }>) {
  jobEnded(deleted.jobId);
  await libraryChanged();
  const asked = sending.get(deleted.jobId) ?? 0;
  sending.delete(deleted.jobId);
  const { batch, report, whole, stopped } = deleted;
  if (stopped) {
    const why = reasonSentence(stopped);
    if (batch) afterAct(batch, 0, `${deleteStoppedLine(batch, whole)} ${why}`);
    else setNews({ kind: "keyRefused", line: deletedFailed(whole), detail: why });
    return;
  }
  if (deleted.cancelled) {
    if (batch) afterAct(batch, 0, deleteStoppedLine(batch, whole));
    return;
  }
  settleTrashed(batch, report, asked);
}

/**
 * Deletes files on drives with no Recycle Bin outright, once asked, and says so at the foot with
 * no Undo; one that would not go stays where it was, and the foot names it. More than a delete
 * sends at once go as a job, which says so when it ends, and the pane moves on as it starts.
 */
async function deleteFilesForGood(
  files: readonly { id: number; name: string }[],
  drives: readonly string[],
) {
  const itemIds = files.map((file) => file.id);
  await once(itemIds, async () => {
    const pane = await moveOnFrom(itemIds);
    const done = await deleteForGood(itemIds).catch((error: unknown) => {
      sayFailed(deletedFailed(itemIds.length), error);
      return null;
    });
    if (!done) return;
    if (done.kind === "started") {
      void goingUntilEnd(done.jobId, itemIds);
      deletingForGood.set(done.jobId, drives);
      moveOn(pane, []);
      return;
    }
    const { report } = done;
    sayForGood(report, files.length, drives, files.length === 1 ? files[0]?.name : undefined);
    moveOn(pane, report.refused);
    await libraryChanged();
  });
}

// Permanent deletes on the queue, by job, with the drives their files were on.
const deletingForGood = new Map<number, readonly string[]>();

function sayForGood(report: GoneReport, whole: number, drives: readonly string[], one?: string) {
  const { deleted, refused } = report;
  if (refused.length > 0) setNews({ kind: "kept", line: forGoodKeptLine(refused, deleted, whole) });
  else if (deleted < whole) setNews({ kind: "said", line: forGoodPartLine(deleted, whole) });
  else setNews({ kind: "said", line: forGoodLine(deleted, drives, one) });
}

/**
 * How a permanent delete on the queue ended: as one inside the command does, counting what went
 * against what it was asked when it was cancelled or passed over files gone meanwhile. One that
 * stopped on its own says why.
 */
export async function afterForGood(gone: Extract<Deleted, { kind: "forGood" }>) {
  jobEnded(gone.jobId);
  await libraryChanged();
  const drives = deletingForGood.get(gone.jobId) ?? [];
  deletingForGood.delete(gone.jobId);
  const { report, whole, stopped } = gone;
  if (!stopped && report.deleted === 0 && report.refused.length === 0) return;
  if (stopped) {
    const line = report.deleted > 0 ? forGoodPartLine(report.deleted, whole) : deletedFailed(whole);
    setNews({ kind: "keyRefused", line, detail: reasonSentence(stopped) });
    return;
  }
  sayForGood(report, whole, drives);
}
