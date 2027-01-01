import { useSyncExternalStore } from "react";

import type { Stayed } from "../../ipc/bindings/Stayed";

/** What an act or an undo could not finish, for the banner over the grid. */
export type Report = {
  sentence: string;
  rows: Stayed[];
  /** A move's rows sit under one heading of their own; everything else is grouped by place. */
  heading?: string;
  /** Sends what stayed again. Whether it went: the banner goes then, and otherwise stays to try. */
  retry?: () => Promise<boolean>;
  /** What an export left out: each place is "Skipped in", named from its source. */
  skipped?: boolean;
  /** The folder a delete kept, for the next delete of it to put this away. */
  folderId?: number;
  /** What a row still in the Trash offers: going to look at it, or, after Restore, Restore to…. */
  inTrash?: "show" | "restoreTo";
};

// One report at a time: the newest act's is the one that matters. DECISIONS.md "Undo".
let shown: { report: Report; id: number } | null = null;
let count = 0;
const listeners = new Set<() => void>();

export function getReport() {
  return shown?.report ?? null;
}

export function showReport(next: Report | null) {
  shown = next ? { report: next, id: count++ } : null;
  for (const listener of listeners) listener();
}

// Those whose Retry is being sent.
const trying = new WeakSet<Report>();

/** Retry, sent once however often it is pressed. DECISIONS.md "One press, one act". */
export async function tryAgain(report: Report) {
  if (!report.retry || trying.has(report)) return;
  trying.add(report);
  try {
    const went = await report.retry();
    if (went && getReport() === report) showReport(null);
  } finally {
    trying.delete(report);
  }
}

/** The report showing, and a number that changes each time a new one is shown. */
export function useReport() {
  return useSyncExternalStore(subscribe, () => shown);
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
