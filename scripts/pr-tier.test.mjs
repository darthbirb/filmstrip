import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { describe, it } from "node:test";

import { jobsOf, tierOf } from "./pr-tier.mjs";

const changed = (filename, additions, deletions = 0, extra = {}) => ({
  filename,
  status: "modified",
  additions,
  deletions,
  ...extra,
});
const one = (filename) => changed(filename, 1, 1);

const PR_332 = [
  changed("docs/DESIGN.md", 3, 3),
  changed("docs/design/artboards.dc.html", 8, 8),
  one("src-tauri/src/commands.rs"),
  one("src-tauri/src/db/items.rs"),
  one("src-tauri/src/error.rs"),
  one("src-tauri/src/fs/binless.rs"),
  changed("src-tauri/src/fs/empty.rs", 3, 3),
  changed("src-tauri/src/fs/folders.rs", 2, 2),
  changed("src-tauri/src/fs/recycle.rs", 3, 3),
  one("src-tauri/src/fs/redo.rs"),
  one("src-tauri/src/jobs/kinds.rs"),
  changed("src/app/navigation/Foot.tsx", 2, 1),
  one("src/app/navigation/foot-slot.ts"),
  changed("src/app/navigation/foot.test.tsx", 19),
  one("src/app/pane/no-bin.tsx"),
  one("src/app/settings/Trash.tsx"),
  changed("src/app/undo/undo.test.tsx", 4, 3),
  changed("src/dev/mock.ts", 5, 5),
  one("src/ipc/bindings/DeleteReport.ts"),
  one("src/ipc/bindings/GoneReport.ts"),
];

const PR_326 = [
  changed("docs/DECISIONS.md", 10, 6),
  changed("src-tauri/src/db/jobs.rs", 12),
  changed("src-tauri/src/jobs/mod.rs", 127, 30),
  changed("src-tauri/src/jobs/worker.rs", 4),
  changed("src/app/pane/going.test.ts", 45),
  changed("src/app/pane/going.ts", 14, 7),
  changed("src/app/pane/move-on.test.tsx", 38, 1),
  changed("src/app/pane/move-picker.tsx", 4, 10),
];

const SMALL_INTERFACE = [
  changed("src/app/navigation/Rail.tsx", 3, 2),
  changed("src/app/navigation/rail.test.tsx", 24),
];

