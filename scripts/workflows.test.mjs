import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { it } from "node:test";

const WORKFLOWS = join(import.meta.dirname, "..", ".github", "workflows");

it("starts no workflow on pull_request_target, which GitHub blocks on public repositories", () => {
  for (const name of readdirSync(WORKFLOWS).filter((file) => /\.ya?ml$/.test(file))) {
    const code = readFileSync(join(WORKFLOWS, name), "utf8")
      .split(/\r?\n/)
      .map((line) => line.replace(/#.*$/, ""));
    assert.ok(!code.some((line) => line.includes("pull_request_target")), name);
  }
});
