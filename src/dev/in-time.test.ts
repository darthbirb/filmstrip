import { beforeEach, describe, expect, test } from "vitest";

import { inTime } from "./in-time";

const never = new Promise<never>(() => {});
const later = (ms: number) => new Promise((resolve) => setTimeout(() => resolve("clip"), ms));

test("a wait fails before its test does, naming what never came", { timeout: 500 }, async ({
  task,
}) => {
  await expect(inTime(task, "the clip", never)).rejects.toThrow(
    "the clip never came in the test's 500ms",
  );
});

test("the time a test has already spent counts", { timeout: 1000 }, async ({ task }) => {
  await later(600);
  await expect(inTime(task, "the clip", never)).rejects.toThrow("the clip never came");
});

describe("after a long hook", () => {
  beforeEach(async () => {
    await later(700);
  });

  test("the hook's time does not count", { timeout: 1000 }, async ({ task }) => {
    expect(await inTime(task, "the clip", later(500))).toBe("clip");
  });
});

let tries = 0;

test("an earlier try's time does not count", { timeout: 1000, retry: 1 }, async ({ task }) => {
  tries += 1;
  if (tries === 1) {
    await later(600);
    throw new Error("the first try fails, so that there is a second");
  }
  expect(await inTime(task, "the clip", later(600))).toBe("clip");
});

test("what comes in time is given as it is, and so is its failure", async ({ task }) => {
  expect(await inTime(task, "the clip", Promise.resolve("clip"))).toBe("clip");
  await expect(inTime(task, "the clip", Promise.reject(new Error("no canvas")))).rejects.toThrow(
    "no canvas",
  );
});
