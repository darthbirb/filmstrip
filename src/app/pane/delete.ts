import type { AskedDrive } from "../../ipc/bindings/AskedDrive";
import type { Batch } from "../../ipc/bindings/Batch";
import type { Deleted } from "../../ipc/bindings/Deleted";
import type { GoneReport } from "../../ipc/bindings/GoneReport";
import type { TrashReport } from "../../ipc/bindings/TrashReport";
import { binlessItems, deleteForGood, trashItems } from "../../ipc/commands";
import { sayFailed } from "../failure";
import { libraryChanged } from "../library";
import { setNews } from "../navigation/foot-slot";
import {
  actLine,
  binRefusedDetail,
  binRefusedLine,
  deletedBannerLine,
  deletedFailed,
  deletePartLine,
  forGoodKeptLine,
  forGoodLine,
  forGoodPartLine,
  reasonSentence,
} from "../undo/lines";
import { type Report, showReport } from "../undo/report-store";
import { afterAct } from "../undo/undo";
import { goingUntilEnd, jobEnded, once } from "./going";
import { moveOn, moveOnFrom } from "./move-on";
import { askNoBin } from "./no-bin";

/**
 * Deletes files: those on a drive with no Recycle Bin are asked about, once for them all, and the
 * rest go to the Recycle Bin at once. Nothing goes while a delete or a move is still sending one
 * of them. Whether they were all sent. DECISIONS.md "A drive with no Recycle Bin".
 */
export async function deleteFiles(itemIds: number[]) {
  return (await once(itemIds, () => askOrSend(itemIds))) ?? false;
}

async function askOrSend(itemIds: number[]) {
  const back = document.activeElement;
  const drives = await binlessItems(itemIds).catch((error: unknown) => {
    sayFailed(deletedFailed(itemIds.length), error);
    return null;
  });
  if (!drives) return false;
  const asked = new Set(drives.flatMap((drive) => drive.files.map((file) => file.id)));
  const rest = itemIds.filter((id) => !asked.has(id));
  const went = rest.length > 0 ? await sendToBin(rest, asked.size) : 0;
  if (asked.size === 0) return went !== null;
  askNoBin({
    drives,
    whole: itemIds.length,
    went: went ?? 0,
    back: back instanceof HTMLElement ? back : null,
    onDelete: () =>
      void deleteFilesForGood(
        drives.flatMap((drive) => drive.files),
        drives.map(({ drive, on }) => ({ drive, on })),
      ),
  });
  return false;
}

/**
 * Sends files to the Recycle Bin and says what happened: the line at the foot for what went and
 * for what the bin alone would not take, the banner over the grid for what else did not go. When
 * the pane was showing one of them, it moves on to the file that takes its tile's place. `asked`
 * counts the files of the same selection waiting on the question. How many went, or null when they
 * could not be sent. More than a delete sends at once go as a job, which says so when it ends, and
 * the pane moves on as it starts. DECISIONS.md "Undo".
 */
async function sendToBin(itemIds: number[], asked: number) {
  const pane = await moveOnFrom(itemIds);
  const done = await trashItems(itemIds, asked).catch((error: unknown) => {
    sayFailed(deletedFailed(itemIds.length), error);
    return null;
  });
  if (!done) return null;
  if (done.kind === "started") {
    void goingUntilEnd(done.jobId, itemIds);
    moveOn(pane, []);
    return 0;
  }
  const { batch, report } = done;
  settleTrashed(batch, report, asked);
  moveOn(pane, report.refused);
  await libraryChanged();
  return report.trashed;
}

function settleTrashed(batch: Batch | null, report: TrashReport, asked: number, gone = 0) {
  const { trashed, refused } = report;
  const left = refused.length + asked;
  const binOnly = refused.length > 0 && refused.every((one) => one.reason.kind === "binRefused");
  if (binOnly) {
    const line = binRefusedLine(refused, trashed, asked, gone);
    if (batch) afterAct(batch, line);
    else setNews({ kind: "binRefused", line, detail: binRefusedDetail(refused.length) });
  } else if (gone > 0) {
    const line = deletePartLine(trashed, trashed + gone + left, gone, refused, left);
    if (batch) afterAct(batch, line);
    else if (refused.length === 0) setNews({ kind: "said", line });
  } else if (batch) afterAct(batch, actLine(batch, refused, left));
  showReport(binOnly ? null : stayedReport(report, trashed + gone + refused.length, gone));
}

