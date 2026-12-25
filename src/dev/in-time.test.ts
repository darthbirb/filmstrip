import { expect, test } from "vitest";

import { inTime } from "./in-time";

const never = new Promise<never>(() => {});

test("a wait fails before its test does, naming what never came", { timeout: 500 }, async ({
  task,
}) => {
  await expect(inTime(task, "the clip", never)).rejects.toThrow(
    "the clip never came in the test's 500ms",
  );
});

test("the time a test has already spent counts", async () => {
  const task = { timeout: 60_000, result: { startTime: Date.now() - 59_900 } };
  await expect(inTime(task, "the clip", never)).rejects.toThrow("the clip never came");
});

test("what comes in time is given as it is, and so is its failure", async ({ task }) => {
  expect(await inTime(task, "the clip", Promise.resolve("clip"))).toBe("clip");
  await expect(inTime(task, "the clip", Promise.reject(new Error("no canvas")))).rejects.toThrow(
    "no canvas",
  );
});
