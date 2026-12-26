import { emit } from "@tauri-apps/api/event";
import { afterAll, afterEach, beforeAll, beforeEach, expect, test } from "vitest";

import { SOURCES } from "../../dev/mock/library";
import { holding, recording } from "../../dev/recording";
import type { Progress } from "../../ipc/bindings/Progress";
import type { SourceSummary } from "../../ipc/bindings/SourceSummary";
import { RELOAD_WINDOW_MS } from "../library";
import { resetFirstWalk, watchFirstWalks } from "./first-walk";
import { loadIndex, resetIndex } from "./index-store";
import { getProgress, resetWork, watchWork } from "./work-store";

// The queue reports a walk once as it reads each source and once as it ends, never in between.

const EVERY = [...SOURCES];
const [READ, , AWAY] = EVERY as [SourceSummary, SourceSummary, SourceSummary];
const NEW = { ...READ, id: 50, rootFolderId: 50, title: "New", indexedAt: null };
const has = (...sources: SourceSummary[]) => SOURCES.splice(0, SOURCES.length, ...sources);

const IDLE: Progress = {
  phase: "idle",
  pending: 0,
  running: 0,
  failed: 0,
  completed: 0,
  copies: [],
  exports: [],
  moves: [],
  deletes: [],
  walks: 0,
  walkedSource: null,
  thumbed: [],
};
const walking = (walkedSource: number) =>
  emit("job-progress", { ...IDLE, phase: "walking", running: 1, walkedSource });
const ended = (more: Partial<Progress> = {}) =>
  emit("job-progress", { ...IDLE, walks: 1, completed: 1, ...more });
const windows = (count: number) =>
  new Promise((resolve) => setTimeout(resolve, RELOAD_WINDOW_MS * count));

beforeAll(async () => {
  await watchWork();
  watchFirstWalks();
});
beforeEach(() => {
  resetIndex();
  resetWork();
  resetFirstWalk();
});
afterEach(() => {
  resetWork();
  resetFirstWalk();
});
afterAll(() => void has(...EVERY));

/** Runs `work` with these sources read, counting how often navigation reads them again. */
async function counting(
  sources: SourceSummary[],
  work: (reads: () => number) => Promise<void>,
): Promise<void> {
  has(...sources);
  await loadIndex();
  await recording((calls) => work(() => calls.filter(([cmd]) => cmd === "list_sources").length));
}

test("one report of a first walk has navigation read again and again until the walk ends", async () => {
  await counting([NEW], async (reads) => {
    await walking(NEW.id);
    await windows(3.5);
    expect(reads()).toBe(3);

    await ended({ phase: "working", pending: 40, running: 1 });
    await windows(1.2);
    expect(reads()).toBe(4);
    // The thumbnails after it change nothing navigation shows.
    for (let done = 2; done < 5; done += 1)
      await ended({ phase: "working", pending: 40 - done, running: 1, completed: done });
    await windows(1.5);
    expect(reads()).toBe(4);
  });
});

test("a walk's one report that comes before its source is listed is still followed", async () => {
  await counting([], async (reads) => {
    await walking(NEW.id);
    await windows(1.3);
    expect(reads()).toBe(0);
    has(NEW);
    await loadIndex();
    expect(reads()).toBe(1);
    await windows(2.2);
    expect(reads()).toBe(3);
  });
});

test("a walk's one report that comes as the app asks how the work stands is still followed", async () => {
  await counting([NEW], async (reads) => {
    await holding("index_progress", async (held) => {
      const watching = watchWork();
      await expect.poll(() => held.length).toBe(1);
      resetWork();
      await walking(NEW.id);
      await held[0]?.answer(IDLE);
      await watching;
    });
    expect(getProgress()?.walkedSource).toBe(NEW.id);
    await windows(2.3);
    expect(reads()).toBe(2);
  });
});

test("a read slower than a window is never overtaken by the next", async () => {
  has(NEW);
  await loadIndex();
  await holding("list_sources", async (held) => {
    await walking(NEW.id);
    await windows(2.5);
    expect(held).toHaveLength(1);
    // The walk ends while it is read, so what it left is read once more.
    await ended();
    await windows(1.2);
    expect(held).toHaveLength(1);
    await held[0]?.answer([NEW]);
    await windows(1.2);
    expect(held).toHaveLength(2);
    await held[1]?.answer([NEW]);
    await windows(1.5);
    expect(held).toHaveLength(2);
  });
});

test("a walk cancelled or failed is read once more and then left alone", async () => {
  await counting([NEW], async (reads) => {
    await walking(NEW.id);
    await windows(0.3);
    await ended({ failed: 1 });
    await windows(3.2);
    expect(reads()).toBe(1);
  });
});

test.each([
  ["removed", []],
  ["unplugged", [{ ...NEW, reachable: false }]],
])("a source %s while it is walked is not read for again", async (_, left) => {
  await counting([NEW], async (reads) => {
    await walking(NEW.id);
    await windows(1.2);
    has(...left);
    await windows(1);
    const then = reads();
    await windows(2.2);
    expect(reads()).toBe(then);
  });
});

test("a walk of sources already read, or offline, reads nothing again", async () => {
  await counting([READ, { ...AWAY, indexedAt: null }], async (reads) => {
    await walking(READ.id);
    await windows(1.2);
    await ended();
    await windows(1.5);
    expect(reads()).toBe(0);
  });
});

test("of two new sources each is followed while it is walked, and the first one's end is read", async () => {
  const second = { ...NEW, id: 51, rootFolderId: 51 };
  await counting([READ, NEW, second], async (reads) => {
    // The walk reads every source in turn, and the ones already read are not followed.
    await walking(READ.id);
    await windows(3.3);
    expect(reads()).toBe(1);
    await walking(NEW.id);
    await windows(2.3);
    const before = reads();
    expect(before).toBeGreaterThanOrEqual(2);
    has(READ, { ...NEW, indexedAt: 1 }, second);
    await walking(second.id);
    await windows(2.3);
    expect(reads()).toBeGreaterThanOrEqual(before + 2);
  });
});
