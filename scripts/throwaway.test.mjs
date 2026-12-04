import assert from "node:assert/strict";
import { it } from "node:test";

it("fails on purpose in the docs job", () => {
  assert.fail("deliberately failing");
});
