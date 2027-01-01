// For tests: what the app asks the backend while something runs, answered by the dev mock unless
// the test answers first.

type Internals = { invoke: (cmd: string, args?: unknown, options?: unknown) => Promise<unknown> };
const internals = () =>
  (window as unknown as { __TAURI_INTERNALS__: Internals }).__TAURI_INTERNALS__;

export type Invoke = (cmd: string, args?: unknown) => Promise<unknown>;

/**
 * The dev mock's own answer to a command, taken before `recording` runs, for a test that holds
 * one back.
 */
export const theMock = (): Invoke => internals().invoke;

/** Every command the app sends while `work` runs, answered as the dev mock answers it. */
export async function recording(
  work: (calls: [string, unknown][]) => Promise<unknown>,
  answer?: (cmd: string, args: unknown) => unknown,
) {
  const real = internals().invoke;
  const calls: [string, unknown][] = [];
  internals().invoke = (cmd, args, options) => {
    calls.push([cmd, args]);
    const answered = answer?.(cmd, args);
    return answered === undefined ? real(cmd, args, options) : Promise.resolve(answered);
  };
  try {
    await work(calls);
  } finally {
    internals().invoke = real;
  }
}

/** A command waiting on the test, which ends it when and how it likes, and sees it drawn. */
export type Held = {
  args: unknown;
  answer: (value: unknown) => Promise<void>;
  fail: () => Promise<void>;
};

/** Holds back every answer to one command while `work` runs, in the order they were asked for. */
export async function holding(cmd: string, work: (held: Held[]) => Promise<void>) {
  const held: Held[] = [];
  const drawn = () => new Promise<void>((resolve) => setTimeout(resolve, 50));
  await recording(
    () => work(held),
    (asked, args) => {
      if (asked !== cmd) return undefined;
      const { promise, resolve, reject } = Promise.withResolvers<unknown>();
      held.push({
        args,
        answer: (value) => {
          resolve(value);
          return drawn();
        },
        fail: () => {
          reject({ kind: "io", reason: { kind: "busy" } });
          return drawn();
        },
      });
      return promise;
    },
  );
}
