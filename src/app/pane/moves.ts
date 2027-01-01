import { listen } from "@tauri-apps/api/event";

import type { Batch } from "../../ipc/bindings/Batch";
import type { Filled } from "../../ipc/bindings/Filled";
import type { FolderEntry } from "../../ipc/bindings/FolderEntry";
import type { Moved } from "../../ipc/bindings/Moved";
import type { Reason } from "../../ipc/bindings/Reason";
import type { Stayed } from "../../ipc/bindings/Stayed";
import {
  type AppError,
  createFolder,
  fillNewFolder,
  folderDetail,
  moveFolder,
  moveItems,
  setDestinationKey,
} from "../../ipc/commands";
import { sayFailed, unasked } from "../failure";
import { libraryChanged } from "../library";
import { setNews } from "../navigation/foot-slot";
import { getIndex } from "../navigation/index-store";
import type { Place } from "../place";
import { getPreferences, RECENT, updatePreferences } from "../preferences";
import {
  actLine,
  createdFailed,
  movedBannerLine,
  movedFailed,
  moveStoppedLine,
  reasonSentence,
} from "../undo/lines";
import { showReport } from "../undo/report-store";
import { afterAct } from "../undo/undo";
import { goingUntilEnd, jobEnded, once } from "./going";
import { type MoveOn, moveOn, moveOnFrom, moveOnLanded, stillListed } from "./move-on";
import { sayRestored } from "./restore";

/** A folder to move, with everything in it. */
export type MovingFolder = { id: number; name: string };

/** Where a move goes: a folder, named as navigation names it. */
type Into = Pick<FolderEntry, "id" | "title">;

/**
 * Moves the files and says what happened: the line at the foot for what went, the banner over
 * the grid for what did not; and hands back the report. When the pane's file leaves its place
 * the pane moves on, as after a delete. A move between drives is a job, which says so when it
 * ends, and hands back only that it started. Nothing goes while a delete or a move is still
 * sending one of them. DECISIONS.md "Undo".
 */
export async function moveFiles(itemIds: number[], to: Into) {
  return once(itemIds, () => moveNow(itemIds, to));
}

/** A banner's Retry: whether the files were sent again. */
const moveAgain = async (itemIds: number[], to: Into) => (await moveFiles(itemIds, to)) !== null;

async function moveNow(itemIds: number[], to: Into) {
  const pane = await moveOnFrom(itemIds);
  const moved = await moveItems(itemIds, to.id).catch((error: unknown) => {
    sayFailed(movedFailed(itemIds.length, to.title), error);
    return null;
  });
  if (!moved) return null;
  remember(to);
  if (moved.kind === "started") {
    await movedAhead(pane, moved.jobId, itemIds, to);
    return "started" as const;
  }
  const { batch, report } = moved;
  if (batch) afterAct(batch, actLine(batch, report.refused));
  const whole = report.moved + report.refused.length;
  const [first] = report.refused;
  showReport(
    first
      ? {
          sentence: movedBannerLine(
            report.moved,
            whole,
            to.title,
            whole === 1 ? first.name : undefined,
          ),
          rows: report.refused,
          heading: "Not Moved",
          retry: () =>
            moveAgain(
              report.refused.map((one) => one.id),
              to,
            ),
        }
      : null,
  );
  await moveOnOut(pane);
  await libraryChanged();
  return report;
}

/** The pane moves on as a move between drives starts, where its file is sure to leave its place. */
async function movedAhead(pane: MoveOn, jobId: number, itemIds: readonly number[], to: Into) {
  const stays = pane.next === pane.shown;
  const lands = !stays && pane.origin?.kind === "search";
  void goingUntilEnd(jobId, itemIds, lands ? () => void moveOnLanded(pane) : undefined);
  if (!stays && !lands && (await leavesAhead(pane.origin, to))) moveOn(pane, []);
}

/**
 * The pane moves on once its file has left the place it was shown in: one the place still lists
 * keeps it, as a search still finding it, the Sorting Box holding it or a file already where it
 * was sent does. DECISIONS.md "The pane".
 */
async function moveOnOut(pane: MoveOn) {
  if (pane.next !== pane.shown && !(await stillListed(pane))) moveOn(pane, []);
}

/**
 * Whether a move between drives takes the file out of its place, judged as it starts: out of a
 * folder always, out of the Sorting Box unless into a sorting source.
 */
