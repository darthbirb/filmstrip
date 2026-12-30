// Fails on a doc pointer to no heading, a comment block over MAX_COMMENT_LINES, DESIGN.md's
// tokens disagreeing with app.css, and biome.json's schema naming another Biome than the pin.
// DEVELOPMENT.md "Keeping the docs true".
import { readdirSync, readFileSync } from "node:fs";
import { join, posix, relative } from "node:path";

const ROOT = join(import.meta.dirname, "..");
export const DOCS = {
  AGENTS: "AGENTS.md",
  CONTRIBUTING: "CONTRIBUTING.md",
  ARCHITECTURE: "docs/ARCHITECTURE.md",
  PRD: "docs/PRD.md",
  PRODUCT: "docs/PRODUCT.md",
  FEATURES: "docs/FEATURES.md",
  DECISIONS: "docs/DECISIONS.md",
  DEVELOPMENT: "docs/DEVELOPMENT.md",
  WORKFLOW: "docs/WORKFLOW.md",
  SCHEMA: "docs/SCHEMA.md",
  DESIGN: "docs/DESIGN.md",
};
const MAX_COMMENT_LINES = 3;
export const SOURCE = ["src", "src-tauri/src", "tests", "scripts"];
const GENERATED = ["src/ipc/bindings"];
const VENDORED = [".claude/skills/design-taste", ".claude/skills/web-design-guidelines"];
export const PROSE_DIRS = [
  [".github", () => true],
  [".githooks", () => true],
  [".claude/agents", () => true],
  [".claude/skills", (file) => !VENDORED.some((v) => file.startsWith(`${v}/`))],
  ["docs/design", (file) => file.endsWith(".md")],
];
export const PROSE = [
  "CLAUDE.md",
  "README.md",
  "src-tauri/Cargo.toml",
  "src-tauri/clippy.toml",
  ".cargo/config.toml",
  ".gitignore",
  "playwright.config.ts",
  "vite.config.ts",
  "vitest.config.ts",
];

const pointerPattern = (docs) =>
  new RegExp(
    String.raw`(?:(?<![\w./-])((?:[\w.-]+/)+)|\b)(${Object.keys(docs).join("|")})\.md(?:\`|\]\(([^)\s]*)\))? \\?"([^"\\\n]*)(\\?"|)`,
    "g",
  );

/** The paths a pointer names its doc by: one written before the name, one in a link. */
function pathsNamed(file, prefix, doc, link) {
  const paths = [];
  if (prefix) paths.push(posix.normalize(`${prefix}${doc}.md`));
  const target = link?.split("#")[0];
  if (target && !/^[a-z]+:/i.test(target)) {
    paths.push(posix.normalize(posix.join(posix.dirname(file), target)));
  }
  return paths;
}

