import { listen } from "@tauri-apps/api/event";
import { useSyncExternalStore } from "react";

import type { Copied } from "../../ipc/bindings/Copied";
import type { CopyRefusal } from "../../ipc/bindings/CopyRefusal";
import type { CopyStart } from "../../ipc/bindings/CopyStart";
import type { Progress } from "../../ipc/bindings/Progress";
import type { SourceSummary } from "../../ipc/bindings/SourceSummary";
import type { Stayed } from "../../ipc/bindings/Stayed";
import { dropFiles, pasteFiles } from "../../ipc/commands";
import type { MenuAnchor } from "../../ui/Menu";
import { sayFailed, unasked } from "../failure";
import { libraryChanged, RELOAD_WINDOW_MS } from "../library";
import { type FootNews, sayOnce, setNews } from "../navigation/foot-slot";
import { refreshIndex } from "../navigation/index-store";
import { SORTING_BOX, sortingDetail } from "../sorting-box";
import {
  actLine,
  copiedBannerLine,
  copyCancelledLine,
  leftOutBannerLine,
  reasonSentence,
} from "../undo/lines";
import { getReport, type Report, showReport } from "../undo/report-store";
import { afterAct } from "../undo/undo";
import { counted } from "./clipboard";

// Files brought in from Explorer, by a paste or a drop: always a copy, as a job whose line is at
// the foot, ending in the Line and Undo. DECISIONS.md "Bringing files in".

/** Where a copy goes: a folder, named as navigation names it. */
export type Into = { id: number; title: string; detail?: string };

/** Copies what the clipboard holds into a folder. */
export async function pasteInto(to: Into) {
  answer(await pasteFiles(to.id).catch(failing(`Could not paste into ${to.title}.`)), "paste");
}

/** Copies what was dropped from Explorer into a folder. Its job, or null when no copy started. */
export async function dropInto(to: Into, paths: readonly string[]) {
  const start = await dropFiles(to.id, [...paths]).catch(
    failing(`Could not copy into ${to.title}.`),
  );
  answer(start, "drop");
  return start?.kind === "started" ? start.jobId : null;
}

const failing = (what: string) => (error: unknown) => {
  sayFailed(what, error);
  return null;
};

/** A copy that starts says so at the foot as it runs; one refused whole says why in the band. */
function answer(start: CopyStart | null, how: "paste" | "drop") {
  if (start?.kind === "empty" && how === "paste") sayNoFiles();
  if (start?.kind === "refused") setNews(refusal(start.why, how));
}

/** Ctrl+V with nothing to paste, said once in the slot. */
export function sayNoFiles() {
  sayOnce({ kind: "noFiles" });
}

/** The band's words for a copy refused whole, as each row says it to a drop. */
export function refusal(why: CopyRefusal, how: "paste" | "drop"): FootNews {
  switch (why.kind) {
    case "alreadyIn": {
      const own = why.place.endsWith("s") ? `${why.place}’` : `${why.place}’s`;
      const one = why.carried.files + why.carried.folders === 1;
      // One is named by what it is, not counted: "the file", as "the 3 files".
      const what = one ? (why.carried.folders > 0 ? "folder" : "file") : counted(why.carried);
      const detail =
        how === "paste"
          ? `The ${what} on the clipboard ${one ? "is" : "are"} ${own} own.`
          : undefined;
      return { kind: "keyRefused", line: `Already in ${why.place}.`, detail };
    }
    case "intoItself":
      return { kind: "keyRefused", line: `${why.name} cannot go inside itself.` };
    case "offline":
      return { kind: "keyRefused", line: `${why.source} is offline.` };
  }
}

/** A file or folder a copy left where it was, as a second try would carry it, and where to. */
type Again = { into: number; path: string; row: Stayed };

/** Nothing for what is already where it would go: a second try could only refuse it again. */
function againOf(row: Stayed): Again | null {
  if (row.at.kind !== "outside" || row.reason.kind === "alreadyIn") return null;
  return { into: row.at.into, path: `${row.at.dir.replace(/[\\/]+$/, "")}\\${row.name}`, row };
}

/** The copies a banner's Retry started and have not ended, and the banner of all it left out. */
let tried: { to: string; jobs: Set<number>; report: Report | null } = {
  to: "",
  jobs: new Set(),
  report: null,
};
/** The last Retry, over once each of its folders has answered. */
let sending: Promise<unknown> = Promise.resolve();

/** What a copy left out, for the banner, with Retry while a second try could bring any of it in. */
function leftOut(sentence: string, rows: Stayed[], to: string) {
  const again = rows.map(againOf).filter((one): one is Again => one !== null);
  const report: Report = { sentence, rows };
  if (again.length > 0) {
    report.retry = () => {
      const went = retryAll(report, again, to);
      sending = went;
      return went;
    };
  }
  return report;
}