describe("tierOf", () => {
  it("puts a docs-only pull request in docs", () => {
    const files = [changed("docs/PRODUCT.md", 6, 2), changed("README.md", 1, 1)];
    assert.deepEqual(tierOf(files), { tier: "docs", reasons: ["every path is docs"] });
  });

  it("puts a small src/app change with its test in light", () => {
    assert.equal(tierOf(SMALL_INTERFACE).tier, "light");
  });

  it("puts one-line edits in src-tauri/src/fs, as #332 made, in standard", () => {
    const { tier, reasons } = tierOf(PR_332);
    assert.equal(tier, "standard");
    assert.ok(
      reasons.includes("src-tauri/src/fs/recycle.rs handles the user's files or the index"),
    );
  });

  it("puts a rework of the job runner, as #326 made, in deep", () => {
    assert.deepEqual(tierOf(PR_326), {
      tier: "deep",
      reasons: ["143 changed lines in file-handling or index code"],
    });
  });

  it("puts any edit to a workflow in deep", () => {
    const { tier, reasons } = tierOf([changed(".github/workflows/ci.yml", 1)]);
    assert.equal(tier, "deep");
    assert.deepEqual(reasons, [".github/workflows/ci.yml is review or CI machinery"]);
  });

  it("puts the commit hook the Title check runs in deep, and the other hook in standard", () => {
    assert.deepEqual(tierOf([one(".githooks/commit-msg")]), {
      tier: "deep",
      reasons: [".githooks/commit-msg is review or CI machinery"],
    });
    assert.equal(tierOf([one(".githooks/pre-commit")]).tier, "standard");
  });

  it("raises a docs pull request labelled tier:deep to deep", () => {
    const { tier, reasons } = tierOf([changed("docs/PRD.md", 2, 2)], ["tier:deep", "ready"]);
    assert.equal(tier, "deep");
    assert.deepEqual(reasons, ["labelled tier:deep"]);
  });

  it("never lowers a tier for a label", () => {
    assert.equal(tierOf(SMALL_INTERFACE, ["tier:docs"]).tier, "light");
    assert.equal(tierOf(PR_326, ["tier:light"]).tier, "deep");
  });

  it("puts a path no rule knows in standard at least", () => {
    for (const path of ["vite.config.ts", "notes.txt", "AGENTS.md", ".claude/skills/x/SKILL.md"]) {
      assert.equal(tierOf([changed(path, 1)]).tier, "standard", path);
    }
  });

  it("puts the docs that set how pull requests are built and reviewed in standard", () => {
    for (const path of ["docs/WORKFLOW.md", "docs/DEVELOPMENT.md", "CONTRIBUTING.md"]) {
      assert.equal(tierOf([changed(path, 1, 1)]).tier, "standard", path);
    }
  });

  it("puts the IPC layer in standard", () => {
    assert.equal(tierOf([one("src/ipc/commands.ts")]).tier, "standard");
  });

  it("puts interface work over 150 changed lines in standard", () => {
    const files = [
      changed("src/app/grid/Grid.tsx", 151, 20),
      changed("src/app/grid/grid.test.tsx", 400),
    ];
    assert.equal(tierOf(files).tier, "standard");
    assert.equal(tierOf([changed("src/app/grid/Grid.tsx", 150, 20)]).tier, "light");
  });

  it("puts a new or removed source file in standard, but not a new test", () => {
    const added = changed("src/app/grid/Band.tsx", 30, 0, { status: "added" });
    const removed = changed("src/app/grid/Old.tsx", 0, 30, { status: "removed" });
    const test = changed("src/app/grid/band.test.tsx", 30, 0, { status: "added" });
    assert.equal(tierOf([added]).tier, "standard");
    assert.equal(tierOf([removed]).tier, "standard");
    assert.equal(tierOf([test, ...SMALL_INTERFACE]).tier, "light");
  });

  it("puts a renamed or new file among the user's files in deep", () => {
    const renamed = changed("src-tauri/src/fs/move.rs", 0, 0, {
      status: "renamed",
      previous_filename: "src-tauri/src/fs/relocate.rs",
    });
    assert.equal(tierOf([renamed]).tier, "deep");
    const added = changed("src-tauri/src/jobs/sweep.rs", 12, 0, { status: "added" });
    assert.equal(tierOf([added]).tier, "deep");
  });

  it("puts any migration in deep", () => {
    assert.equal(tierOf([one("src-tauri/src/db/migrations/0007_tags.sql")]).tier, "deep");
  });

  it("puts a new dependency in deep, and a version bump in standard", () => {
    const added = changed("package.json", 1, 0, {
      patch:
        '@@ -20,6 +20,7 @@\n   "dependencies": {\n+    "left-pad": "1.3.0",\n     "react": "19.3.1",',
    });
    assert.deepEqual(tierOf([added]), {
      tier: "deep",
      reasons: ["package.json adds the dependency left-pad"],
    });
    const bumped = changed("src-tauri/Cargo.toml", 1, 1, {
      patch: '@@ -10,3 +10,3 @@\n-serde = { version = "1.0.1" }\n+serde = { version = "1.0.2" }',
    });
    assert.equal(tierOf([bumped]).tier, "standard");
    const script = changed("package.json", 1, 0, {
      patch: '@@ -9,3 +9,4 @@\n+    "test:scripts": "node --test scripts/*.test.mjs",',
    });
    assert.equal(tierOf([script]).tier, "standard");
  });
});

