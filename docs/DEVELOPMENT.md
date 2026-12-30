# Development

## What you need

Node 24 (see `.nvmrc`), Rust stable (1.94 or newer, which Tauri 2.13 and its dialog plugin
need), and Microsoft Edge — the tests drive the Edge you already have rather than downloading a
browser. WebView2 ships with Windows 11. For the queue (WORKFLOW.md "Running the queue"), the
Claude desktop app and the GitHub CLI (`gh`), signed in.

## Commands

`pnpm` is not on `PATH`. Corepack cannot launch pnpm 12: it looks for `bin/pnpm.cjs`, and
pnpm 12 ships a native binary behind a launcher instead. So every command runs the pinned
version through `npx`:

| | |
| --- | --- |
| `npx --yes pnpm@12.4.1 install` | install, from the lockfile |
| `npx --yes pnpm@12.4.1 dev --port 1422 --strictPort` | dev server for checking the UI |
| `npx --yes pnpm@12.4.1 tauri dev` | the real app, in its own window |
| `npx --yes pnpm@12.4.1 lint` | Biome, format and lint |
| `npx --yes pnpm@12.4.1 check` | TypeScript |
| `npx --yes pnpm@12.4.1 test` | component tests |
| `npx --yes pnpm@12.4.1 test:timing` | component timing tests, one file at a time |
| `npx --yes pnpm@12.4.1 test:perf` | the frame-rate cases no gate runs, one file at a time |
| `npx --yes pnpm@12.4.1 test:e2e` | end-to-end tests |
| `npx --yes pnpm@12.4.1 check:docs` | doc pointers resolve, comments stay short |
| `npx --yes pnpm@12.4.1 check:bundle` | the production build of the frontend, as the release makes it, and no dev mock in it |
| `npx --yes pnpm@12.4.1 test:scripts` | tests of the scripts in `scripts/`, the stylesheet the build makes, the lint rule on the dev mock, and the workflows' triggers and build steps, in Node |
| `cargo fmt --manifest-path src-tauri/Cargo.toml --all -- --check` | Rust format |
| `cargo clippy --manifest-path src-tauri/Cargo.toml --all-targets -- -D warnings` | Rust lint |
| `cargo test --manifest-path src-tauri/Cargo.toml` | Rust tests; also writes `src/ipc/bindings` |
| `cargo test --manifest-path src-tauri/Cargo.toml -- --ignored --test-threads=1 ::timing::` | Rust timing tests, one at a time |

The repository's `.npmrc` pins npm and pnpm to the public registry and has them check its
certificate, over the machine's own `.npmrc`. The exception is pnpm's own version: pnpm reads only
the machine's `.npmrc` when it fetches or records that.

### Where pnpm cannot run

Every script is in `package.json`, and the tools they call are in `node_modules/.bin`, so where
`npx --yes pnpm@12.4.1` cannot run, npm runs the same scripts from what is already installed:
`npm run lint`, `check`, `check:docs`, `check:bundle`, `test`, `test:timing`, `test:perf`,
`test:e2e`, `test:scripts`, `dev` and `tauri`.
Flags for the script go after `--`: `npm run dev -- --port 1422 --strictPort`,
`npm run tauri -- dev`.

Only `install` needs pnpm, and only when `pnpm-lock.yaml` has changed; never install with npm,
which ignores the lockfile. CI installs fresh from the lockfile on every pull request, so a
change that needs a new install is still checked there.

## Ports

**1420 belongs to `tauri dev`** and is pinned with `strictPort` in `vite.config.ts`, because
Tauri expects a fixed port. **Claude's own dev server runs on 1422**, pinned in
`.claude/launch.json`, so the two never collide. Stop a server you started before ending a
turn.

## Seeing the app

Three ways, cheapest first.

1. **A browser, against mocks.** `dev` serves the app, and `src/dev/mock/` installs Tauri's
   own `mockIPC` and `mockWindows` when `__TAURI_INTERNALS__` is absent and the build is a dev
   build. It answers every command from a small library typed by the Rust bindings — good
   enough for layout, states and copy. It is dev-only: `check:bundle`, which CI runs on every
   pull request, builds the production bundle and fails if the mock's own error text is in it, and
   `lint` refuses an import of any part of it outside `src/main.tsx`, `src/dev/` and tests.
   Each area's commands live in their own file, merged in `index.ts`; `state.ts` holds what more
   than one file sets, `library.ts` the fixtures, and `controls.ts` the URL toggles and the
   controls tests import. `window.ts` stands in for the window's full screen: it remembers what was
   asked and answers with it, and the browser's own window stays as it is, so that the taskbar is
   covered and a maximised window comes back maximised is seen in the real window alone.
