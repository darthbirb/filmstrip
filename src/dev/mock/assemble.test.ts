import { expect, test } from "vitest";

import { assemble } from ".";

test("assembling the dev mock's commands keeps each area's", () => {
  const commands = assemble({ one: () => 1 }, { two: () => 2 });
  expect(Object.keys(commands)).toEqual(["one", "two"]);
});

test("assembling the dev mock's commands throws on a command two areas answer", () => {
  expect(() => assemble({ undo_last: () => null }, { undo_last: () => null })).toThrow(
    /"undo_last" twice/,
  );
});
