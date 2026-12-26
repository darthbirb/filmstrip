import { listen } from "@tauri-apps/api/event";
import { afterEach, expect, test } from "vitest";

import type { Progress } from "../../ipc/bindings/Progress";
import { addSource, folderItems, listSources } from "../../ipc/commands";
import { stopWalk } from ".";
import { SOURCES } from "./library";

const EVERY = [...SOURCES];
afterEach(() => {
  stopWalk();
  SOURCES.splice(0, SOURCES.length, ...EVERY);
});

test("a source's walk is one report until it ends, as the queue's is, then its thumbnails", async () => {
  SOURCES.length = 0;
  const reports: Progress[] = [];
  const stop = await listen<Progress>("job-progress", ({ payload }) => void reports.push(payload));
  const outcome = await addSource("D:\\Holiday", "library");
  if (outcome.kind !== "added") throw new Error("refused");
  const { id } = outcome.source;
  const phases = () => reports.map((one) => one.phase);
  await expect.poll(phases, { timeout: 8000 }).toContain("idle");
  stop();

  expect(phases().filter((phase) => phase === "walking")).toHaveLength(1);
  expect(reports[0]).toMatchObject({ walkedSource: id, pending: 0, running: 1, completed: 0 });
  expect(reports[1]).toMatchObject({ phase: "working", walkedSource: null, thumbed: [] });
  expect(reports.slice(2).every((one) => one.thumbed.length > 0)).toBe(true);
  const [source] = await listSources();
  expect(source?.indexedAt).not.toBeNull();
  const rows = await folderItems(source?.rootFolderId ?? 0);
  expect(rows).toHaveLength(5);
  expect(rows.every((row) => row.thumb !== null)).toBe(true);
}, 12_000);