2. **The Playwright MCP.** It drives a headed browser, so time actually passes there and its
   screenshots come back as images that can be looked at. **The editor's Browser pane cannot
   do this**: it never draws, so it takes no screenshots, fires no animation frames, and a CSS
   transition never advances in it. Use the pane only to start a server.
3. **The real window.** `tauri dev`, then attach Playwright over the Chrome DevTools Protocol
   at `http://127.0.0.1:9322`. `src-tauri/src/lib.rs` opens that port in **debug builds only**.
   Verified on 12 September 2026: the page reported real Tauri, `dpr 1.5`, viewport 1280×820.
   With it running, `node scripts/dev-library.mjs` builds a small library under
   `src-tauri/target/dev-library` and registers it, one unplugged source included, so the real
   app has folders to show.

## Tests

- **A change in behaviour lands with a test that fails without it**, and a bug fix starts with
  the test that reproduces it. CI runs every suite below on each pull request.
- **Rust** is tested beside the code, in a `#[cfg(test)]` module at the foot of the file; some
  files whose tests outgrew their code keep them in a `tests.rs` beside it, as `fs/trash.rs` has
  `fs/trash/tests.rs`. `src-tauri/src/testing.rs` holds what tests in every area use: an index in
  memory, and `scratch`, a test's own empty folder under `src-tauri/target/`, where a test that
  needs real files writes them, never outside the repository. `fs`'s tests also share the
  stand-in Recycle Bin in `fs/recycle/tests.rs`, and `settles_to` and `settled_names` in
  `fs/mod.rs`. **Tests build rusqlite with `extra_check`**, which the release leaves off:
  `pragma_update` then reads the file to check the pragma's name, and `execute` refuses a
  read-only query that has result columns, even one that returns no row. A pragma that must not
  fail is set with `execute_batch`.
- **A test that bounds how long the code takes runs alone.** Beside the rest of the suite it
  times the machine, not the code, so it sits in a `timing` module inside its file's tests and
  is `#[ignore]`d. After the plain run,
  `cargo test --manifest-path src-tauri/Cargo.toml -- --ignored --test-threads=1 ::timing::`
  runs them one at a time; CI does both on every pull request, and fails if that selects
  nothing. CI runs them with `--nocapture`, and each prints how long it took against its bound,
  so a pass shows its margin. Its bound is never loosened to make it pass. A limit that only
  guards against a hang, many times longer than the work, does not bound the code, so its test
  stays in the plain run.
  **The frontend's are `*.timing.test.tsx`**, which `test` leaves out and `test:timing` runs one
  file at a time (`vitest.timing.config.ts`), failing when it finds no file. The pane's
  frame-rate tests measure with `src/dev/set-bench.tsx`, and those that play phone footage need
  ffmpeg: `pwsh scripts/fetch-ffmpeg.ps1` first, as CI does before the step. `tests/footage.ts`
  makes each clip in `src-tauri/target/footage` as the test asks for it and removes them all
  after. By hand, in a headed browser on the dev server, the console runs
  `(await import("/src/dev/set-bench.tsx")).benchSet(24, { motion: "resize" })`.
  **The resize case, the recorded WebM and H.264 1080p30 gate.** CI's `frontend-timing` job runs
  them on every run of `main`, and on a pull request only when it changes the pane, the bench or
  what runs them: `src/app/pane/`, `src/dev/set-bench.tsx`, `src/dev/media.ts`,
  `src/dev/frame-rate.ts`, `src/dev/test-setup.ts`, `src/styles/`, `tests/footage.ts`,
  `tests/browser.ts`, `vitest.config.ts`, `vitest.timing.config.ts`, the ffmpeg scripts,
  `package.json`, `pnpm-lock.yaml`, `pnpm-workspace.yaml`, `.npmrc`, `vite.config.ts` and
  `.nvmrc`, or a path that needs every job (WORKFLOW.md "Review tiers"). A slowdown from anywhere
  else shows on `main`'s run. **H.264 1080p60, 4K30 and both HEVC cases are scheduled**, in
  `phone-footage.perf.test.tsx`, which `test` and `test:timing` leave out and `test:perf` runs
  (`vitest.perf.config.ts`): at the runner's software-decode edge, they measure its decoder more
  than the pane. `.github/workflows/perf.yml` runs `test:perf` and `test:timing` at 02:47 UTC
  when `main` has moved since its last run, and whenever it is dispatched; a failing case runs
  once more, only a second failure fails the run, and every case's line goes to its summary. It
  is not part of Gates or the Nightly's gate, and GitHub mails its failure to the owner. A pull
  request that changes how the pane plays clips dispatches it on its branch before it merges:
  `gh workflow run perf.yml --ref <branch>`.
  **Every case that plays clips is judged by `judge` in `set-bench.tsx`**: frames dropped across
  the three spans, of those kept, under 3%; the middle span's pace over 0.95; no clip looping
  twice; a clip playing, and frames due in every span. That bound is the test's, not the pane's
  own measure: DECISIONS.md "Several files in the pane". The resize case plays none, so it holds
  the window to over 90% of the display's frame rate, with under 10% of its frames late. The
  check that all twelve 1080p30 clips play runs only where they decode in hardware, which CI's
  runner does not. Each case prints its counts, passing or not.
  **A red required timing step is root-caused like any other test, never rerun
  until it goes green**; only `perf.yml` confirms a failure, once, because what it measures is
  the runner as much as the code.
