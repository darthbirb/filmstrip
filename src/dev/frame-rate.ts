import { expect, type TestContext } from "vitest";
import { commands, page } from "vitest/browser";

import type { Footage } from "../../tests/footage";
import { paneSetLimit } from "../app/pane/pane-store";
import { type Bench, benchSet, judge } from "./set-bench";

// The frame-rate cases the timing and perf tests share. DECISIONS.md "Several files in the pane".

/** Prints the count span by span, passing or not, then holds it to the bounds. */
export function keepsTime(bench: Bench, label: string) {
  const counts = bench.spans.map((span) => `${span.dropped}/${span.due}`).join(" ");
  const near = bench.spans
    .map((span) => `${span.nearLoops.dropped}/${span.nearLoops.due}`)
    .join(" ");
  const paces = bench.spans.map((span) => span.pace.toFixed(3)).join(" ");
  console.info(
    `${label}: ${bench.playing} playing, window ${bench.rate.toFixed(1)}/s, dropped ${counts} of the frames kept, ${near} near loops, most loops ${bench.loops}, pace ${paces}`,
  );
  expect(judge(bench)).toEqual([]);
}

/** Footage like a phone's, and the codecs it plays as; `all` play where decoded in hardware. */
export type Phone = Footage & { type: string; all?: boolean };

/** What phones record, at about the rate they record it. */
export const PHONE = {
  h264At1080p30: phone("h264", 1920, 1080, 30, 17, "avc1.640033", true),
  h264At1080p60: phone("h264", 1920, 1080, 60, 25, "avc1.640033"),
  h264At2160p30: phone("h264", 3840, 2160, 30, 45, "avc1.640033"),
  hevcAt1080p60: phone("hevc", 1920, 1080, 60, 15, "hvc1.1.6.L153.B0"),
  hevcAt2160p30: phone("hevc", 3840, 2160, 30, 30, "hvc1.1.6.L153.B0"),
};

function phone(
  codec: Footage["codec"],
  width: number,
  height: number,
  fps: number,
  mbps: number,
  type: string,
  all = false,
): Phone {
  return { codec, width, height, fps, mbps, seconds: 22, type, all };
}

export const PHONE_CASE =
  "the clips the pane settles on playing keep time with $codec at $height p$fps";

/**
 * Plays the limit's worth of `footage` among the set and holds the clips the pane settles on to
 * keeping time; where `all`, every one must play when decoded in hardware, so a pane that pauses
 * more than it must fails there. Skips where the browser does not play it.
 */
export async function playsPhoneFootage({ type, all, ...footage }: Phone, context: TestContext) {
  const { codec, width, height, fps, mbps } = footage;
  const contentType = `video/mp4; codecs="${type}"`;
  const decoding = await navigator.mediaCapabilities.decodingInfo({
    type: "file",
    video: { contentType, width, height, framerate: fps, bitrate: mbps * 1_000_000 },
  });
  const label = `${codec} ${width}x${height} ${fps}fps ${mbps}Mbps`;
  if (!decoding.supported || document.createElement("video").canPlayType(contentType) === "") {
    console.info(`${label}: not played here`);
    context.skip();
  }
  await page.viewport(1600, 1000);
  const url = await commands.footage(footage);
  const clip = { url, ms: footage.seconds * 1000, width, height, ext: "mp4" };
  const limit = paneSetLimit();
  const bench = await benchSet(limit, { clips: limit, clip, ms: 5000, spans: 3 });
  keepsTime(bench, `${label}, ${decoding.powerEfficient ? "hardware" : "software"}`);
  if (all && decoding.powerEfficient) expect(bench.playing).toBe(limit);
}
