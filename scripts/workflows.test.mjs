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

it("builds the production bundle on every CI run, and on Windows in the Frontend job", () => {
  const ci = readFileSync(join(WORKFLOWS, "ci.yml"), "utf8").replaceAll("\r\n", "\n");
  const jobs = Object.fromEntries(
    ci.split(/^ {2}(?=[\w-]+:$)/m).map((text) => [text.slice(0, text.indexOf(":")), text]),
  );
  for (const job of ["docs", "frontend"]) {
    const step = jobs[job].split(/^ {6}- /m).find((text) => /^ *run: .* check:bundle$/m.test(text));
    assert.ok(step, `${job} runs check:bundle`);
    assert.doesNotMatch(step, /^ *if:/m, `${job} never skips it`);
    assert.doesNotMatch(jobs[job], /continue-on-error/, `${job} fails when it fails`);
    for (const list of ["needs:", "for job in"]) {
      const names = new RegExp(`^ *${list}.*[ [,]${job}[\\],; ]`, "m");
      assert.match(jobs.gates, names, `${job} in the ${list} of Gates`);
    }
  }
  assert.match(jobs.docs, /^ {4}needs: passed$/m, "docs waits on no path rule");
  assert.match(jobs.frontend, /^ {4}runs-on: windows-latest$/m);
});