- **A test that needs ffmpeg is `#[ignore]`d**, so a plain `cargo test` needs nothing
  downloaded. `pwsh scripts/fetch-ffmpeg.ps1` puts the build the release carries in
  `src-tauri/target/tools`, where those tests look before PATH, and
  `cargo test --manifest-path src-tauri/Cargo.toml -- --ignored --skip ::timing::` runs them;
  CI does both on every pull request. Run them after touching video. For video in `tauri dev`,
  fetch it beside the debug build:
  `pwsh scripts/fetch-ffmpeg.ps1 -Into src-tauri/target/debug/tools`.
  The script tries the download four times, 15 seconds apart, before it fails, and fails too if it
  ends without `ffmpeg.exe` and `ffprobe.exe` in place (`scripts/check-ffmpeg.ps1`). CI keeps
  what it fetched in its cache, keyed on the script itself.
  `pwsh scripts/fetch-ffmpeg.test.ps1 <temp>` checks the retries against a `file:` source every
  attempt fails on, and the check against folders of empty files, downloading nothing; CI runs it
  in the `rust` job.
- **Component tests** run in Vitest's browser mode over `src/**/*.test.tsx`, on Edge under
  Windows and Chromium elsewhere, in the `en-GB` locale (`tests/browser.ts`). **Never jsdom** —
  see DECISIONS.md "Testing in a real browser, never jsdom".
- **A component test names what it waits for.** Vitest's own polls and clicks give up just before
  the test's timeout and say what they were waiting for. Anything else that may never come, a
  recorded clip for one, is awaited through `inTime` (`src/dev/in-time.ts`), which does the same.
  Awaited bare, it fails the test with no reason given, and the test's body runs on: what it
  draws when the wait ends lands in the next test.
- **End-to-end tests** run in Playwright over `tests/e2e`, against the dev server on 1422.
  **They reach it at `127.0.0.1`, never `localhost`.** `localhost` names two loopback addresses
  and Vite listens on only one of them, so any connection Edge opens to the other is refused and
  the page depends on Edge falling back every time; `server.spec.ts` fails when an address the
  suite names refuses. Screenshots land in `test-results/`, which is git-ignored. **A failed test leaves its trace
  there**: a screenshot of the page as it failed, its accessibility tree in `error-context.md`,
  and `trace.zip` with every step, console line and page error.
  `npx playwright show-trace <path>/trace.zip` opens it. **The trace has no network log**: a
  request that failed shows only where Edge logs it to the console, and one still pending at the
  failure does not show at all. Playwright records the network only with DOM snapshots, and
  those and the screencast would slow every passing test by a fifth.
  **On CI, a failed end-to-end step uploads `test-results/`** as the artifact
  `e2e-failures-<attempt>`, kept seven days. The run's Summary page lists it, or
  `gh run download <run-id> -p "e2e-failures-*" -D <folder outside the repository>` fetches it.
- **A check proves something at more than one size.** Sweep widths, and fail on any console
  error. One size proves one size: "Sizes to check" says which.

### Sizes to check

A surface has to hold in the smallest window the app allows, which depends on the interface size and the
screen: DECISIONS.md "The smallest window". Check it at each of these, with both panels open and folded:

| Page | Interface | What it is |
| --- | --- | --- |
| 480×326 | 100% | The least, on a 1920×1080 screen at 150% display scaling |
| 624×326 | 200% | The least at the largest interface size, on the same screen |
| 480×480 | 100% | The least, on a screen that is not scaled |
| 640×480 | 100% and 200% | A small window that is not the least |
| 960×600 | 100% and 200% | Half a screen |
| 1280×800 | 100% and 200% | As the window opens |