async function leavesAhead(origin: Place | null, to: Into) {
  if (origin?.kind !== "sorting") return true;
  const into = await folderDetail(to.id).catch(unasked);
  return getIndex().sources?.find((one) => one.id === into?.sourceId)?.kind !== "sorting";
}

/**
 * Moves a folder with everything in it. One that cannot go is the move's banner, with the folder
 * as its one row; one that went takes you with it if you were in it. Whether it was sent.
 * DECISIONS.md "Undo".
 */
export async function moveFolderTo(
  folder: MovingFolder,
  to: Into,
  from: { folderId: number; path: string[] },
) {
  try {
    const batch = await moveFolder(folder.id, to.id);
    remember(to);
    if (batch) afterAct(batch);
    showReport(null);
  } catch (error) {
    const { kind, reason } = (error ?? {}) as Partial<AppError>;
    if (kind !== "refused" || !reason) {
      sayFailed(`Could not move ${folder.name} to ${to.title}.`, error);
      return false;
    }
    const at = { kind: "folder" as const, ...from };
    showReport({
      sentence: movedBannerLine(0, 1, to.title, folder.name),
      rows: [{ kind: "folder", id: folder.id, name: folder.name, at, reason }],
      heading: "Not Moved",
      retry: () => moveFolderTo(folder, to, from),
    });
  }
  await libraryChanged();
  return true;
}

/**
 * How a move of files between drives ended: the Line with Undo for what went, and the banner for
 * what stayed, with Retry. One that stopped on its own says why at the foot. DECISIONS.md "Undo".
 */
export async function afterMoved(moved: Moved) {
  jobEnded(moved.jobId);
  await libraryChanged();
  sayMoved(moved);
}

/** What files sent to a folder came to. Trying again makes the folder again where it was taken away. */
function sayMoved(moved: Omit<Moved, "jobId">) {
  const { batch, refused, whole, to, stopped, unmade } = moved;
  const into = { id: moved.folderId, title: to };
  const [only] = refused;
  if (only) {
    const went = batch?.files ?? 0;
    const one = went === 0 && refused.length === 1;
    showReport({
      sentence: movedBannerLine(went, whole, to, one ? only.name : undefined),
      rows: refused,
      heading: "Not Moved",
      retry: () => {
        const ids = refused.map((row) => row.id);
        if (!unmade) return moveAgain(ids, into);
        const { parentId, parent, title } = unmade;
        return sendAgain(
          { itemIds: ids },
          { parent: { id: parentId, title: parent }, name: title },
        );
      },
    });
  }
  if (stopped) {
    const why = reasonSentence(stopped);
    if (batch) afterAct(batch, stoppedLine(batch, whole, to, stopped));
    else if (only) setNews({ kind: "keyRefused", line: why });
    else setNews({ kind: "keyRefused", line: `${movedBannerLine(0, whole, to)}.`, detail: why });
    return;
  }
  // With nothing moved, the banner turns the line round and the foot says nothing.
  if (!batch) return;
  if (moved.cancelled) afterAct(batch, moveStoppedLine(batch, whole, to));
  else afterAct(batch, actLine(batch, refused));
}

/** The line of an act something stopped before its last file: what went, then why. */
const stoppedLine = (batch: Batch, whole: number, to: string, why: Reason) =>
  `${moveStoppedLine(batch, whole, to)} ${reasonSentence(why)}`;

/** Hears how each move between drives ended. */
export async function watchMoves() {
  await listen<Moved>("move-done", ({ payload }) => void afterMoved(payload)).catch(unasked);
}

/** The picker's Recent: the newest place first, files and folders alike. */
function remember(to: Pick<FolderEntry, "id">) {
  const recent = getPreferences().recent ?? [];
  updatePreferences({ recent: [to.id, ...recent.filter((id) => id !== to.id)].slice(0, RECENT) });
}

/** What goes into a folder made for it, or is given it: a destination key's digit. */
export type Sent =
  | { itemIds: number[] }
  | { folder: MovingFolder }
  | { restoring: number[]; earlier?: readonly Stayed[] }
  | { binding: string };

/** A folder that is not there yet: its name, and the folder it is to be in. */
export type NewFolder = { parent: Into; name: string };

/**
 * Makes a folder and puts what was sent in it, as one act with one line and one undo; a key is
 * given the folder made. `made` runs once the folder is there and before anything is said. Whether it
 * was sent; one that could not be made throws, with nothing moved.
 * DECISIONS.md "A new folder while moving".
 */