/**
 * Each one carried again into the folder it was going into, so a tree keeps its shape. Whether any
 * copy started: the banner is then left with the rows of those that did not, or goes.
 * DECISIONS.md "Bringing files in".
 */
async function retryAll(report: Report, again: readonly Again[], to: string) {
  if (tried.report !== report) tried = { to, jobs: new Set(), report };
  const mine = tried;
  const unsent = await Promise.all(
    [...Map.groupBy(again, (one) => one.into)].map(async ([into, rows]) => {
      const paths = rows.map((one) => one.path);
      const job = await dropInto({ id: into, title: mine.to }, paths);
      if (job === null) return rows.map((one) => one.row);
      mine.jobs.add(job);
      return [];
    }),
  );
  const rows = unsent.flat();
  if (rows.length === again.length) return false;
  const up = getReport();
  // One put away meanwhile has not said this; a newer act's has the place.
  const says = rows.length > 0 && (up === report || up === null);
  mine.report = says ? leftOut(leftOutBannerLine(rows, mine.to), rows, mine.to) : null;
  if (says) showReport(mine.report);
  return true;
}

/**
 * How a copy ended: the Line with Undo for what came in, and the banner for what stayed out,
 * with Retry while it lists something a second try could bring in. One that stopped on its own
 * says why at the foot, and the banner still lists what it left out before it stopped. A Retry's
 * copies share one banner. DECISIONS.md "Bringing files in".
 */
export async function afterCopied(copied: Copied) {
  await libraryChanged();
  // A small copy can end before a Retry's other folders answer, or before its own answer is read.
  await sending;
  const { batch, refused, whole, to, stopped } = copied;
  const came = batch?.files ?? 0;
  const mine = tried.jobs.delete(copied.jobId) ? tried : null;
  if (refused.length > 0) {
    const [only] = refused;
    const one = came === 0 && refused.length === 1 ? only?.name : undefined;
    let report = leftOut(copiedBannerLine(came, whole, to, one), refused, to);
    if (mine?.report && mine.report === getReport()) {
      const rows = [...mine.report.rows, ...refused];
      report = leftOut(leftOutBannerLine(rows, mine.to), rows, mine.to);
    }
    if (mine) mine.report = report;
    showReport(report);
  }
  if (stopped) {
    const why = reasonSentence(stopped);
    if (batch) afterAct(batch, `${copyCancelledLine(batch, whole)} ${why}`);
    else if (refused.length > 0) setNews({ kind: "keyRefused", line: why });
    else setNews({ kind: "keyRefused", line: `${copiedBannerLine(0, whole, to)}.`, detail: why });
    return;
  }
  // With nothing come in, the banner turns the line round and the foot says nothing.
  if (!batch) return;
  if (copied.cancelled) afterAct(batch, copyCancelledLine(batch, whole));
  else afterAct(batch, actLine(batch, [], whole - came));
}

let recount: ReturnType<typeof setTimeout> | undefined;

/** Drops a recount still due, for tests. */
export function resetRecount() {
  clearTimeout(recount);
  recount = undefined;
}

/**
 * Follows each copy and each move between drives: navigation counts again at most once a window
 * as files land, and hears how a copy ended. The grid follows the same reports itself.
 */
export async function watchCopies() {
  const seen = new Map<number, number>();
  await listen<Progress>("job-progress", ({ payload }) => {
    const lines = [...payload.copies, ...payload.moves];
    const moved = lines.some((one) => seen.get(one.jobId) !== one.done);
    seen.clear();
    for (const one of lines) seen.set(one.jobId, one.done);
    if (moved && recount === undefined)
      recount = setTimeout(() => {
        recount = undefined;
        void refreshIndex().catch(unasked);
      }, RELOAD_WINDOW_MS);
  }).catch(unasked);
  await listen<Copied>("copy-done", ({ payload }) => void afterCopied(payload)).catch(unasked);
}

/** The Sorting Box's sorting sources, each a place a copy can go. */
export function sortingPlaces(sources: readonly SourceSummary[]): Into[] {
  return sources
    .filter((source) => source.kind === "sorting")
    .map((source) => ({
      id: source.rootFolderId,
      title: SORTING_BOX,
      detail: sortingDetail(source, sources),
    }));
}

/** The Sorting Box asks which of its sources, against a row or at the pointer. */
export type Pick = {
  heading: string;
  anchor: MenuAnchor;
  places: Into[];
  onPick: (to: Into) => void;
};

let picking: Pick | null = null;
const listeners = new Set<() => void>();

export function openPick(next: Pick | null) {
  picking = next;
  for (const listener of listeners) listener();
}

export function usePick() {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    () => picking,
  );
}