describe("jobsOf", () => {
  const none = { frontend: false, "frontend-timing": false, rust: false, "worktree-script": false };
  const every = { frontend: true, "frontend-timing": true, rust: true, "worktree-script": true };

  it("needs no job for docs and skills", () => {
    const files = ["docs/PRD.md", "README.md", ".claude/skills/queue/SKILL.md"];
    assert.deepEqual(jobsOf(files.map(one)), none);
  });

  it("needs every job for the classifier, since it decides which run", () => {
    assert.deepEqual(jobsOf([one("scripts/pr-tier.mjs")]), every);
    assert.deepEqual(jobsOf([one("scripts/pr-tier.test.mjs")]), every);
  });

  it("needs no job for the Git hooks and the script tests, which the docs job runs", () => {
    for (const path of [
      ".githooks/commit-msg",
      ".githooks/pre-commit",
      "scripts/commit-msg.test.mjs",
      "scripts/workflows.test.mjs",
    ]) {
      assert.deepEqual(jobsOf([one(path)]), none, path);
    }
  });

  it("needs frontend for interface code, and frontend-timing only for the pane's", () => {
    assert.deepEqual(jobsOf([one("src/app/grid/Grid.tsx")]), { ...none, frontend: true });
    assert.deepEqual(jobsOf([one("tests/clock.ts")]), { ...none, frontend: true });
    const page = { ...none, frontend: true, "frontend-timing": true };
    for (const path of [
      "src/app/pane/keep-time.ts",
      "src/app/pane/PaneSet.tsx",
      "src/dev/set-bench.tsx",
      "src/dev/media.ts",
      "src/dev/test-setup.ts",
      "src/styles/app.css",
      "tests/footage.ts",
      "tests/browser.ts",
      "vitest.config.ts",
    ]) {
      assert.deepEqual(jobsOf([one(path)]), page, path);
    }
  });

  it("needs frontend-timing for every path DEVELOPMENT.md lists for it", () => {
    const docs = readFileSync(join(import.meta.dirname, "../docs/DEVELOPMENT.md"), "utf8");
    const list = docs.match(/what runs them:([\s\S]+?)A slowdown from/);
    assert.ok(list, 'the list in DEVELOPMENT.md "Tests"');
    const paths = [...list[1].matchAll(/`([^`]+)`/g)].map(([, path]) => path);
    assert.ok(paths.length >= 10, paths.join(", "));
    for (const path of paths) {
      const sample = path.endsWith("/") ? `${path}x.ts` : path;
      assert.equal(jobsOf([one(sample)])["frontend-timing"], true, path);
    }
  });

  it("needs frontend-timing for what the timing tests run on, the install and ffmpeg among it", () => {
    for (const path of [
      "src/dev/frame-rate.ts",
      "package.json",
      "pnpm-lock.yaml",
      "vite.config.ts",
      ".nvmrc",
      "scripts/fetch-ffmpeg.ps1",
    ]) {
      assert.equal(jobsOf([one(path)])["frontend-timing"], true, path);
    }
  });

  it("needs frontend, which builds the bundle on Windows, for a lockfile alone and all it builds", () => {
    for (const path of [
      "pnpm-lock.yaml",
      "package.json",
      "pnpm-workspace.yaml",
      ".npmrc",
      ".nvmrc",
      "vite.config.ts",
      "tsconfig.json",
      "index.html",
      "public/icon.svg",
      "src/main.tsx",
      "src/dev/mock/index.ts",
      "src/styles/app.css",
    ]) {
      assert.equal(jobsOf([one(path)]).frontend, true, path);
    }
    assert.deepEqual(jobsOf([one("scripts/check-bundle.mjs")]), { ...none, frontend: true });
  });

  it("needs only the job that runs a test file, as the docs job typechecks every one", () => {
    assert.deepEqual(jobsOf([one("src/app/grid/grid.test.tsx")]), { ...none, frontend: true });
    assert.deepEqual(jobsOf([one("tests/e2e/zoom.spec.ts")]), { ...none, frontend: true });
    assert.deepEqual(jobsOf([one("src/app/grid/grid.timing.test.tsx")]), {
      ...none,
      "frontend-timing": true,
    });
    assert.deepEqual(jobsOf([one("src/app/pane/set-frame-rate.timing.test.tsx")]), {
      ...none,
      "frontend-timing": true,
    });
  });

  it("needs no job for the perf tests, which no gate runs", () => {
    assert.deepEqual(jobsOf([one("src/app/pane/phone-footage.perf.test.tsx")]), none);
    assert.deepEqual(jobsOf([one("vitest.perf.config.ts")]), none);
  });

  it("needs rust for Rust, and frontend and rust for the bindings", () => {
    assert.deepEqual(jobsOf([one("src-tauri/src/fs/trash.rs")]), { ...none, rust: true });
    assert.deepEqual(jobsOf([one("src/ipc/bindings/Item.ts")]), {
      ...none,
      frontend: true,
      rust: true,
    });
  });

  it("needs rust for the files Rust tests read outside src-tauri", () => {
    const both = { ...none, frontend: true, rust: true };
    assert.deepEqual(jobsOf([one("src/ipc/commands.ts")]), both);
    assert.deepEqual(jobsOf([one("tests/fixtures/reason-sentences.json")]), both);
    assert.deepEqual(jobsOf([one("package.json")]), every);
  });

  it("needs rust for every file an include_str! in src-tauri/src reaches outside it", () => {
    const root = join(import.meta.dirname, "..");
    const src = join(root, "src-tauri/src");
    const outside = [];
    for (const entry of readdirSync(src, { recursive: true, withFileTypes: true })) {
      if (!entry.isFile() || !entry.name.endsWith(".rs")) continue;
      const file = join(entry.parentPath, entry.name);
      for (const [, target] of readFileSync(file, "utf8").matchAll(
        /include_(?:str|bytes)!\("([^"]+)"\)/g,
      )) {
        const path = relative(root, join(dirname(file), target)).replaceAll("\\", "/");
        if (!path.startsWith("src-tauri/")) outside.push(path);
      }
    }
    assert.ok(outside.length >= 4, `found ${outside.join(", ")}`);
    for (const path of outside) assert.equal(jobsOf([one(path)]).rust, true, path);
  });

  it("needs the worktree-script job for the script and what Vite reads", () => {
    assert.deepEqual(jobsOf([one("scripts/review-worktree.sh")]), {
      ...none,
      "worktree-script": true,
    });
    assert.deepEqual(jobsOf([one("vite.config.ts")]), { ...every, rust: false });
  });

  it("needs every job for a path no rule knows, a workflow among them", () => {
    assert.deepEqual(jobsOf([one(".github/workflows/ci.yml")]), every);
    assert.deepEqual(jobsOf([one("docs/PRD.md"), one(".nvmrc")]), every);
  });

  it("reads the old path of a renamed file too", () => {
    const renamed = changed("docs/old-notes.md", 0, 0, {
      status: "renamed",
      previous_filename: "src/app/notes.md",
    });
    assert.deepEqual(jobsOf([renamed]).frontend, true);
  });
});