export function filesIn(root, dir) {
  return readdirSync(join(root, dir), { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => relative(root, join(entry.parentPath, entry.name)).replaceAll("\\", "/"));
}

function sourceFiles(root) {
  return SOURCE.flatMap((dir) => filesIn(root, dir)).filter(
    (file) => !GENERATED.some((g) => file.startsWith(`${g}/`)),
  );
}

const reader = (root) => (file) => readFileSync(join(root, file), "utf8").replaceAll("\r\n", "\n");

/** Every doc pointer under `root` that names no heading or a stale path, and how many were read. */
export function checkPointers(root = ROOT, docs = DOCS) {
  const read = reader(root);
  const pointer = pointerPattern(docs);
  const headings = new Map(
    Object.entries(docs).map(([doc, path]) => {
      const titles = [...read(path).matchAll(/^#{2,3} (.+)$/gm)].map((m) => m[1].trim());
      return [doc, new Set(titles)];
    }),
  );
  const files = [
    ...sourceFiles(root),
    ...PROSE_DIRS.flatMap(([dir, keep]) => filesIn(root, dir).filter(keep)),
    ...PROSE,
    ...Object.values(docs),
  ];
  const failures = [];
  let pointers = 0;
  for (const file of files) {
    read(file)
      .split("\n")
      .forEach((line, index) => {
        for (const [, prefix, doc, link, title, closed] of line.matchAll(pointer)) {
          pointers++;
          const where = `${file}:${index + 1}`;
          for (const path of pathsNamed(file, prefix, doc, link)) {
            if (path !== docs[doc])
              failures.push(`${where}  ${doc}.md is ${docs[doc]}, not ${path}`);
          }
          if (!closed)
            failures.push(`${where}  pointer wraps onto the next line: ${doc}.md "${title}`);
          else if (!headings.get(doc).has(title))
            failures.push(`${where}  no heading ${doc}.md "${title}"`);
        }
      });
  }
  return { pointers, failures };
}

const read = reader(ROOT);
const failures = [];

function commentMarker(file) {
  if (file.endsWith(".sql")) return /^\s*--/;
  if (/\.(rs|ts|tsx|mjs|js)$/.test(file)) return /^\s*\/\//;
  return null;
}

function checkCommentLength(file, text) {
  const marker = commentMarker(file);
  if (!marker) return;
  let start = 0;
  let run = 0;
  [...text.split("\n"), ""].forEach((line, index) => {
    if (marker.test(line)) {
      if (run === 0) start = index + 1;
      run++;
      return;
    }
    if (run > MAX_COMMENT_LINES) {
      failures.push(`${file}:${start}  comment runs ${run} lines (at most ${MAX_COMMENT_LINES})`);
    }
    run = 0;
  });
}

/** The base look's tokens: every `:root` and `@theme static` block, with var() resolved. */
function cssTokens(read) {
  const css = read("src/styles/app.css").replace(/\/\*[\s\S]*?\*\//g, "");
  const raw = new Map();
  for (const [, body] of css.matchAll(/(?:^|\n)(?::root|@theme static)\s*\{([^}]*)\}/g)) {
    for (const [, name, value] of body.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)) {
      raw.set(name, value.trim());
    }
  }
  const resolve = (value, depth = 0) =>
    depth > 8
      ? value
      : value.replace(/var\((--[\w-]+)\)/g, (whole, name) =>
          raw.has(name) ? resolve(raw.get(name), depth + 1) : whole,
        );
  return new Map([...raw].map(([name, value]) => [name, resolve(value)]));
}

/** The front matter's nested maps, as far as DESIGN.md uses YAML: keys, maps and scalars. */
function frontMatter(text, path, failures) {
  const block = text.match(/^---\n([\s\S]*?)\n---\n/)?.[1] ?? "";
  const root = {};
  const stack = [{ indent: -1, node: root }];
  for (const [at, line] of block.split("\n").entries()) {
    const entry = line.trim().match(/^([^:#]+):\s*(.*)$/);
    if (!entry) continue;
    const indent = line.length - line.trimStart().length;
    while (stack.at(-1).indent >= indent) stack.pop();
    const parent = stack.at(-1).node;
    const [, key, value] = entry;
    const expected = 2 * (stack.length - 1);
    if (indent !== expected) {
      failures.push(`${path}:${at + 2}  ${key} is indented by ${indent}, not ${expected}`);
    }
    if (value === "") {
      parent[key] = {};
      stack.push({ indent, node: parent[key] });
    } else {
      parent[key] = value.replace(/^"(.*)"$/, "$1");
    }
  }
  return root;
}

const same = (a, b) =>
  a.replace(/\s+/g, " ").toLowerCase() === b.replace(/\s+/g, " ").toLowerCase();
const firstFamily = (value) =>
  value
    .split(",")[0]
    .trim()
    .replace(/^"(.*)"$/, "$1");

/** Where the design doc at `path` under `root` and app.css's tokens disagree. */
export function checkDesignTokens(root = ROOT, path = DOCS.DESIGN) {
  const read = reader(root);
  const tokens = cssTokens(read);
  const failures = [];
  const design = frontMatter(read(path), path, failures);
  const documented = new Set();
  const expect = (where, name, stated) => {
    documented.add(name);
    const actual = tokens.get(name);
    if (actual === undefined) failures.push(`${path}  ${where} is not in app.css (${name})`);
    else if (!same(actual, stated))
      failures.push(`${path}  ${where} is ${stated}, but app.css says ${actual}`);
  };

  const groups = { colors: "--color-", rounded: "--radius-", spacing: "--spacing-" };
  for (const [group, prefix] of Object.entries(groups)) {
    for (const [key, value] of Object.entries(design[group] ?? {})) {
      expect(`${group}.${key}`, prefix + key, value);
    }
  }
  const families = new Set(
    [...tokens]
      .filter(([name]) => name.startsWith("--font-"))
      .map(([, value]) => firstFamily(value)),
  );
  const fields = {
    fontSize: "",
    lineHeight: "--line-height",
    fontWeight: "--font-weight",
    letterSpacing: "--letter-spacing",
  };
  for (const [key, style] of Object.entries(design.typography ?? {})) {
    for (const [field, suffix] of Object.entries(fields)) {
      if (style[field] !== undefined)
        expect(`typography.${key}.${field}`, `--text-${key}${suffix}`, style[field]);
    }
    if (!families.has(style.fontFamily)) {
      failures.push(`${path}  typography.${key}.fontFamily is no --font-* family in app.css`);
    }
  }
  for (const name of tokens.keys()) {
    if (/^--(color|radius|spacing|text)-/.test(name) && !documented.has(name)) {
      failures.push(`${path}  does not list ${name}`);
    }
  }
  for (const [component, properties] of Object.entries(design.components ?? {})) {
    for (const [property, value] of Object.entries(properties)) {
      for (const [, group, key] of value.matchAll(/\{(\w+)\.([\w-]+)\}/g)) {
        if (design[group]?.[key] === undefined) {
          failures.push(`${path}  components.${component}.${property} names no {${group}.${key}}`);
        }
      }
    }
  }
  return failures;
}

function checkBiomeSchema() {
  const pinned = JSON.parse(read("package.json")).devDependencies["@biomejs/biome"];
  const schema = JSON.parse(read("biome.json")).$schema;
  const expected = `https://biomejs.dev/schemas/${pinned}/schema.json`;
  if (schema !== expected) {
    failures.push(`biome.json  $schema is ${schema}, but package.json pins Biome ${pinned}`);
  }
}

if (import.meta.main) {
  const checked = checkPointers();
  failures.push(...checked.failures);
  for (const file of sourceFiles(ROOT)) checkCommentLength(file, read(file));
  failures.push(...checkDesignTokens());
  checkBiomeSchema();

  for (const failure of failures) console.error(failure);
  console.log(`${checked.pointers} pointers checked, ${failures.length} problems`);
  process.exit(failures.length ? 1 : 0);
}
