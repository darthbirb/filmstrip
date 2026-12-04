import { afterAll, expect, test } from "vitest";
import { commands, page } from "vitest/browser";

import { keepsTime, PHONE, PHONE_CASE, playsPhoneFootage } from "../../dev/frame-rate";
import { benchSet, displayRate } from "../../dev/set-bench";
import { paneSetLimit } from "./pane-store";

// These hold `pane-set` to the count it was set from, and the clips the pane settles on playing
// to keeping time. The cases at the runner's decode edge are `phone-footage.perf.test.tsx`.
// DECISIONS.md "Several files in the pane".

test("the limit's worth of originals holds the frame rate while the pane is resized", {
  timeout: 180_000,
}, async () => {
  await page.viewport(1600, 1000);
  const display = await displayRate();
  const bench = await benchSet(paneSetLimit(), { motion: "resize", ms: 5000 });
  console.info(
    `resize: window ${bench.rate.toFixed(1)}/s of the display's ${display.toFixed(1)}/s, ${bench.late} of ${bench.intervals} frames late`,
  );
  expect(bench.rate).toBeGreaterThan(display * 0.9);
  expect(bench.late / bench.intervals).toBeLessThan(0.1);
});

test("the clips the pane settles on playing, of the limit's worth, keep time", {
  timeout: 600_000,
}, async () => {
  await page.viewport(1600, 1000);
  const limit = paneSetLimit();
  keepsTime(await benchSet(limit, { clips: limit, ms: 5000, spans: 3 }), "recorded webm");
});

test.for([PHONE.h264At1080p30])(PHONE_CASE, { timeout: 600_000 }, playsPhoneFootage);

afterAll(() => commands.removeFootage());
