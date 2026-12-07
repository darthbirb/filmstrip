import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, dirname, join } from "node:path";
import { after, describe, it } from "node:test";

const ROOT = join(import.meta.dirname, "..");
const HOOK = join(ROOT, ".githooks", "commit-msg");
// The shell Git runs hooks with; Git for Windows keeps the tools beside it off PATH.
const SHELL = execFileSync("git", ["var", "GIT_SHELL_PATH"], { encoding: "utf8" }).trim();
const ENV = { ...process.env, PATH: `${dirname(SHELL)}${delimiter}${process.env.PATH}` };
const DIR = mkdtempSync(join(tmpdir(), "commit-msg-"));
const MESSAGE = join(DIR, "COMMIT_EDITMSG");
after(() => rmSync(DIR, { recursive: true, force: true }));

function hook(message, ...args) {
  writeFileSync(MESSAGE, message);
  const run = spawnSync(SHELL, [HOOK, MESSAGE, ...args], { encoding: "utf8", env: ENV });
  assert.equal(run.error, undefined);
  return { passed: run.status === 0, stderr: run.stderr };
}
const title = (subject) => hook(`${subject}\n`, "title");

const REWRITTEN = [
  "fix(undo): report partial redos and drop stale Redo buttons",
  "fix(nav): shorten the Undo tooltip on the folded rail",
  "fix: say Sorting Box in Move to and search results",
  "fix(tags): keep the original error if reloading fails",
  "fix(pane): advance after a fast move to another drive",
  "test: check the kind each Add Sorting Source option adds",
  "fix: return focus after delete, rename and note edits",
  "fix: ignore repeated and held Delete and number keys",
  "refactor: share one keyboard shortcut ownership check",
  "docs: correct undo limits on drives without a Recycle Bin",
  "fix(db): cap the undo journal at 1,000 entries",
  "fix: update open views when a source is renamed",
  "fix: show a dialog when the app fails to start",
  "fix(jobs): match interrupted bin sends by item uuid",
];

describe("commit-msg", () => {
  it("accepts the rewritten subjects in the research notes", () => {
    for (const subject of REWRITTEN) assert.deepEqual(title(subject), { passed: true, stderr: "" });
  });

  it("accepts a breaking change and a subject with no scope", () => {
    assert.ok(title("feat(db)!: store tags in their own table").passed);
    assert.ok(title("ci: run the title check on edits").passed);
  });

  it("refuses an unknown type or scope, a capital after the colon, or no space after it", () => {
    for (const subject of [
      "feature: add a light theme",
      "fix(nope): show a dialog when the app fails to start",
      "fix(pane,grid): keep the selection",
      "fix: Fixed the dialog when the app fails to start",
      "fix:show a dialog when the app fails to start",
      " fix: show a dialog when the app fails to start",
    ]) {
      const { passed, stderr } = title(subject);
      assert.ok(!passed, subject);
      assert.match(stderr, /must read "type\(scope\): summary"/, subject);
    }
  });

  it("refuses a trailing full stop, a trailing or double space, and an issue number", () => {
    const cases = [
      ["fix: show a dialog when the app fails to start.", /without a full stop/],
      ["fix: show a dialog when the app fails to start ", /trailing or double space/],
      ["fix: show a dialog when the  app fails to start", /trailing or double space/],
      ["fix: say Sorting Box in the places #290 left", /numbers out of the subject/],
    ];
    for (const [subject, why] of cases) {
      const { passed, stderr } = title(subject);
      assert.ok(!passed, subject);
      assert.match(stderr, why, subject);
    }
  });

  it("refuses a first word that reports the change rather than making it", () => {
    for (const word of ["added", "fixes", "updating", "made", "improves", "renamed"]) {
      const { passed, stderr } = title(`fix(pane): ${word} the empty pane`);
      assert.ok(!passed, word);
      assert.match(stderr, new RegExp(`"${word}" reports a change`));
    }
    assert.ok(title("fix(pane): update the empty pane").passed);
  });

  it("allows 64 characters, counting characters rather than bytes", () => {
    const at = (length, end = "") => `fix: ${"a".repeat(length - 5 - end.length)}${end}`;
    assert.ok(title(at(64)).passed);
    assert.ok(title(at(64, "…›")).passed);
    for (const subject of [at(65), at(65, "…")]) {
      const { passed, stderr } = title(subject);
      assert.ok(!passed);
      assert.match(stderr, /the subject is 65 characters; keep it to 64/);
    }
  });

  it("reads only the first line", () => {
    const body = "A body runs past 64 characters, wrapped at 72, and ends in a full stop.";
    assert.ok(hook(`fix: show a dialog when the app fails to start\n\n${body}\n`).passed);
    assert.ok(hook("fix: show a dialog when the app fails to start").passed);
  });

  it("lets Git's own merges, reverts and fixups through a commit, never a title", () => {
    for (const subject of [
      "Merge branch 'main' into fix/pane-thumbnail-flash",
      'Revert "fix: show a dialog when the app fails to start"',
      "fixup! fix: show a dialog when the app fails to start",
      "squash! fix: show a dialog when the app fails to start",
      "amend! fix: show a dialog when the app fails to start",
    ]) {
      assert.ok(hook(`${subject}\n`).passed, subject);
      assert.ok(!title(subject).passed, subject);
    }
    assert.ok(title("revert: show a dialog when the app fails to start").passed);
  });

  it('lists the types and scopes CONTRIBUTING.md "Commits" lists', () => {
    const blocks = readFileSync(join(ROOT, "CONTRIBUTING.md"), "utf8").split(/\r?\n(?:- |\r?\n)/);
    const named = (bold) => {
      const bullet = blocks.find((block) => block.includes(bold));
      assert.ok(bullet, bold);
      return [...bullet.matchAll(/`([a-z0-9-]+)`/g)].map(([, name]) => name).sort();
    };
    const script = readFileSync(HOOK, "utf8");
    const listed = (name) => script.match(new RegExp(`^${name}='([^']+)'$`, "m"))?.[1].split("|");
    assert.deepEqual(listed("types")?.sort(), named("**Types:**"));
    assert.deepEqual(listed("scopes")?.sort(), named("**Scopes**"));
  });
});
