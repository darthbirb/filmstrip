/** The part of a running test's `task` this reads. */
export type Timed = { timeout: number; result?: { startTime?: number } };

/** How long before the test's own timeout a wait gives up, in ms. */
const SPARE = 100;

/**
 * What `work` gives, or a failure that names it once the test's time is nearly up. Vitest names
 * only its own waits, and lets a test that timed out run on into the next one.
 */
export async function inTime<T>(task: Timed, what: string, work: Promise<T>): Promise<T> {
  // Made here, so its stack leads to the test that waits.
  const late = new Error(`${what} never came in the test's ${task.timeout}ms`);
  const spent = Date.now() - (task.result?.startTime ?? Date.now());
  let timer: ReturnType<typeof setTimeout> | undefined;
  const up = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(late), Math.max(0, task.timeout - spent - SPARE));
  });
  try {
    return await Promise.race([work, up]);
  } finally {
    clearTimeout(timer);
  }
}