The first three are `LEAST` in `src/dev/least.ts`, and a test in `src-tauri/src/window.rs` holds them to the
rule. Full screen always has the whole screen, so nothing in it is checked at those. A dev build
has a row of readings under the frame, 25px tall at 100%, which a release does not: `asReleased` hides it
in a test that measures what the smallest window has room for.

## The command boundary

The frontend reaches Rust only through the commands in `src-tauri/src/commands/`, one file per
area, each registered in `lib.rs` by its full path. Each one opens its own connection on a
blocking thread, calls a plain function, and returns — so the logic is tested without Tauri.

- **Types cross by generation.** A Rust type with `#[ts(export)]` is written to
  `src/ipc/bindings/` whenever `cargo test` runs. Never edit those files; commit them. CI fails
  when they differ from what the Rust side generates.
- **Wrappers are written by hand** in `src/ipc/commands.ts`, one per command, each typed
  `invoke` on one line. Tauri takes arguments in camelCase and hands them to Rust in snake_case.
- **A Rust test reads the commands, their registration in `lib.rs`, and the wrappers**, and fails
  when a command is missing from either or an argument name disagrees.
- **The dev mock answers the same commands**, and a component test fails when a wrapper sends
  one it does not know.

## Layout

```
src/app/       composition — the shell and its surfaces
src/ui/        primitives; they own every visual decision (created with the first one)
src/lib/       framework-free logic
src/ipc/       command wrappers, and bindings generated from Rust
src/styles/    app.css — the token layer
src/dev/       mocks, dev builds only
src-tauri/     the Rust side
tests/e2e/     Playwright
```

## Keeping the docs true

Comments and docs cite headings in AGENTS.md, CONTRIBUTING.md, ARCHITECTURE.md, PRD.md, PRODUCT.md,
FEATURES.md, DECISIONS.md, DEVELOPMENT.md, WORKFLOW.md, SCHEMA.md and DESIGN.md **by exact title**, each pointer
on one line: `DECISIONS.md "Undo"`, the name in backticks or a link where the sentence needs one, the
quotes escaped inside a string. Renaming a heading orphans its callers, so rename and fix them in
the same commit. The script finds each doc through one name-to-path map, so a doc moves by
changing its line there. A pointer that also gives the doc's path must give the path in the
map, so after a move every stale path fails: a path written before the name is read from the
repository root, and a link from the folder of the file it is in.

**SCHEMA.md never moves, and the headings the migrations cite are never renamed.** A migration
is never edited once shipped, SCHEMA.md "Migrations", so its pointer could not follow.

**A comment runs three lines at most.** What a future edit would break silently stays in the
source; the reasoning goes in DECISIONS.md, and the comment names the section.

`check:docs` enforces both, and CI runs it. It checks pointers in `src`, `src-tauri/src`,
`tests` and `scripts`; in every doc in the map, `CLAUDE.md`, `README.md` and `docs/design/*.md`;
in `src-tauri/Cargo.toml`, `src-tauri/clippy.toml`, `.cargo/config.toml`, `.gitignore`,
`playwright.config.ts`, `vite.config.ts` and `vitest.config.ts`; and in `.github/`, `.githooks/`,
`.claude/agents/` and the project's own skills in `.claude/skills/`, not the vendored
`design-taste` and `web-design-guidelines`. Comment length it checks in the four source folders
only. It also holds DESIGN.md's front matter to `src/styles/app.css`: every colour, radius, spacing
and text token of the base look, at the same value, and every component reference pointing at a
real token.
Last, it holds `biome.json`'s `$schema` to the Biome version `package.json` pins, so a bump that
moves Biome stays red until the schema follows: `npx biome migrate --write` rewrites it.

## Gotchas

- **pnpm's package store is at `D:\.pnpm-store`**, its normal location when the project is on
  a different drive from the home folder. A cache, not configuration.
- **Windows' text-size setting scales all WebView2 content**, the way zoom does. So layouts
  answer to the width they are given, never to a device.
- **A migration runs with foreign keys off.** SQLite empties a table before dropping it, which
  fires `ON DELETE CASCADE` on everything referencing it. The pragma cannot change inside a
  transaction, so `db::migrate` switches it around them rather than in the SQL.
- **CI runs the component tests on a cold Vite cache.** A dependency Vite first meets mid-run is
  optimized then and reloads the page, killing whichever test was in flight, so every such
  dependency is named in `optimizeDeps.include` in `vitest.config.ts`. A warm local cache never
  shows it: check with `node_modules/.vite/vitest` moved aside, and read the log for "reloading".
- **CI caches Rust's build** per job and per `Cargo.lock`; a lockfile change compiles from
  scratch once.