export async function sendToNew(
  sent: Sent,
  at: NewFolder,
  made: () => void = () => undefined,
): Promise<boolean> {
  if ("itemIds" in sent) {
    const went = await once(sent.itemIds, async () => {
      await filesToNew(sent.itemIds, at, made);
      return true;
    });
    // Another act has them, and says what they came to.
    if (!went) made();
    return went ?? false;
  }
  if ("binding" in sent) await keyToNew(sent.binding, at, made);
  else if ("folder" in sent) await folderToNew(sent.folder, at, made);
  else await restoredToNew(sent.restoring, at, made, sent.earlier);
  return true;
}

/** A banner's Retry, whose folder was taken away again: with no field to say it, the foot says why not. */
const sendAgain = (sent: Sent, at: NewFolder) =>
  sendToNew(sent, at).catch((error: unknown) => {
    sayFailed(createdFailed(at.name, at.parent.title), error);
    return false;
  });

/** The folder an act made, when it still stands: named, and at the head of Recent. */
function stands(filled: Filled, { name }: NewFolder): Into | null {
  if (filled.folderId === null) return null;
  const to = { id: filled.folderId, title: name };
  remember(to);
  return to;
}

async function filesToNew(itemIds: number[], at: NewFolder, made: () => void) {
  const pane = await moveOnFrom(itemIds);
  const filled = await fillNewFolder(at.parent.id, at.name, { kind: "files", itemIds });
  made();
  const to = stands(filled, at);
  if (filled.kind === "started") {
    if (to) await movedAhead(pane, filled.jobId, itemIds, to);
    return;
  }
  const { batch, refused, stopped } = filled;
  showReport(null);
  sayMoved({
    folderId: to?.id ?? 0,
    to: at.name,
    batch,
    unmade: to ? null : { parentId: at.parent.id, parent: at.parent.title, title: at.name },
    whole: itemIds.length,
    refused,
    cancelled: false,
    stopped,
  });
  await moveOnOut(pane);
  await libraryChanged();
}

async function folderToNew(folder: MovingFolder, at: NewFolder, made: () => void) {
  const filled = await fillNewFolder(at.parent.id, at.name, {
    kind: "folder",
    folderId: folder.id,
  });
  made();
  const to = stands(filled, at);
  const { batch, refused, stopped } = doneIn(filled);
  if (batch) afterAct(batch, stopped ? stoppedLine(batch, 0, at.name, stopped) : undefined);
  const [stayed] = refused;
  const from = stayed?.at.kind === "folder" ? stayed.at : null;
  showReport(
    stayed
      ? {
          sentence: movedBannerLine(0, 1, at.name, folder.name),
          rows: refused,
          heading: "Not Moved",
          retry: () => (to && from ? moveFolderTo(folder, to, from) : sendAgain({ folder }, at)),
        }
      : null,
  );
  await libraryChanged();
}

async function restoredToNew(
  itemIds: number[],
  at: NewFolder,
  made: () => void,
  earlier: readonly Stayed[] = [],
) {
  const pane = await moveOnFrom(itemIds);
  const filled = await fillNewFolder(at.parent.id, at.name, { kind: "trashed", itemIds });
  made();
  const to = stands(filled, at);
  const { batch, refused, stopped } = doneIn(filled);
  const done = { batch, report: { restored: batch?.files ?? 0, refused } };
  const again = (ids: number[], gone: readonly Stayed[]) =>
    sendAgain({ restoring: ids, earlier: gone }, at);
  await sayRestored(pane, done, to ?? { id: 0, title: at.name }, earlier, to ? undefined : again);
  if (batch && stopped) afterAct(batch, stoppedLine(batch, itemIds.length, at.name, stopped));
}

/** Only files start a job; what else fills a folder is done as the command answers. */
const doneIn = (filled: Filled) =>
  filled.kind === "done" ? filled : { batch: null, refused: [], stopped: null };

/** Giving a folder a key is no act of its own, so the line and the undo are the new folder's. */
async function keyToNew(digit: string, { parent, name }: NewFolder, made: () => void) {
  const { folderId, batch } = await createFolder(parent.id, name);
  made();
  remember({ id: folderId });
  try {
    await setDestinationKey(digit, folderId);
    afterAct(batch);
  } catch (error) {
    sayFailed(`${actLine(batch)} Could not give it key ${digit}.`, error);
  }
  await libraryChanged();
}
