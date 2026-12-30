import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, describe, it } from "node:test";

import {
  checkDesignTokens,
  checkPointers,
  DOCS,
  PROSE,
  PROSE_DIRS,
  SOURCE,
} from "./check-docs.mjs";

const DIRS = [];
after(() => {
  for (const dir of DIRS) rmSync(dir, { recursive: true, force: true });
});

function fixture(files, docs = DOCS) {
  const root = mkdtempSync(join(tmpdir(), "check-docs-"));
  DIRS.push(root);
  for (const dir of [...SOURCE, ...PROSE_DIRS.map(([d]) => d)]) {
    mkdirSync(join(root, dir), { recursive: true });
  }
  const all = {
    ...Object.fromEntries(PROSE.map((path) => [path, ""])),
    ...Object.fromEntries(Object.values(docs).map((path) => [path, "# Doc\n\n## Live\n"])),
    ...files,
  };
  for (const [file, text] of Object.entries(all)) {
    mkdirSync(dirname(join(root, file)), { recursive: true });
    writeFileSync(join(root, file), text);
  }
  return root;
}
const repo = (files, docs = DOCS) => checkPointers(fixture(files, docs), docs);

const LOCATIONS = [
  "docs/FEATURES.md",
  "CONTRIBUTING.md",
  "docs/design/BACKLOG.md",
  ".github/workflows/ci.yml",
  ".github/pull_request_template.md",
  ".githooks/commit-msg",
  ".claude/agents/reviewer.md",
  ".claude/skills/deliver/SKILL.md",
  ".claude/skills/deliver/reference.md",
  "src-tauri/Cargo.toml",
  "src-tauri/clippy.toml",
  ".cargo/config.toml",
  ".gitignore",
  "playwright.config.ts",
  "vite.config.ts",
  "vitest.config.ts",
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
      const dead = repo({ "README.md": `${pointer("DEVELOPMENT", "Gone")}\n` });
      assert.deepEqual(dead.failures, [noHeading("README.md:1", "DEVELOPMENT", "Gone")]);
      const live = repo({ "README.md": `${pointer("DEVELOPMENT", "Live")}\n` });
      assert.deepEqual(live.failures, []);
      assert.equal(live.pointers, 1);
    });
  }

  for (const doc of ["FEATURES", "CONTRIBUTING", "AGENTS", "WORKFLOW"]) {
    it(`resolves ${doc}.md through the map`, () => {
      const live = repo({ "AGENTS.md": `## Live\n\n${FORMS.plain(doc, "Live")}\n` });
      assert.deepEqual(live.failures, []);
      const dead = repo({ "AGENTS.md": `## Live\n\n${FORMS.plain(doc, "Gone")}\n` });
      assert.deepEqual(dead.failures, [noHeading("AGENTS.md:3", doc, "Gone")]);
    });
  }

  it("follows a doc moved by its line in the map", () => {
    const doc = "SCHEMA";
    const docs = { ...DOCS, [doc]: "db/SCHEMA.md" };
    const { failures } = repo(
      {
        "db/SCHEMA.md": "## Moved\n",
        [DOCS[doc]]: "## Stale\n",
        "src/a.ts": [
          `// ${FORMS.plain(doc, "Moved")}`,
          `// ${FORMS.plain(doc, "Stale")}`,
          `// ${FORMS.plain(`db/${doc}`, "Moved")}`,
          `// ${FORMS.plain(`docs/${doc}`, "Moved")}`,
          "",
        ].join("\n"),
      },
      docs,
    );
    assert.deepEqual(failures, [
      noHeading("src/a.ts:2", doc, "Stale"),
      `src/a.ts:4  ${doc}.md is db/SCHEMA.md, not docs/SCHEMA.md`,
    ]);
  });

  describe("a pointer that carries a path", () => {
    const doc = "DECISIONS";
    const wrongPath = (where, path) => `${where}  ${doc}.md is ${DOCS[doc]}, not ${path}`;
    const cases = [
      ["plain", "README.md", `docs/${doc}.md "Live"`, []],
      ["plain", "README.md", `src/${doc}.md "Live"`, [`src/${doc}.md`]],
      ["backticked", "README.md", `\`docs/${doc}.md\` "Live"`, []],
      ["backticked", "README.md", `\`./docs/${doc}.md\` "Live"`, []],
      ["backticked", "README.md", `\`src/${doc}.md\` "Live"`, [`src/${doc}.md`]],
      ["linked", "README.md", `[${doc}.md](docs/${doc}.md) "Live"`, []],
      ["linked", "README.md", `[${doc}.md](docs/${doc}.md#undo) "Live"`, []],
      ["linked", "docs/PRD.md", `[${doc}.md](${doc}.md) "Live"`, []],
      ["linked", "README.md", `[${doc}.md](docs/DESIGN.md) "Live"`, ["docs/DESIGN.md"]],
      ["linked", "docs/PRD.md", `[${doc}.md](docs/${doc}.md) "Live"`, [`docs/docs/${doc}.md`]],
    ];
    for (const [form, file, pointer, wrong] of cases) {
      it(`${wrong.length ? "fails" : "passes"} ${form}: ${pointer} in ${file}`, () => {
        const { pointers, failures } = repo({ [file]: `## Live\n\nsee ${pointer}.\n` });
        assert.equal(pointers, 1);
        assert.deepEqual(
          failures,
          wrong.map((path) => wrongPath(`${file}:3`, path)),
        );
      });
    }

    const unclean = [
      "https://github.com/darthbirb/filmstrip/blob/main/docs/",
      "~/",
      `\${ROOT}/docs/`,
    ];
    for (const prefix of unclean) {
      it(`still checks the heading after ${prefix}`, () => {
        const pointer = (title) => `see ${prefix}${doc}.md "${title}".\n`;
        const dead = repo({ "README.md": pointer("Gone") });
        assert.deepEqual(dead.failures, [noHeading("README.md:1", doc, "Gone")]);
        const live = repo({ "README.md": pointer("Live") });
        assert.deepEqual(live.failures, []);
        assert.equal(live.pointers, 1);
      });
    }
  });

  it("checks the design tokens against the design doc where the map puts it", () => {
    const css = ":root {\n  --color-ink: #111;\n}\n";
    const design = (ink) => `---\ncolors:\n  ink: "${ink}"\n---\n\n## Colors\n`;
    const at = "look/DESIGN.md";
    const root = (ink) => fixture({ "src/styles/app.css": css, [at]: design(ink) });
    assert.deepEqual(checkDesignTokens(root("#111"), at), []);
    assert.deepEqual(checkDesignTokens(root("#222"), at), [
      `${at}  colors.ink is #222, but app.css says #111`,
    ]);
  });

  it("fails on a wrong indent in the design doc's front matter", () => {
    const css = ":root {\n  --color-ink: #111;\n  --color-lit: #eee;\n}\n";
    const at = DOCS.DESIGN;
    for (const [indents, wrong] of [
      [["  ", "  "], []],
      [["  ", "    "], ["4  lit is indented by 4, not 2"]],
      [["    ", "  "], ["3  ink is indented by 4, not 2"]],
      [["  ", " "], ["4  lit is indented by 1, not 2"]],
    ]) {
      const [ink, lit] = indents;
      const design = `---\ncolors:\n${ink}ink: "#111"\n${lit}lit: "#eee"\n---\n`;
      const failures = checkDesignTokens(fixture({ "src/styles/app.css": css, [at]: design }));
      assert.deepEqual(
        failures,
        wrong.map((said) => `${at}:${said}`),
      );
    }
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
