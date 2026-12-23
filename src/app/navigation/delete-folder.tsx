import { useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";

import type { Batch } from "../../ipc/bindings/Batch";
import type { BinlessDrive } from "../../ipc/bindings/BinlessDrive";
import type { Contents } from "../../ipc/bindings/Contents";
import type { Deleted } from "../../ipc/bindings/Deleted";
import type { DeleteReport } from "../../ipc/bindings/DeleteReport";
import type { LeftFolder } from "../../ipc/bindings/LeftFolder";
import type { Reason } from "../../ipc/bindings/Reason";
import type { SourceSummary } from "../../ipc/bindings/SourceSummary";
import {
  type AppError,
  binlessUnder,
  deleteFolder,
  folderDetail,
  folderFileCount,
} from "../../ipc/commands";
import { Question } from "../../ui/Question";
import { sayFailed, unasked } from "../failure";
import { libraryChanged } from "../library";
import { dropPaneFolder, getPaneFolder, whenShownInPane } from "../pane/pane-store";
import { getPreferences, updatePreferences } from "../preferences";
import { SORTING_BOX, sortingDetail } from "../sorting-box";
import {
  folderCancelledLine,
  folderDeletedLine,
  folderKeptBanner,
  folderKeptLine,
  folderNoBinDetail,
  folderStayedBanner,
  folderStayedLine,
  holdsLine,
  reasonSentence,
} from "../undo/lines";
import { getReport, showReport } from "../undo/report-store";
import { afterAct } from "../undo/undo";
import { setNews } from "./foot-slot";
import { getIndex, useIndex } from "./index-store";

/** A folder about to be deleted. */
export type Doomed = { id: number; name: string };

// The one question a folder's delete asks, drawn above the grid. DECISIONS.md "Right-click menus".
let asking: {
  folder: Doomed;
  held: number;
  back: HTMLElement | null;
  /** Drives with no Recycle Bin its files are on, which deleting them would empty permanently. */
  binless: BinlessDrive[];
} | null = null;
const listeners = new Set<() => void>();

function ask(next: typeof asking) {
  asking = next;
  for (const listener of listeners) listener();
}

/** The sorting sources a folder's files can move to, in the order Settings lists them. */
export function sortingSources(sources: readonly SourceSummary[] | null) {
  return (sources ?? []).filter((source) => source.kind === "sorting" && source.reachable);
}

/**
 * Says why a folder could not be deleted: one no longer in the index as its banner `named` it, for
 * its id can be another folder's by then.
 */
const failing =
  (folder: Doomed, named = folder) =>
  (error: unknown) => {
    const gone = (error as Partial<AppError> | null)?.reason?.kind === "notIndexed";
    sayFailed(`Could not delete ${(gone ? named : folder).name}.`, error);
    return null;
  };

/**
 * Deletes a folder: an empty one at once, one with files into the default sorting source when
 * there is one, and otherwise after asking where its files go. The banner that is up goes first;
 * asked `again` by a banner's Retry, it stays under the question.
 */
export async function deleteFolderAsking(
  folder: Doomed,
  sources: readonly SourceSummary[],
  again = false,
) {
  const held = await folderFileCount(folder.id).catch(failing(folder));
  if (held === null) return;
  if (!again) showReport(null);
  if (held === 0) return settle(folder, null, 0);
  const into = getPreferences().deleteInto;
  if (sortingSources(sources).some((source) => source.id === into) && into !== undefined) {
    return settle(folder, { kind: "moveTo", sourceId: into }, held);
  }
  const focused = document.activeElement;
  const binless = await binlessUnder(folder.id).catch(failing(folder));
  if (binless === null) return;
  ask({ folder, held, back: focused instanceof HTMLElement ? focused : null, binless });
}

/** Puts away the banner an earlier delete of this folder left, and never another action's. */
function putAwayBanner(folder: Doomed) {
  if (getReport()?.folderId === folder.id) showReport(null);
}

/**
 * Sends the folder where its files were told to go, and says what happened: the line at the foot
 * for what went, the banner over the grid for a folder that stayed. One that went, or stopped
 * part-way, has the line alone, and puts away the folder's own banner. One holding more files than a
 * delete sends at once is a job, which says so when it ends. DECISIONS.md "Undo". Retry passes what
 * the delete before `left`, and is told `unasked` when the folder holds another file.
 */
async function settle(
  folder: Doomed,
  contents: Contents | null,
  held: number,
  kept: { named: Doomed; left: LeftFolder } | null = null,
): Promise<"unasked" | undefined> {
  const inPane = await showsInPane(folder.id);
  const before = getReport();
  const done = await deleteFolder(folder.id, contents, kept?.left ?? null).catch(
    failing(folder, kept?.named),
  );
  if (!done) return;
  if (done.kind === "unasked") return "unasked";
  if (done.kind === "started") {
    deleting.set(done.jobId, { folderId: folder.id, inPane: Promise.resolve(inPane) });
    watchPane();
    // Its end can be heard before this answer, its own banner already up.
    if (getReport() === before) putAwayBanner(folder);
    return;
  }
  if (done.stopped) {
    cutShort(folder.name, contents, held, done.batch, done.report, 0, done.stopped);
    putAwayBanner(folder);
  } else settled(folder, contents, held, inPane, done.batch, done.report, 0);
  // Not awaited: the banner's Retry is ignored until this returns, and a slow drive holds the read.
  void libraryChanged();
}

// The folders a Retry is in hand for, by id.
const retrying = new Set<number>();

/**
 * Retry on a folder its delete kept, which can have been renamed since: it goes on while the folder
 * holds only files that delete `left`, and otherwise asks the folder's question again. Another
 * Retry before that is ignored. DECISIONS.md "Right-click menus".
 */
async function tryAgain(named: Doomed, contents: Contents | null, left: LeftFolder) {
  if (retrying.has(named.id)) return;
  retrying.add(named.id);
  let folder = named;
  try {
    if (asking?.folder.id === named.id) ask(null);
    const detail = await folderDetail(named.id);
    folder = { ...named, name: detail?.path.at(-1)?.title ?? named.name };
    const held = await folderFileCount(named.id);
    if ((await settle(folder, contents, held, { named, left })) === "unasked") {
      await deleteFolderAsking(folder, getIndex().sources ?? [], true);
    }
  } catch (error) {
    failing(folder, named)(error);
  } finally {
    retrying.delete(named.id);
  }
}

// Folders being deleted on the queue, by job, with the folder the pane last showed in them.
const deleting = new Map<number, { folderId: number; inPane: Promise<number | null> }>();
let unwatchPane: (() => void) | null = null;

function watchPane() {
  unwatchPane ??= whenShownInPane(() => {
    for (const job of deleting.values()) {
      const was = job.inPane;
      const now = showsInPane(job.folderId);
      job.inPane = Promise.all([was, now]).then(([before, shown]) => shown ?? before);
    }
  });
}

function settled(
  folder: Doomed,
  contents: Contents | null,
  held: number,
  inPane: number | null,
  batch: Batch | null,
  report: DeleteReport,
  gone: number,
) {
  if (report.deleted && inPane !== null) dropPaneFolder((shown) => shown.folderId === inPane);
  const into = contents?.kind === "moveTo" ? SORTING_BOX : null;
  const forGood = contents?.kind === "permanently";
  const binned = batch?.files ?? 0;
  const { outright } = report;
  const retry = () => void tryAgain(folder, contents, report.left);
  if (report.deleted) {
    const line =
      outright > 0 || gone > 0
        ? folderDeletedLine(folder.name, binned, outright, held, gone)
        : undefined;
    if (batch) afterAct(batch, 0, line);
    else if (line) setNews({ kind: "said", line });
    putAwayBanner(folder);
  } else if (forGood) {
    const line = folderKeptLine(folder.name, binned, outright, held, gone);
    if (line && batch) afterAct(batch, 0, line);
    else if (line) setNews({ kind: "said", line });
    showReport({
      sentence: folderKeptBanner(folder.name, binned, outright, held, gone),
      rows: report.refused,
      retry,
      folderId: folder.id,
    });
  } else {
    const carried = batch?.files ?? 0;
    if (batch) afterAct(batch, 0, folderStayedLine(folder.name, carried, held, into, gone));
    showReport({
      sentence: folderStayedBanner(folder.name, carried, held, into, gone),
      rows: report.refused,
      retry,
      folderId: folder.id,
    });
  }
}

/**
 * What the foot says of a folder's delete that was cancelled, or stopped on its own, on the queue or
 * inside the command: what went, with its Undo, that the folder stays, and why it `stopped`. No
 * banner: the folder is still in the tree to delete again. DECISIONS.md "Right-click menus".
 */
function cutShort(
  name: string,
  contents: Contents | null,
  held: number,
  batch: Batch | null,
  { outright }: DeleteReport,
  gone: number,
  stopped: Reason | null,
) {
  const into = contents?.kind === "moveTo" ? SORTING_BOX : null;
  const stays = stopped?.kind !== "notIndexed";
  const line = folderCancelledLine(name, batch?.files ?? 0, outright, held, gone, stays, into);
  const why = stopped ? reasonSentence(stopped) : null;
  if (batch) afterAct(batch, 0, [line, why].filter((part) => part !== null).join(" "));
  else if (why)
    setNews({ kind: "keyRefused", line: line ?? `Could not delete ${name}.`, detail: why });
  else if (line) setNews({ kind: "said", line });
}

/** How a folder's delete on the queue ended: as one inside the command does, or cut short. */
export async function afterFolderDeleted(deleted: Extract<Deleted, { kind: "folder" }>) {
  const job = deleting.get(deleted.jobId);
  deleting.delete(deleted.jobId);
  if (deleting.size === 0) {
    unwatchPane?.();
    unwatchPane = null;
  }
  const inPane = job ? await job.inPane : null;
  await libraryChanged();
  const { batch, contents, report, gone, whole, name, stopped } = deleted;
  if (stopped || deleted.cancelled) {
    cutShort(name, contents, whole, batch, report, gone, stopped);
    return;
  }
  settled({ id: deleted.folderId, name }, contents, whole, inPane, batch, report, gone);
}

/** The folder the pane shows, when it is this one or inside it. */
async function showsInPane(folderId: number) {
  const shown = getPaneFolder();
  if (!shown) return null;
  if (shown.folderId === folderId) return shown.folderId;
  const detail = await folderDetail(shown.folderId).catch(unasked);
  return detail?.path.some((crumb) => crumb.id === folderId) ? shown.folderId : null;
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** The question, while one is asked. */
export function DeleteQuestion() {
  const shown = useSyncExternalStore(subscribe, () => asking);
  return shown ? <Asked key={shown.folder.id} {...shown} /> : null;
}

function Asked({ folder, held, back, binless }: NonNullable<typeof asking>) {
  const { sources } = useIndex();
  const [always, setAlways] = useState(false);
  const every = sources ?? [];
  const sorting = sortingSources(every);
  const focusBack = useRef(back);

  // Answered or put away, the keyboard goes back to the row it was asked from.
  useLayoutEffect(
    () => () => {
      queueMicrotask(() => {
        const lost = !document.activeElement || document.activeElement === document.body;
        if (lost) focusBack.current?.focus();
      });
    },
    [],
  );

  const answer = (contents: Contents) => {
    if (always && contents.kind === "moveTo") updatePreferences({ deleteInto: contents.sourceId });
    ask(null);
    putAwayBanner(folder);
    void settle(folder, contents, held);
  };

  const asked = binless.flatMap((drive) => drive.files);
  const bytes = asked.reduce((sum, file) => sum + file.bytes, 0);
  const forGood = asked.length > 0;

  return (
    <Question
      sentence={holdsLine(folder.name, held)}
      detail={
        forGood
          ? folderNoBinDetail(
              binless.map((drive) => drive.drive),
              asked.length,
              held,
              bytes,
            )
          : undefined
      }
      choices={sorting.map((source) => ({
        id: String(source.id),
        label: `Move Files to ${SORTING_BOX}`,
        short: SORTING_BOX,
        detail: sortingDetail(source, every),
        onChoose: () => answer({ kind: "moveTo", sourceId: source.id }),
      }))}
      choiceGlyph="sortingBox"
      fold="Move Files to…"
      last={
        forGood
          ? {
              label: "Delete Files Permanently",
              onChoose: () => answer({ kind: "permanently" }),
            }
          : { label: "Delete Files Too", onChoose: () => answer({ kind: "trash" }) }
      }
      box={
        sorting.length > 0
          ? { label: "Always Move to the One I Choose", checked: always, onChange: setAlways }
          : undefined
      }
      guarded={forGood}
      onDismiss={() => ask(null)}
    />
  );
}

/** Puts the question away, for tests. */
export function resetDeleteQuestion() {
  ask(null);
}
