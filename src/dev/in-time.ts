/** The part of a running test's `task` this reads. */
export type Timed = { timeout: number };

/** How long before the test's own timeout a wait gives up, in ms. */
const SPARE = 100;

// Vitest's clicks take their limit from this: what is left of this try, hooks and earlier tries
// apart. It is private, and in-time.test.ts fails if it moves.
type Runner = { _deadline?: { derive: () => number } };
type Browser = { __vitest_browser_runner__?: { runner?: Runner } };

/**
 * What `work` gives, or a failure that names it once the test's time is nearly up. Vitest names
 * only its own waits, and lets a test that timed out run on into the next one.
 */
export async function inTime<T>(task: Timed, what: string, work: Promise<T>): Promise<T> {
  // Made here, so its stack leads to the test that waits.
  const late = new Error(`${what} never came in the test's ${task.timeout}ms`);
  const runner = (window as unknown as Browser).__vitest_browser_runner__?.runner;
  const left = runner?._deadline?.derive();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const up = new Promise<never>((_, reject) => {
    if (left === undefined) return;
    timer = setTimeout(() => reject(late), Math.min(left, task.timeout - SPARE));
  });
  try {
    return await Promise.race([work, up]);
  } finally {
    clearTimeout(timer);
  }
}
