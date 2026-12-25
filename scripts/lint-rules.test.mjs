import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, it } from "node:test";

const REPO = join(import.meta.dirname, "..");
const BIOME = createRequire(import.meta.url).resolve("@biomejs/biome/bin/biome");
const RULE = "lint/style/noRestrictedImports";
const READ = "lint/suspicious/noDebugger";

const root = mkdtempSync(join(tmpdir(), "lint-rules-"));
after(() => rmSync(root, { recursive: true, force: true }));

const IMPORTS = [
  'import "./dev/mock";',
  'import { SOURCES } from "../../dev/mock/library";',
  'import type { Handlers } from "@/dev/mock/library";',
  'export * from "../dev/mock/state";',
  'export const later = () => import("../dev/mock");',
];
const REFUSED = ["src/a.ts", "src/app/a.ts", "src/app/pane/a.tsx", "src/ipc/a.ts", "src/ui/a.tsx"];
const ALLOWED = [
  "src/main.tsx",
  "src/dev/a.tsx",
  "src/dev/mock/a.ts",
  "src/app/a.test.ts",
  "src/app/pane/a.test.tsx",
  "src/app/pane/a.timing.test.tsx",
  "tests/e2e/a.spec.ts",
];

it("refuses an import of the dev mock from app code alone, by biome.json as it is", () => {
  for (const file of ["biome.json", "lint", ".gitignore"]) {
    cpSync(join(REPO, file), join(root, file), { recursive: true });
  }
  for (const file of [...REFUSED, ...ALLOWED]) {
    mkdirSync(dirname(join(root, file)), { recursive: true });
    writeFileSync(join(root, file), [...IMPORTS, "debugger;", ""].join("\n"));
  }
  const args = [BIOME, "lint", "--reporter=json", "--max-diagnostics=none"];
  const { stdout, stderr } = spawnSync(process.execPath, args, { cwd: root, encoding: "utf8" });
  assert.ok(stdout, stderr);
  const { diagnostics } = JSON.parse(stdout);
  const found = (rule) =>
    diagnostics
      .filter(({ category, severity }) => category === rule && severity === "error")
      .map(({ location }) => `${location.path.replaceAll("\\", "/")}:${location.start.line}`)
      .sort();
  const lines = (files, numbers) =>
    files.flatMap((file) => numbers.map((number) => `${file}:${number}`)).sort();
  const imports = IMPORTS.map((_, index) => index + 1);
  assert.deepEqual(found(READ), lines([...REFUSED, ...ALLOWED], [IMPORTS.length + 1]));
  assert.deepEqual(found(RULE), lines(REFUSED, imports));
});
