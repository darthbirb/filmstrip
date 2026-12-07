import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, describe, it } from "node:test";

import { checkPointers, DOCS, PROSE_DIRS, SOURCE } from "./check-docs.mjs";

const DIRS = [];
after(() => {
  for (const dir of DIRS) rmSync(dir, { recursive: true, force: true });
});

function repo(files) {
  const root = mkdtempSync(join(tmpdir(), "check-docs-"));
  DIRS.push(root);
  for (const dir of [...SOURCE, ...PROSE_DIRS.map(([d]) => d)]) {
    mkdirSync(join(root, dir), { recursive: true });
  }
  const all = {
    "CLAUDE.md": "",
    "README.md": "",
    "src-tauri/clippy.toml": "",
    ...Object.fromEntries(Object.values(DOCS).map((path) => [path, "# Doc\n\n## Live\n"])),
    ...files,
  };
  for (const [file, text] of Object.entries(all)) {
    mkdirSync(dirname(join(root, file)), { recursive: true });
    writeFileSync(join(root, file), text);
  }
  return checkPointers(root);
}

const LOCATIONS = [
  "docs/FEATURES.md",
  "CONTRIBUTING.md",
  "docs/design/BACKLOG.md",
  ".github/workflows/ci.yml",
  ".github/pull_request_template.md",
  ".githooks/commit-msg",
  ".claude/agents/reviewer.md",
  ".claude/skills/deliver/SKILL.md",
  ".claude/skills/deliver/porting.md",
  "src-tauri/clippy.toml",
];

const FORMS = {
  plain: (doc, title) => `see ${doc}.md "${title}".`,
  backticked: (doc, title) => `see \`docs/${doc}.md\` "${title}".`,
  linked: (doc, title) => `see [${doc}.md](docs/${doc}.md) "${title}".`,
  escaped: (doc, title) => `echo "see ${doc}.md \\"${title}\\""`,
};
const noHeading = (where, doc, title) => `${where}  no heading ${doc}.md "${title}"`;

describe("check:docs pointers", () => {
  for (const file of LOCATIONS) {
    it(`fails on a dead pointer in ${file}`, () => {
      const { failures } = repo({
        [file]: `# Doc\n\n## Live\n\n${FORMS.plain("DECISIONS", "Gone")}\n`,
      });
      assert.deepEqual(failures, [noHeading(`${file}:5`, "DECISIONS", "Gone")]);
    });

    it(`passes a live pointer in ${file}`, () => {
      const { pointers, failures } = repo({
        [file]: `# Doc\n\n## Live\n\n${FORMS.plain("DECISIONS", "Live")}\n`,
      });
      assert.deepEqual(failures, []);
      assert.equal(pointers, 1);
    });
  }

  for (const [form, pointer] of Object.entries(FORMS)) {
    it(`checks the ${form} form`, () => {
      const dead = repo({ "src/a.ts": `// ${pointer("DEVELOPMENT", "Gone")}\n` });
      assert.deepEqual(dead.failures, [noHeading("src/a.ts:1", "DEVELOPMENT", "Gone")]);
      const live = repo({ "src/a.ts": `// ${pointer("DEVELOPMENT", "Live")}\n` });
      assert.deepEqual(live.failures, []);
      assert.equal(live.pointers, 1);
    });
  }

  for (const doc of ["FEATURES", "CONTRIBUTING", "AGENTS"]) {
    it(`resolves ${doc}.md through the map`, () => {
      const live = repo({ "AGENTS.md": `## Live\n\n${FORMS.plain(doc, "Live")}\n` });
      assert.deepEqual(live.failures, []);
      const dead = repo({ "AGENTS.md": `## Live\n\n${FORMS.plain(doc, "Gone")}\n` });
      assert.deepEqual(dead.failures, [noHeading("AGENTS.md:3", doc, "Gone")]);
    });
  }

  it("reads a doc's headings from the path the map gives", () => {
    const { failures } = repo({
      [DOCS.SCHEMA]: "## Lifecycle\n",
      "src/a.ts": `// ${FORMS.plain("SCHEMA", "Lifecycle")} ${FORMS.plain("SCHEMA", "Live")}\n`,
    });
    assert.deepEqual(failures, [noHeading("src/a.ts:1", "SCHEMA", "Live")]);
  });

  it("leaves the vendored skills and the drawn sheets alone", () => {
    const dead = FORMS.plain("DECISIONS", "Gone");
    const { pointers, failures } = repo({
      ".claude/skills/design-taste/SKILL.md": dead,
      ".claude/skills/web-design-guidelines/SKILL.md": dead,
      "docs/design/pane.dc.html": dead,
    });
    assert.deepEqual(failures, []);
    assert.equal(pointers, 0);
  });

  it("fails on a pointer that wraps onto the next line", () => {
    const doc = "DECISIONS";
    const { failures } = repo({ ".github/workflows/ci.yml": `# ${doc}.md "The\n# pane"\n` });
    assert.deepEqual(failures, [
      `.github/workflows/ci.yml:1  pointer wraps onto the next line: ${doc}.md "The`,
    ]);
  });
});
