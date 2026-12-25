import { listen } from "@tauri-apps/api/event";

import type { Progress } from "../../ipc/bindings/Progress";
import type { SourceSummary } from "../../ipc/bindings/SourceSummary";
import { unasked } from "../failure";
import { RELOAD_WINDOW_MS } from "../library";
import { getIndex, refreshIndex } from "./index-store";

/** A source no walk has read yet, so what it holds is not known. */
export const unread = (source: SourceSummary) => source.reachable && source.indexedAt === null;

let recount: ReturnType<typeof setTimeout> | undefined;

/** Drops a recount still due, for tests. */
export function resetFirstWalk() {
  clearTimeout(recount);
  recount = undefined;
}

/**
 * Navigation reads the index again at most once a window while a source is walked for the first
 * time, and as that walk ends: its folders and counts do not wait for its thumbnails.
 * DECISIONS.md "The grid".
 */
export async function watchFirstWalks() {
  let was: Progress | null = null;
  await listen<Progress>("job-progress", ({ payload }) => {
    const reading = payload.phase === "walking" || payload.walks !== was?.walks;
    was = payload;
    if (!reading || recount !== undefined || !getIndex().sources?.some(unread)) return;
    recount = setTimeout(() => {
      recount = undefined;
      void refreshIndex().catch(unasked);
    }, RELOAD_WINDOW_MS);
  }).catch(unasked);
}
