import { afterEach, expect, test, vi } from "vitest";

import { clip, frameTimes } from "./media";

afterEach(() => {
  vi.restoreAllMocks();
});

/** The gaps between a clip's frames, in ms, read from the file: playback skips some when busy. */
async function gapsOf(url: string) {
  const video = document.createElement("video");
  await new Promise((resolve, reject) => {
    video.onloadeddata = resolve;
    video.onerror = reject;
    video.src = url;
  });
  const times = await frameTimes(await (await fetch(url)).blob());
  URL.revokeObjectURL(url);
  return times.slice(1).map((at, index) => at - (times[index] ?? at));
}

/** Holds back by `ms` the recorder's waits that `held` picks, counted from 1. */
function holdFrames(ms: number, held: (wait: number) => boolean) {
  const real = window.setTimeout.bind(window);
  let waits = 0;
  vi.spyOn(window, "setTimeout").mockImplementation(((run: () => void, delay?: number) => {
    if (delay === 30) waits += 1;
    return real(run, delay === 30 && held(waits) ? ms : delay);
  }) as typeof window.setTimeout);
}

test("a recorded clip never shows two frames closer than a window drawing 30 a second", async () => {
  const gaps = await gapsOf(await clip(320, 180, 1700));
  const seen = gaps.join(",");
  expect(gaps.length, seen).toBeGreaterThan(20);
  expect(Math.min(...gaps), seen).toBeGreaterThanOrEqual(1000 / 30);
  // The line above can pass a pace with no room left, so the usual gap must also clear the window
  // by the 3ms quiet runs took off a gap. DECISIONS.md "Several files in the pane".
  const usual = [...gaps].sort((a, b) => a - b)[Math.floor(gaps.length / 2)] ?? 0;
  expect(usual, seen).toBeGreaterThan(1000 / 30 + 3);
});

test("a clip whose recording stalls is recorded again, with all its frames", async () => {
  holdFrames(1000, (wait) => wait === 10);
  const gaps = await gapsOf(await clip(320, 180, 1700));
  const seen = gaps.join(",");
  expect(gaps.length, seen).toBeGreaterThan(20);
  expect(Math.max(...gaps), seen).toBeLessThan(300);
});

test("a recording that stalls every time fails, naming the stall", async () => {
  holdFrames(400, (wait) => wait % 8 === 4);
  await expect(clip(320, 180, 600)).rejects.toThrow(/the recording stalled for \d+ms/);
});
