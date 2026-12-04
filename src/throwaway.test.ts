import { expect, it } from "vitest";

it("fails on purpose in the frontend job", () => {
  expect("deliberately failing").toBe("passing");
});
