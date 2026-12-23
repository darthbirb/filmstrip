// Fails when the built frontend carries the dev mock, and when it could not tell: nothing is
// built, or the mock no longer says the text looked for. DEVELOPMENT.md "Seeing the app".
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { filesIn } from "./check-docs.mjs";

const ROOT = join(import.meta.dirname, "..");
export const BUILT = "dist";
export const MOCK = "src/dev/mock/index.ts";
/** From the error the mock throws at a command it does not know: a minifier keeps an error's text. */
export const MARKER = "the dev mock does not know the command";

const COMMENT = /\/\*[\s\S]*?\*\/|\/\/.*$/gm;

/** How many built files under `root` were read, and why the bundle fails, if it does. */
export function checkBundle(root = ROOT) {
  const failures = [];
  const mock = join(root, MOCK);
  const code = existsSync(mock) ? readFileSync(mock, "utf8").replace(COMMENT, "") : "";
  if (!code.includes(MARKER)) {
    failures.push(`${MOCK}  no longer says "${MARKER}", the text that gives the mock away`);
  }
  const files = existsSync(join(root, BUILT)) ? filesIn(root, BUILT) : [];
  if (!files.some((file) => file.endsWith(".js"))) {
    failures.push(`${BUILT}  holds no built script, so there is nothing to check`);
  }
  for (const file of files) {
    if (readFileSync(join(root, file)).includes(MARKER)) {
      failures.push(`${file}  carries the dev mock: it says "${MARKER}"`);
    }
  }
  return { files: files.length, failures };
}

if (import.meta.main) {
  const { files, failures } = checkBundle();
  for (const failure of failures) console.error(failure);
  console.log(`${files} built files checked, ${failures.length} problems`);
  process.exit(failures.length ? 1 : 0);
}
