import type { Progress } from "../../ipc/bindings/Progress";
import type { SourceSummary } from "../../ipc/bindings/SourceSummary";
import { unasked } from "../failure";
import { RELOAD_WINDOW_MS } from "../library";
import { getIndex, refreshIndex } from "./index-store";
import { getProgress, whenReported } from "./work-store";

/** A source no walk has read yet, so what it holds is not all known. */
export const unread = (source: SourceSummary) => source.reachable && source.indexedAt === null;

const sources = () => getIndex().sources ?? [];

/** Whether a source is being walked for the first time, now. */
export function firstWalk() {
  const progress = getProgress();
  if (progress?.phase !== "walking") return false;
  return sources().some((source) => source.id === progress.walkedSource && unread(source));
}

let seen: Progress | null = null;
/** A walk went on to another source or ended, and what it left has not been read again. */
let owed = false;
let reading = false;
let timer: ReturnType<typeof setTimeout> | undefined;

/** Drops a read still due, for tests. */
export function resetFirstWalk() {
  clearTimeout(timer);
  timer = undefined;
  seen = null;
  owed = false;
}

/**
 * Navigation reads the index again a window after each read settles for as long as a source has
 * its first walk, and once as that walk ends. The queue reports a walk only as it starts and ends,
 * so the reads cannot wait on reports. DECISIONS.md "The grid".
 */
export function watchFirstWalks() {
  follow();
  return whenReported(follow);
}

function follow() {
  const now = getProgress();
  if (now === seen) return;
  owed ||= now?.walks !== seen?.walks || now?.walkedSource !== seen?.walkedSource;
  seen = now;
  readSoon();
}

function readSoon() {
  if (timer !== undefined || reading) return;
  if (owed || getProgress()?.phase === "walking") timer = setTimeout(read, RELOAD_WINDOW_MS);
}

// Sources are looked at as the window ends: a walk's report can come before its source is listed.
async function read() {
  timer = undefined;
  const due = firstWalk() || (owed && sources().some(unread));
  owed = false;
  if (due) {
    reading = true;
    await refreshIndex().catch(unasked);
    reading = false;
  }
  readSoon();
}
