import { emit } from "@tauri-apps/api/event";
import { afterAll, afterEach, beforeAll, beforeEach, expect, test } from "vitest";

import { SOURCES } from "../../dev/mock/library";
import { recording } from "../../dev/recording";
import type { Progress } from "../../ipc/bindings/Progress";
import type { SourceSummary } from "../../ipc/bindings/SourceSummary";
import { RELOAD_WINDOW_MS } from "../library";
import { resetFirstWalk, watchFirstWalks } from "./first-walk";
import { loadIndex, resetIndex } from "./index-store";

const EVERY = [...SOURCES];
const [PICTURES, , ARCHIVE] = EVERY as [SourceSummary, SourceSummary, SourceSummary];

const REPORT: Progress = {
  phase: "walking",
  pending: 0,
  running: 1,
  failed: 0,
  completed: 0,
  copies: [],
  exports: [],
  moves: [],
  deletes: [],
  walks: 0,
  walkedSource: 1,
  thumbed: [],
};
const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

beforeAll(watchFirstWalks);
beforeEach(async () => {
  resetIndex();
  await emit("job-progress", { ...REPORT, phase: "idle" });
  resetFirstWalk();
});
afterEach(resetFirstWalk);
afterAll(() => void SOURCES.splice(0, SOURCES.length, ...EVERY));

/** How often navigation is read again while `work` runs and for a window after it. */
async function readsAfter(sources: SourceSummary[], work: () => Promise<void>) {
  SOURCES.splice(0, SOURCES.length, ...sources);
  await loadIndex();
  let reads = 0;
  await recording(async (calls) => {
    await work();
    await pause(RELOAD_WINDOW_MS * 1.3);
    reads = calls.filter(([cmd]) => cmd === "list_sources").length;
  });
  return reads;
}

test("a first walk's reports read navigation again once a window, not once each", async () => {
  const reads = await readsAfter([{ ...PICTURES, indexedAt: null }], async () => {
    for (let read = 1; read <= 5; read += 1) await emit("job-progress", REPORT);
  });
  expect(reads).toBe(1);
});

test("a first walk's end reads it again, and the thumbnails after it do not", async () => {
  const working: Progress = { ...REPORT, phase: "working", walks: 1, walkedSource: null };
  const unread = [{ ...PICTURES, indexedAt: null }];
  expect(await readsAfter(unread, () => emit("job-progress", working))).toBe(1);
  expect(
    await readsAfter(unread, async () => {
      for (let done = 1; done <= 5; done += 1)
        await emit("job-progress", { ...working, completed: done });
    }),
  ).toBe(0);
});

test("a walk of sources already read, or of one that is offline, leaves navigation alone", async () => {
  expect(await readsAfter([PICTURES], () => emit("job-progress", REPORT))).toBe(0);
  const away = [{ ...ARCHIVE, indexedAt: null }];
  expect(await readsAfter(away, () => emit("job-progress", REPORT))).toBe(0);
});
