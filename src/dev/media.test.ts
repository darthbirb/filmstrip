import { afterEach, expect, test, vi } from "vitest";

import { inTime, type Timed } from "./in-time";
import { clip, frameTimes } from "./media";

afterEach(() => {
  vi.restoreAllMocks();
});

const recorded = (task: Timed, ms: number) =>
  inTime(task, "the recorded test clip", clip(320, 180, ms));

/** Starts the page's encoder, so what a test breaks next meets only its own clip. */
async function warm(task: Timed) {
  URL.revokeObjectURL(await recorded(task, 100));
}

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

/** Swallows the pushed frames that `lost` picks, by their place in which recording, from 1. */
function swallowFrames(lost: (push: number, recording: number) => boolean) {
  const prototype = CanvasCaptureMediaStreamTrack.prototype;
  const real = prototype.requestFrame;
  let track: CanvasCaptureMediaStreamTrack | undefined;
  let recording = 0;
  let push = 0;
  vi.spyOn(prototype, "requestFrame").mockImplementation(function (
    this: CanvasCaptureMediaStreamTrack,
  ) {
    if (this !== track) {
      track = this;
      recording += 1;
      push = 0;
    }
    push += 1;
    if (!lost(push, recording)) real.call(this);
  });
}

// Stays first: it needs a page that has recorded nothing.
test("a page's encoder is started once, by a recording thrown away", async ({ task }) => {
  const starts = vi.spyOn(MediaRecorder.prototype, "start");
  const again = vi.spyOn(console, "warn");
  const unrepeated = () => starts.mock.calls.length - again.mock.calls.length;
  URL.revokeObjectURL(await recorded(task, 600));
  expect(unrepeated()).toBe(2);
  URL.revokeObjectURL(await recorded(task, 600));
  expect(unrepeated()).toBe(3);
});

test("a recorded clip never shows two frames closer than a window drawing 30 a second", async ({
  task,
}) => {
  const gaps = await gapsOf(await recorded(task, 1700));
  const seen = gaps.join(",");
  expect(gaps.length, seen).toBeGreaterThan(20);
  expect(Math.min(...gaps), seen).toBeGreaterThanOrEqual(1000 / 30);
  // The line above can pass a pace with no room left, so the usual gap must also clear the window
  // by the 3ms quiet runs took off a gap. DECISIONS.md "Several files in the pane".
  const usual = [...gaps].sort((a, b) => a - b)[Math.floor(gaps.length / 2)] ?? 0;
  expect(usual, seen).toBeGreaterThan(1000 / 30 + 3);
});

test("a clip whose recording stalls is recorded again", async ({ task }) => {
  await warm(task);
  holdFrames(1000, (wait) => wait === 10);
  const gaps = await gapsOf(await recorded(task, 1700));
  const seen = gaps.join(",");
  expect(gaps.length, seen).toBeGreaterThan(20);
  expect(Math.max(...gaps), seen).toBeLessThan(300);
});

test("a recording that stalls every time fails, naming the stall", async ({ task }) => {
  await warm(task);
  holdFrames(400, (wait) => wait % 8 === 4);
  await expect(recorded(task, 600)).rejects.toThrow(/the recording stalled for \d+ms/);
});

test("a clip missing frames from its middle is recorded again, saying so", async ({ task }) => {
  await warm(task);
  const again = vi.spyOn(console, "warn");
  swallowFrames((push, recording) => recording === 1 && push > 10 && push <= 35);
  const gaps = await gapsOf(await recorded(task, 1700));
  expect(Math.max(...gaps), gaps.join(",")).toBeLessThan(300);
  expect(again).toHaveBeenCalledWith(expect.stringMatching(/the recording stalled for \d+ms/));
});

test("a clip that loses its last frames every time fails", async ({ task }) => {
  await warm(task);
  swallowFrames((push) => push > 7);
  await expect(recorded(task, 600)).rejects.toThrow(/stalled for \d+ms, 3 tries running/);
});

test("a file with no frame that can be read fails at once, saying so", async ({ task }) => {
  await warm(task);
  const starts = vi.spyOn(MediaRecorder.prototype, "start");
  vi.spyOn(Blob.prototype, "arrayBuffer").mockResolvedValue(new ArrayBuffer(0));
  await expect(recorded(task, 600)).rejects.toThrow("no frame that can be read");
  expect(starts).toHaveBeenCalledTimes(1);
});

test("a frame's time counts from its own cluster's", async () => {
  // Two clusters of unsized length: a SimpleBlock 33ms into one at 5000ms, then a BlockGroup's
  // Block 10ms before one at 10000ms.
  const cluster = [0x1f, 0x43, 0xb6, 0x75, 0xff];
  const webm = new Uint8Array([
    ...cluster,
    ...[0xe7, 0x82, 0x13, 0x88],
    ...[0xa3, 0x84, 0x81, 0x00, 0x21, 0x80],
    ...cluster,
    ...[0xe7, 0x82, 0x27, 0x10],
    ...[0xa0, 0x86, 0xa1, 0x84, 0x81, 0xff, 0xf6, 0x00],
  ]);
  expect(await frameTimes(new Blob([webm]))).toEqual([5033, 9990]);
});
