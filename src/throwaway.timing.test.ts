import { expect, it } from "vitest";

it("fails on purpose in the frontend-timing job", () => {
  expect("deliberately failing").toBe("passing");
});
