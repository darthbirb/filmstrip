import { useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";

import type { AskedFolder } from "../../ipc/bindings/AskedFolder";
import type { Batch } from "../../ipc/bindings/Batch";
import type { BinlessDrive } from "../../ipc/bindings/BinlessDrive";
import type { Contents } from "../../ipc/bindings/Contents";
import type { Deleted } from "../../ipc/bindings/Deleted";
import type { DeleteReport } from "../../ipc/bindings/DeleteReport";
import type { Reason } from "../../ipc/bindings/Reason";
import type { SourceSummary } from "../../ipc/bindings/SourceSummary";
import {
  type AppError,
  deleteFolder,
  folderDetail,
  folderFileCount,
  folderToDelete,
} from "../../ipc/commands";
import { Question } from "../../ui/Question";
import { sayFailed, unasked } from "../failure";
import { libraryChanged } from "../library";
import { setFullScreen } from "../pane/full-screen";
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
  stayedInside,
} from "../undo/lines";
import { getReport, type Report, showReport } from "../undo/report-store";
import { afterAct } from "../undo/undo";
import { setNews } from "./foot-slot";
import { getIndex, useIndex } from "./index-store";

/** A folder about to be deleted. */
export type Doomed = { id: number; name: string };

// The one question a folder's delete asks, drawn above the grid. DECISIONS.md "Right-click menus".
let asking: {
  folder: Doomed;
  /** Each file it holds: the count in the question, and all that its answer covers. */
  asked: AskedFolder;
  back: HTMLElement | null;
  /** Drives with no Recycle Bin its files are on, which deleting them would empty permanently. */
  binless: BinlessDrive[];
} | null = null;
const listeners = new Set<() => void>();

function ask(next: typeof asking) {
  // As the other question over the grid does. DECISIONS.md "A drive with no Recycle Bin".
  if (next) setFullScreen(false);
  asking = next;
  for (const listener of listeners) listener();
}

/** Once the question that is up has been answered or put away. */
const answered = () =>
  new Promise<void>((resolve) => {
    const stop = subscribe(() => {
      if (asking) return;
      stop();
      resolve();
    });
  });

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

// The folders a Delete, an answer or a Retry is in hand for, by id.
const inHand = new Set<number>();

/** Does one thing at a time to a folder: until `work` is done, another is ignored. */
async function takeInHand(folder: Doomed, work: () => Promise<void>) {
  if (inHand.has(folder.id)) return;
  inHand.add(folder.id);
  try {
    await work();
  } finally {
    inHand.delete(folder.id);
  }
}

/**
 * Deletes a folder: into the default sorting source when there is one, an empty one at once, and
 * otherwise after asking where its files go. The banner that is up goes, and another folder's
 * question at once; one whose own question is up or being read is left as it is.
 */
export async function deleteFolderAsking(folder: Doomed, sources: readonly SourceSummary[]) {
  const banner = getReport();
  if (asking?.folder.id === folder.id) return;
  if (asking) ask(null);
  await takeInHand(folder, () => deleteOrAsk(folder, sources, { banner }));
}

/**
 * What Delete does, or, asked `again` by Retry or an answer that no longer covers all the folder
 * holds, what it does then. `banner` is the one that was up at Delete: any other stays.
 */
async function deleteOrAsk(
  folder: Doomed,
  sources: readonly SourceSummary[],
  { again = false, banner = null }: { again?: boolean; banner?: Report | null },
) {
  const putAwayOld = () => {
    if (banner && getReport() === banner) showReport(null);
  };
  for (;;) {
    const into = getPreferences().deleteInto;
    if (sortingSources(sources).some((source) => source.id === into) && into !== undefined) {
      const held = await folderFileCount(folder.id).catch(failing(folder));
      if (held === null) return;
      putAwayOld();
      await settle(folder, { kind: "moveTo", sourceId: into }, held);
      return;
    }
    const found = await folderToDelete(folder.id, again).catch(failing(folder));
    if (found === null) return;
    putAwayOld();
    if (found.asked.files.length === 0) {
      // Tried once more with no list, which Rust refuses if a file is there again: never a loop.
      if (again) await settle(folder, null, 0);
      else await goOn(folder, null, found.asked);
      return;
    }
    if (!asking) {
      const focused = document.activeElement;
      ask({ folder, back: focused instanceof HTMLElement ? focused : null, ...found });
      return;
    }
    // Never in another question's place, whose answer a click could be on its way to.
    await answered();
  }
}

/** Puts away the banner an earlier delete of this folder left, and never another action's. */
function putAwayBanner(folder: Doomed) {
  if (getReport()?.folderId === folder.id) showReport(null);
}

