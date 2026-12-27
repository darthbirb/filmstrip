import { listen } from "@tauri-apps/api/event";
import { useSyncExternalStore } from "react";

import type { Failure } from "../../ipc/bindings/Failure";
import type { Progress } from "../../ipc/bindings/Progress";
import { indexFailures, indexProgress, retryFailedJobs } from "../../ipc/commands";
import { unasked } from "../failure";
import { jobsListed } from "../pane/going";
import { settleRedo } from "../undo/undo";

/** How far the background work has got, and what it could not read. DECISIONS.md "Background work". */
type Work = { progress: Progress | null; failures: Failure[] };

let snapshot: Work = { progress: null, failures: [] };
const listeners = new Set<() => void>();

/** Follows the work from where it already is; the queue reports every change it makes. */
export async function watchWork() {
  // Listening first: a walk under way is reported once, and that report may come while this asks.
  let heard = false;
  await listen<Progress>("job-progress", (event) => {
    heard = true;
    void report(event.payload);
  }).catch(unasked);
  const now = await indexProgress().catch(unasked);
  if (!heard) await report(now);
}

export function useWork() {
  return useSyncExternalStore(subscribe, () => snapshot);
}

/** The failures alone, for what need not draw again at every step of the work. */
export function useFailures() {
  return useSyncExternalStore(subscribe, () => snapshot.failures);
}

/** The last report, for what is not drawn. */
export const getProgress = () => snapshot.progress;

/** Calls back after each report. */
export const whenReported = subscribe;

/** Tries every failed job again, and reads back what is still failing. */
export async function retryFailures() {
  await retryFailedJobs().catch(() => 0);
  await loadFailures();
}

export async function loadFailures() {
  const failures = await indexFailures().catch(() => []);
  publish({ ...snapshot, failures });
}

/** Forgets everything, for tests. */
export function resetWork() {
  publish({ progress: null, failures: [] });
}

// The list is only read when the count of failures moves, so a busy walk does not fetch it per job.
async function report(progress: Progress | null) {
  const before = snapshot.progress?.failed ?? 0;
  publish({ ...snapshot, progress });
  if (progress) jobsListed(progress);
  if (progress && progress.copies.length + progress.moves.length + progress.deletes.length > 0)
    void settleRedo();
  if (progress && progress.failed !== before) await loadFailures();
}

function publish(next: Work) {
  snapshot = next;
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
