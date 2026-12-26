import type { ItemRow } from "../../ipc/bindings/ItemRow";
import type { SourceSummary } from "../../ipc/bindings/SourceSummary";
import { sendProgress } from "./jobs";
import { attach, folder, ITEMS, items, recount, SOURCES } from "./library";
import { state } from "./state";

// A walk and the thumbnails after it, reported as `jobs/queue.rs` does: as the walk goes on to a
// source, as it ends, then as thumbnails are made. It differs in that nothing here pauses or fails
// a walk, and in that a report comes at once rather than at the next half second.

const STEP_MS = 700;
const THUMBS_MS = 500;
/** What each step of a source's first walk records: its own folder's files, then its subfolder's. */
const OWN = [["harbour.jpg", "lighthouse.jpg", "tide.mp4"], ["rooftops.jpg", "sunset.jpg"], []];
const BELOW = [["ferry.jpg", "market.jpg"], ["tram.jpg"]];

type Made = Pick<ItemRow, "thumb" | "scrub" | "width" | "height" | "durationMs">;
const BARE: Made = { thumb: null, scrub: null, width: null, height: null, durationMs: null };
let unmade: { item: ItemRow; made: Made }[] = [];

let run = 0;
let walking = false;
let again = false;
let making = false;

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Walks every source, or once more after the walk under way, as `enqueue_index_again` does. */
export function startWalk() {
  again = true;
  if (!walking) void walkAll(run);
}

/** Drops the walk and the thumbnails under way, for tests. */
export function stopWalk() {
  run += 1;
  walking = again = making = false;
  unmade = [];
  Object.assign(state, { walkedSource: null, thumbsLeft: 0, thumbed: [] });
}

async function walkAll(mine: number) {
  walking = true;
  while (again) {
    again = false;
    for (const source of [...SOURCES]) {
      if (!source.reachable) continue;
      state.walkedSource = source.id;
      sendProgress();
      await (source.indexedAt === null ? firstWalk(source, mine) : pause(STEP_MS));
      if (mine !== run) return;
      if (SOURCES.includes(source)) source.indexedAt = Math.floor(Date.now() / 1000);
    }
    state.walkedSource = null;
    state.walks += 1;
    state.completed += 1;
    state.thumbsLeft = unmade.length;
    sendProgress();
    if (!making) void makeThumbs(mine);
  }
  walking = false;
}

/** A folder's subfolders are recorded before its own files, and its files before theirs. */
async function firstWalk(source: SourceSummary, mine: number) {
  const below = folder(state.nextFolderId++, "2025", 0, 0);
  const steps = [
    ...OWN.map((names) => ({ into: source.rootFolderId, names })),
    ...BELOW.map((names) => ({ into: below.id, names })),
  ];
  for (const [at, { into, names }] of steps.entries()) {
    await pause(STEP_MS);
    if (mine !== run || !SOURCES.includes(source)) return;
    if (at === 0) attach(below, source.rootFolderId);
    const found = items(into, names);
    for (const item of found) {
      const { thumb, scrub, width, height, durationMs } = item;
      unmade.push({ item, made: { thumb, scrub, width, height, durationMs } });
      Object.assign(item, BARE);
    }
    ITEMS[into] = [...(ITEMS[into] ?? []), ...found];
    recount();
  }
}

/** A thumbnail and what reading its file taught, two files to a report. */
async function makeThumbs(mine: number) {
  making = true;
  while (state.thumbsLeft > 0) {
    await pause(THUMBS_MS);
    if (mine !== run) return;
    for (const { item, made } of unmade.splice(0, 2)) {
      Object.assign(item, made);
      state.thumbed.push(item.id);
      state.completed += 1;
      state.thumbsLeft -= 1;
    }
    sendProgress();
  }
  making = false;
}
