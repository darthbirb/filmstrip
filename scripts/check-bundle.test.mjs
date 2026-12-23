import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, posix } from "node:path";
import { after, describe, it } from "node:test";

import { BUILT, checkBundle, MARKER, MOCK } from "./check-bundle.mjs";

const REPO = join(import.meta.dirname, "..");
const DIRS = [];
after(() => {
  for (const dir of DIRS) rmSync(dir, { recursive: true, force: true });
});

const THROWS = `if (!command) throw new Error(\`${MARKER} "\${cmd}"\`);\n`;
const BUNDLE = {
  [`${BUILT}/index.html`]: '<script type="module" src="/assets/index-a1.js"></script>',
  [`${BUILT}/assets/index-a1.js`]: 'document.title="Filmstrip";',
};

function check(files) {
  const root = mkdtempSync(join(tmpdir(), "check-bundle-"));
  DIRS.push(root);
  for (const [file, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, file)), { recursive: true });
    writeFileSync(join(root, file), text);
  }
  return checkBundle(root);
}

describe("check:bundle", () => {
  it("passes a bundle without the dev mock", () => {
    assert.deepEqual(check({ [MOCK]: THROWS, ...BUNDLE }), { files: 2, failures: [] });
  });

  it("fails on the dev mock in any built file, a chunk of its own or the page itself", () => {
    for (const file of ["assets/mock-b2.js", "assets/deep/index-c3.mjs", "index.html"]) {
      const path = `${BUILT}/${file}`;
      const { failures } = check({ [MOCK]: THROWS, ...BUNDLE, [path]: `<script>${THROWS}` });
      assert.deepEqual(failures, [`${path}  carries the dev mock: it says "${MARKER}"`]);
    }
  });

  it("fails when there is no built script to look at", () => {
    const unbuilt = [`${BUILT}  holds no built script, so there is nothing to check`];
    assert.deepEqual(check({ [MOCK]: THROWS }).failures, unbuilt);
    const page = { [`${BUILT}/index.html`]: "<title>Filmstrip</title>" };
    assert.deepEqual(check({ [MOCK]: THROWS, ...page }).failures, unbuilt);
  });

  it("fails when the mock's code no longer says the text, or the mock has moved", () => {
    const stale = [`${MOCK}  no longer says "${MARKER}", the text that gives the mock away`];
    for (const source of [
      'throw new Error("no such command");\n',
      `// ${MARKER}\nthrow new Error("no such command");\n`,
      `/**\n * ${MARKER}\n */\nthrow new Error("no such command"); // ${MARKER}\n`,
    ]) {
      assert.deepEqual(check({ [MOCK]: source, ...BUNDLE }).failures, stale, source);
    }
    assert.deepEqual(check(BUNDLE).failures, stale);
  });

  it("finds the text in the mock as it is today", () => {
    const { failures } = check({ [MOCK]: readFileSync(join(REPO, MOCK), "utf8"), ...BUNDLE });
    assert.deepEqual(failures, []);
  });

  it("checks what the release builds, where the release takes it from", () => {
    const read = (file) => JSON.parse(readFileSync(join(REPO, file), "utf8"));
    const { beforeBuildCommand, frontendDist } = read("src-tauri/tauri.conf.json").build;
    assert.equal(
      read("package.json").scripts["check:bundle"],
      `${beforeBuildCommand} && node scripts/check-bundle.mjs`,
    );
    assert.equal(posix.join("src-tauri", frontendDist), BUILT);
  });
});