/**
 * The files a delete to the Recycle Bin left, for the banner. Retry sends them again, but for one
 * that was another file, or on another drive, than Delete was chosen for.
 */
function stayedReport({ trashed, refused }: TrashReport, whole: number, gone: number) {
  const [first] = refused;
  if (!first) return null;
  const same = refused.filter(({ reason }) => !["changed", "otherDrive"].includes(reason.kind));
  const report: Report = {
    sentence: deletedBannerLine(trashed, whole, whole === 1 ? first.name : undefined, gone),
    rows: refused,
  };
  if (same.length > 0) report.retry = () => deleteFiles(same.map((one) => one.id));
  return report;
}

/**
 * How a delete of files on the queue ended: as one inside the command does, or, cancelled, the
 * Line counting what went against what it was asked, and the banner over the grid what stayed. One
 * that stopped on its own says why.
 */
export async function afterTrashed(deleted: Extract<Deleted, { kind: "files" }>) {
  jobEnded(deleted.jobId);
  await libraryChanged();
  const { batch, report, gone, whole, asked, cancelled, stopped } = deleted;
  if (!stopped && !cancelled) {
    settleTrashed(batch, report, asked, gone);
    return;
  }
  const some = report.trashed + gone > 0;
  const stayed = stayedReport(report, some ? whole : report.refused.length, gone);
  if (stayed) showReport(stayed);
  const line = deletePartLine(report.trashed, whole, gone);
  const why = stopped && reasonSentence(stopped);
  if (batch) afterAct(batch, why ? `${line} ${why}` : line);
  else if (why)
    setNews({ kind: "keyRefused", line: gone > 0 ? line : deletedFailed(whole), detail: why });
  else if (gone > 0) setNews({ kind: "said", line });
}

/**
 * Deletes files on drives with no Recycle Bin outright, once asked, and says so at the foot with
 * no Undo; one that would not go stays where it was, and the foot names it. More than a delete
 * sends at once go as a job, which says so when it ends, and the pane moves on as it starts.
 */
async function deleteFilesForGood(
  files: readonly { id: number; name: string }[],
  drives: readonly AskedDrive[],
) {
  const itemIds = files.map((file) => file.id);
  await once(itemIds, async () => {
    const pane = await moveOnFrom(itemIds);
    const done = await deleteForGood(itemIds, drives).catch((error: unknown) => {
      sayFailed(deletedFailed(itemIds.length), error);
      return null;
    });
    if (!done) return;
    if (done.kind === "started") {
      void goingUntilEnd(done.jobId, itemIds);
      moveOn(pane, []);
      return;
    }
    const { report } = done;
    const named = drives.map((asked) => asked.drive);
    sayForGood(report, 0, files.length, named, files.length === 1 ? files[0]?.name : undefined);
    moveOn(pane, report.refused);
    await libraryChanged();
  });
}

function sayForGood(
  report: GoneReport,
  gone: number,
  whole: number,
  drives: readonly string[],
  one?: string,
) {
  const { deleted, refused } = report;
  const elsewhere = refused.find((one) => one.reason.kind === "otherDrive");
  if (refused.length > 0)
    setNews({
      kind: "kept",
      line: forGoodKeptLine(refused, deleted, whole, gone),
      detail: elsewhere && reasonSentence(elsewhere.reason),
    });
  else if (deleted < whole) setNews({ kind: "said", line: forGoodPartLine(deleted, whole, gone) });
  else setNews({ kind: "said", line: forGoodLine(deleted, drives, one) });
}

/**
 * How a permanent delete on the queue ended: as one inside the command does, counting what went
 * against what it was asked when it was cancelled, and those no longer in the library when their
 * turn came. One that stopped on its own says why.
 */
export async function afterForGood(ended: Extract<Deleted, { kind: "forGood" }>) {
  jobEnded(ended.jobId);
  await libraryChanged();
  const { report, gone, whole, drives, stopped } = ended;
  const none = report.deleted === 0 && gone === 0;
  if (stopped) {
    const line = none ? deletedFailed(whole) : forGoodPartLine(report.deleted, whole, gone);
    setNews({ kind: "keyRefused", line, detail: reasonSentence(stopped) });
    return;
  }
  if (none && report.refused.length === 0) return;
  sayForGood(report, gone, whole, drives);
}