/**
 * Sends the folder where its files were told to go, and says what happened: the line at the foot
 * for what went, the banner over the grid for a folder that stayed. One that went, or stopped
 * part-way, has the line alone, and puts away the folder's own banner. One holding more files than a
 * delete sends at once is a job, which says so when it ends. DECISIONS.md "Undo". `before` is what
 * was asked about and the name it had then: `unasked` when the folder holds another file.
 */
async function settle(
  folder: Doomed,
  contents: Contents | null,
  held: number,
  before: { named: Doomed; asked: AskedFolder } | null = null,
): Promise<"unasked" | undefined> {
  const inPane = await showsInPane(folder.id);
  const banner = getReport();
  const done = await deleteFolder(folder.id, contents, before?.asked ?? null).catch(
    failing(folder, before?.named),
  );
  if (!done) return;
  if (done.kind === "unasked") return "unasked";
  if (done.kind === "started") {
    deleting.set(done.jobId, { folderId: folder.id, inPane: Promise.resolve(inPane) });
    watchPane();
    // Its end can be heard before this answer, its own banner already up.
    if (getReport() === banner) putAwayBanner(folder);
    return;
  }
  if (done.stopped) {
    cutShort(folder.name, contents, held, done.batch, done.report, 0, done.stopped);
    putAwayBanner(folder);
  } else settled(folder, contents, held, inPane, done.batch, done.report, 0);
  // Not awaited: the banner's Retry is ignored until this returns, and a slow drive holds the read.
  void libraryChanged();
}

/**
 * Deletes a folder as its question was answered, or as Retry does: it goes on while the folder,
 * which can have been renamed since, holds only files `asked` about, and otherwise asks its question
 * again. DECISIONS.md "Right-click menus".
 */
async function goOn(named: Doomed, contents: Contents | null, asked: AskedFolder) {
  let folder = named;
  try {
    const detail = await folderDetail(named.id);
    folder = { ...named, name: detail?.path.at(-1)?.title ?? named.name };
    const held = await folderFileCount(named.id);
    if ((await settle(folder, contents, held, { named, asked })) === "unasked") {
      await deleteOrAsk(folder, getIndex().sources ?? [], { again: true });
    }
  } catch (error) {
    failing(folder, named)(error);
  }
}

/** Retry on a folder its delete kept, by what it `left`. A question that is up goes, as at Delete. */
function tryAgain(folder: Doomed, contents: Contents | null, left: AskedFolder) {
  if (asking) ask(null);
  return takeInHand(folder, () => goOn(folder, contents, left));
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
  // The delete puts its banner away itself.
  const retry = () => tryAgain(folder, contents, report.left).then(() => false);
  if (report.deleted) {
    const line =
      outright > 0 || gone > 0
        ? folderDeletedLine(folder.name, binned, outright, held, gone)
        : undefined;
    if (batch) afterAct(batch, line);
    else if (line) setNews({ kind: "said", line });
    putAwayBanner(folder);
  } else if (forGood) {
    const line = folderKeptLine(folder.name, binned, outright, held, gone, stayedInside(report));
    if (line && batch) afterAct(batch, line);
    else if (line) setNews({ kind: "said", line });
    showReport({
      sentence: folderKeptBanner(folder.name, binned, outright, held, gone),
      rows: report.refused,
      retry,
      folderId: folder.id,
    });
  } else {
    const carried = batch?.files ?? 0;
    if (batch)
      afterAct(
        batch,
        folderStayedLine(folder.name, carried, held, into, gone, stayedInside(report)),
      );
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
  if (batch) afterAct(batch, [line, why].filter((part) => part !== null).join(" "));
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

function Asked({ folder, asked, back, binless }: NonNullable<typeof asking>) {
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
    void takeInHand(folder, () => goOn(folder, contents, asked));
  };

  const held = asked.files.length;
  const outright = binless.flatMap((drive) => drive.files);
  const bytes = outright.reduce((sum, file) => sum + file.bytes, 0);
  const forGood = outright.length > 0;

  return (
    <Question
      sentence={holdsLine(folder.name, held, sorting.length > 0)}
      detail={
        forGood
          ? folderNoBinDetail(
              binless.map((drive) => drive.drive),
              outright.length,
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
          ? { label: "Move Without Asking Next Time", checked: always, onChange: setAlways }
          : undefined
      }
      guarded={forGood}
      onDismiss={() => ask(null)}
    />
  );
}

/** Puts the question away and forgets what is in hand, for tests. */
export function resetDeleteQuestion() {
  inHand.clear();
  ask(null);
}
