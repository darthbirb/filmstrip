# Development

## What you need

Node 24 (see `.nvmrc`), Rust stable (1.94 or newer, which Tauri 2.13 and its dialog plugin
need), and Microsoft Edge — the tests drive the Edge you already have rather than downloading a
browser. WebView2 ships with Windows 11. For the queue, the Claude desktop app and the GitHub
CLI (`gh`), signed in.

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
| `npx --yes pnpm@12.4.1 test:scripts` | tests of the scripts in `scripts/` and of the workflows' triggers, in Node |
| `cargo fmt --manifest-path src-tauri/Cargo.toml --all -- --check` | Rust format |
| `cargo clippy --manifest-path src-tauri/Cargo.toml --all-targets -- -D warnings` | Rust lint |
| `cargo test --manifest-path src-tauri/Cargo.toml` | Rust tests; also writes `src/ipc/bindings` |
| `cargo test --manifest-path src-tauri/Cargo.toml -- --ignored --test-threads=1 ::timing::` | Rust timing tests, one at a time |

### Where pnpm cannot run

Every script is in `package.json`, and the tools they call are in `node_modules/.bin`, so where
`npx --yes pnpm@12.4.1` cannot run, npm runs the same scripts from what is already installed:
`npm run lint`, `check`, `check:docs`, `test`, `test:timing`, `test:perf`, `test:e2e`,
`test:scripts`, `dev` and `tauri`.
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
   enough for layout, states and copy. It is dev-only, and the production bundle
   is checked to contain none of it. Each area's commands live in their own file, merged in
   `index.ts`; `state.ts` holds what more than one file sets, `library.ts` the fixtures, and
   `controls.ts` the URL toggles and the controls tests import.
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
  them on every run of `main`, and on a pull request only when it changes what they run on:
  `src/app/pane/`, `src/dev/set-bench.tsx`, `src/dev/media.ts`, `src/dev/frame-rate.ts`,
  `src/styles/`, `tests/footage.ts`, `tests/browser.ts`, `vitest.config.ts`,
  `vitest.timing.config.ts`, the ffmpeg scripts, `package.json`, `pnpm-lock.yaml`,
  `pnpm-workspace.yaml`, `.npmrc`, `vite.config.ts` and `.nvmrc`. A slowdown from anywhere else
  shows on `main`'s run. **H.264 1080p60, 4K30 and both HEVC cases are scheduled**, in
  `phone-footage.perf.test.tsx`, which `test` and `test:timing` leave out and `test:perf` runs
  (`vitest.perf.config.ts`): at the runner's software-decode edge, they measure its decoder more
  than the pane. `.github/workflows/perf.yml` runs `test:perf` and `test:timing` at 02:47 UTC
  when `main` has moved since its last run, and whenever it is dispatched; a failing case runs
  once more, only a second failure fails the run, and every case's line goes to its summary. It
  is not part of Gates or the Nightly's gate, and GitHub mails its failure to the owner. A pull
  request that changes how the pane plays clips dispatches it on its branch before it merges:
  `gh workflow run perf.yml --ref <branch>`.
  **Every case is judged by `judge` in `set-bench.tsx`**: frames dropped across the three spans,
  of those kept, under 3%; the middle span's pace over 0.95; no clip looping twice; a clip
  playing, and frames due in every span. That bound is the test's, not the pane's own measure:
  DECISIONS.md "Several files in the pane". The check that all twelve 1080p30 clips play runs
  only where they decode in hardware, which CI's runner does not. Each case prints its counts,
  passing or not. **A red required timing step is root-caused like any other test, never rerun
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
  error. One size proves one size.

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

## Slices

The interface was built one slice at a time — window bar, frame, navigation, grid, the visual
direction, pane, selection, search, menus, settings — each from two to four candidates the owner
picked between in the real window. What won is written into DECISIONS.md.

**Now each capability is an issue**, built from its drawing by the `deliver` skill. Candidates
come back only when a pull request is labelled `needs-human` for a direction the sheets do not
settle: the dev readout at the foot of a debug window switches between them, by click or by the
digit beside each, and its last entry shows every candidate at once. A production build always
takes the first. When the owner picks, the others and their picker entry are deleted.

## Designs

The sheets in `docs/design/` are what the interface is built from; its README lists them. The
`design-pass` skill draws `docs/design/BACKLOG.md` in them directly (DECISIONS.md "The look").
**A feature that adds a shape adds it to `docs/DESIGN.md`**, and its states are checked on the
real surface.

## Running the queue

Ask a Code-tab session in the desktop app to run the queue; the `queue` skill takes it from
there until nothing is `ready` or waiting on `design`. That session only orchestrates: each
issue is built by a fresh `general-purpose` subagent running `deliver`, and reviewed by a fresh
`reviewer` subagent, so neither inherits the other's context and the session stays small across
many issues. Each starts at the model and effort of its tier ("Review tiers" below). Failed
reviews go back to a builder for at most three rounds before `needs-human`.
Nothing runs outside the app: no CLI, no API key, no Claude secret on GitHub. Start the session
in Auto mode, from the Code tab's mode picker, so nothing waits on a prompt; the deny rules in
`.claude/settings.json` still hold.

GitHub holds the state, so a run stopped by a usage limit or a closed app resumes when asked to
continue. Each issue adds a line to `.queue/log.md`, git-ignored: what merged, what waits on the
owner, and what the next run should know. The repository's `.npmrc` pins npm and pnpm to the
public registry, whatever the machine's own npm configuration says.

`.claude/settings.json` turns off Claude Code's attribution, so commits and pull requests carry
none. `scripts/update-latest.ps1` fetches the Nightly into `latest\` to try by hand.

## Review

Every pull request is reviewed by the `reviewer` agent, which did not write it, to the bar in
`.claude/skills/review/SKILL.md`. Its review is posted on the pull request ending in
`<!-- review: pass -->` or `<!-- review: fail -->`. On a pass, and only then, the reviewer sets
the `Review` commit status on the commit it reviewed; `main`'s ruleset requires it beside Gates
and Title. A push makes a new head with no status, so every change after a review is reviewed
again. Labelling a pull request `needs-human` holds it: the Hold workflow marks its head
Review = failure, and only a fresh passing review after the label comes off replaces it. The
Dependabot workflow sets it for Dependabot's grouped patch and minor updates, which the gates
review. Both run on `pull_request`, never `pull_request_target`, which GitHub blocks on public
repositories unless a repository setting allows it: each pull request runs its own copy of them,
checking out nothing, and the Dependabot workflow's `permissions:` raises the read-only token
Dependabot's runs get. Why: DECISIONS.md "Hold and Dependabot on pull_request". The ruleset
takes Review from any source, so it is as trustworthy as the account and workflows that can set
it, as Gates is. The reviewer runs the branch in a worktree of its own under the main checkout's
git-ignored `.claude/worktrees/`, never in the author's checkout or a folder beside it, and removes
it when the review ends, both with `scripts/review-worktree.sh`.

A review worktree has no `node_modules` of its own. It sits inside the main checkout, so Node,
TypeScript and `npm run` find the checkout's packages by walking up, and `vite.config.ts` lets
Vite serve files from the checkout's `node_modules` when it runs from `.claude/worktrees/`, so
the bundled fonts load there too. The gates run there only through `npm run`: pnpm reinstalls
before a script when its state names another folder, and a link into the checkout would let it
rewrite the checkout's modules with paths that die with the worktree. Whatever writes the
worktree's own `node_modules` stays in the worktree and goes with it. As a backstop, opening or
closing one first looks through the checkout's `node_modules` for a link, a shim or pnpm's state
naming any worktree, and if it finds one refuses and removes nothing, so nothing dangles; a
`npx --yes pnpm@12.4.1 install --frozen-lockfile` in the checkout relinks it.

`scripts/review-worktree.test.sh` tests that script in CI's `worktree-script` job, after the
install, against a throwaway clone under the runner's temp folder: it never follows a junction, refuses a
locked worktree, leaves nothing registered or on disk, keeps a package manager's writes out of
the clone's `node_modules`, refuses to close while those name a worktree, and loads Vite's
config from a worktree to see it allow the clone's `node_modules`. Locally, pass it a folder
under `.claude/worktrees/`. The dev server ignores that folder. Cargo in a nested worktree also
reads the main checkout's `.cargo/config.toml`, so a key the worktree's own file drops still
applies there.

## Review tiers

What a pull request touches sets its tier, and the tier sets the model and effort it is built and
reviewed at, the gates its builder runs, and how deep its review goes. Why, and why these lines:
DECISIONS.md "Review tiers".

`node scripts/pr-tier.mjs <n>` prints a pull request's tier and the reasons for it. The queue
runs it before each review and labels the pull request `tier:<t>`, the higher of that and the
issue's own `tier:<t>` label. A label only raises the tier, never lowers it, so a later review
never drops below an earlier one, and a path no rule names is never below `standard`.

| Tier | What it touches | Builder and fixer | Reviewer | Builder's gates |
| --- | --- | --- | --- | --- |
| `docs` | Only `docs/` but `DEVELOPMENT.md`, a root `*.md` but `AGENTS.md`, `CLAUDE.md` and `CONTRIBUTING.md`, `.github/ISSUE_TEMPLATE/` and the pull request template | `sonnet`, `medium` | `sonnet`, `low` | `lint`, `check:docs` |
| `light` | Only `src/` outside `src/ipc/`, `tests/` and docs, with at most 150 changed lines outside tests and no source file added, removed or renamed | `sonnet`, `medium` | `sonnet`, `medium` | `lint`, `check`, `check:docs`, `test` |
| `standard` | Anything else | `inherit`, `high` | `inherit`, `high` | every gate |
| `deep` | Any one of the deep paths below | `inherit`, `xhigh` | `inherit`, `xhigh` | every gate |

`deep` is any one of:

- **The review and CI machinery:** `.github/workflows/`, `.github/labels.json`,
  `.claude/agents/`, the `queue`, `deliver`, `review` and `steward` skills,
  `.claude/settings.json`, `scripts/review-worktree.sh`, `scripts/pr-tier.mjs`, and
  `.githooks/commit-msg`, which the Title check runs.
- **A migration**, anything under `src-tauri/src/db/migrations/`.
- **More than 20 changed lines outside tests, or a file added, removed or renamed**, under
  `src-tauri/src/fs/`, `src-tauri/src/jobs/` or `src-tauri/src/db/`. A smaller edit there is
  `standard`.
- **A new dependency** in `package.json` or `src-tauri/Cargo.toml`; a version bump is `standard`.
- **The label `tier:deep`**, which the owner or the queue's escalation sets.

`docs/DEVELOPMENT.md` and `CONTRIBUTING.md` are `standard` at least: they hold this table and
the rules for follow-ups, which the queue and `deliver` follow. A file's changed lines are the
larger of its additions and deletions, so an edited line counts once. `inherit` is the session's own model: the Agent call leaves `model` off. The builder
starts before there is a diff, so its tier is the issue's `tier:<t>` label, or `standard`
without one; a fix round uses the pull request's tier.

**Escalation.** A reviewer below `deep` that finds a change to how a file is moved, renamed,
deleted or written, to what a migration does, or to how review, CI or merging works, stops and
posts a short review ending in `<!-- review: escalate -->` with one line on why, setting no
status. The queue labels the pull request `tier:deep` and reviews it again at `deep`; that is
not a fix round.

**Delta re-review.** A review after a fix round reads the last verdict's findings and
`git diff <reviewed>..<head>`, from the commit that verdict covered. A verdict is a review ending
in `<!-- review: pass -->` or `<!-- review: fail -->`; escalations and shadow reviews are not,
and the three fix rounds count verdicts only. It checks each finding is fixed and the delta
brings no new one. It reviews in full instead when the delta touches a file no finding named, or
the tier has risen since.

**Shadow reviews.** For the first ten `light` pull requests the queue also runs a `deep` review
of the commit the first `light` review covered. It is posted as a comment ending in
`<!-- review: shadow-pass -->` or `<!-- review: shadow-fail -->`, sets no status, and changes
nothing about the merge: its findings are never asked of a fix round. `.queue/log.md` keeps the tally of whether the two agreed; the `queue`
skill has its form.

**CI by path.** `ci.yml` runs `docs` (lint, `check:docs`, `check`, `test:scripts`) on every
run, so every TypeScript change is typechecked. On a pull request a `changes` job asks
`node scripts/pr-tier.mjs --jobs <n>` which of `frontend` (`test`, `test:e2e`), `frontend-timing` (`test:timing`, for the paths "Tests" lists), `rust` (every Rust gate, the
ffmpeg script's test and the bindings check) and `worktree-script` the changed paths need; a
path no rule names needs them all, and so does a change to the classifier. A file a Rust test
reads from outside `src-tauri/`, such as `src/ipc/commands.ts`, `tests/fixtures/` or
`package.json`, needs `rust`. Push, scheduled and manual runs run every job. `Gates`, the
one check of `ci.yml` that `main`'s ruleset requires, waits for all of them and fails on any
that failed or was cancelled, or was skipped while its paths changed. The Git hooks and the
other script tests need no job but `docs`, which runs `test:scripts`. Follow-ups filed from a
review:
CONTRIBUTING.md "Pull requests".

**Title.** `title.yml` runs main's copy of `.githooks/commit-msg` on the pull request's title, to
the rule in CONTRIBUTING.md "Commits". It runs when the title is edited too, so a retitle with
`gh pr edit <n> --title "…"` reruns Title with no push, and nothing else reruns. Dependabot's
pull requests skip it. Why: DECISIONS.md "The Title check".

## Testing main

CI runs on every pull request and every push to `main`: on a pull request, the jobs its paths
need ("Review tiers" above); on `main`, every job. A merge a workflow makes, as the
Dependabot workflow's auto-merge does, pushes with that workflow's own token, and GitHub starts
no run from such a push. So CI also runs on a schedule, at 01:17 UTC, two hours before the
Nightly: it runs the Gates on `main`'s latest commit unless a push, scheduled or manual run has
already passed on it. GitHub mails a scheduled run's failure to whoever last changed its
schedule, the owner, as it mails a failed push run to the owner who merged. The Release workflow
builds the Nightly only from a commit a run has passed on; otherwise it keeps the last one and
says so in its summary, and the next day's runs try again. So a Release run by hand builds only
once the Gates have passed on `main`'s latest commit: wait for that commit's push run to finish
green first. To test `main` sooner, run CI by hand from the Actions tab. `perf.yml` runs the
frame-rate cases no gate runs at 02:47, between the two, and the Nightly never waits on it
("Tests" above). Why a schedule: DECISIONS.md "Testing main on a schedule".

## Porting from ggallery

ggallery, the private predecessor, sits beside this repository at `../ggallery` and holds a
tested implementation of most of what this app does. It is a reference only: nothing there is
edited, installed or run.

**Look there before building anything.** A feature is ported when its slice needs it, not ahead
of time, so each port is exercised as soon as it lands and stays small enough to review
properly. Interface logic that is not markup — the grid's layout maths, the query term helpers —
ports the same way; components and styles never do (DECISIONS.md "Built in slices, not ported").
Its interface is never read for the look, which comes from Claude Design (DECISIONS.md "The look").

**A port is a rewrite with the original open beside it**, never a copy:

- Read the whole module and its callers first. Note what it assumes that no longer holds here —
  one library root, paths stored per row, sweeps across every source — and what it got right
  that would be easy to lose.
- Fit it to this schema and to DECISIONS.md. Where they disagree this repository wins, and a
  disagreement worth keeping goes into DECISIONS.md.
- Carry its tests across and extend them; a port lands with tests like any other change.
- Write every comment fresh, in this repository's convention. None are copied.
- A dependency it used is a dependency to ask about, pinned to today's version.
- The commit or pull request says what was ported and what changed on the way.

| Feature | In ggallery | Brought in by |
| --- | --- | --- |
| Serving files to the window | `lib.rs`, the asset protocol's scope | grid and tiles |
| Thumbnails, and image dimensions | `media/thumbs.rs`, `media/mod.rs` | grid and tiles |
| Background jobs | `jobs/`, `db/jobs.rs`, `commands/jobs.rs` | grid and tiles |
| Content hashing | `media/hash.rs` | grid and tiles |
| Grid layout | `features/grid/useGridLayout.ts`, `layoutWorker.ts` | grid and tiles |
| Performance fixture | `bin/synth_library.rs` | grid and tiles |
| Probing video and capture dates | `media/probe.rs`, `sidecar/` | the pane |
| Scrub sprites | `media/sprites.rs`, `sidecar/ffmpeg.rs` `frames` | scrubbing a video's tile |
| Show in Explorer, Open with Default App | `commands/items.rs`, `tauri-plugin-opener` | the pane |
| Copying a file, or its path, to the clipboard | `fs/clipboard.rs`, `commands/items.rs` `copy_item_path` | the pane |
| Moving, renaming, undo | `fs/relocate.rs`, `fs/undo.rs`, `db/journal.rs`, `commands/triage.rs` | selection and moving |
| Trash | `fs/trash.rs` | selection and moving |
| The library's counts and totals | `commands/items.rs` `unsorted_count`, `trashed_count`, `library_totals`; `db/items.rs` `counts_by_kind` | the foot's totals |
| Destination hotkeys | `db/hotkeys.rs`, `state/hotkeys.ts` | selection and moving |
| Watching the disk | `fs/watch.rs` | selection and moving |
| Search and the query language | `query/`, `db/search.rs`, `commands/search.rs`, `lib/queryTerm.ts` | search |
| The tags screen | `commands/tags.rs` | settings and the tags screen |
| Import, paste, export | `fs/import.rs`, `fs/paste.rs`, `fs/clipboard.rs`, `fs/export.rs` | not yet scheduled |
| Backups | `db/backup.rs` | backing up the index |

## Keeping the docs true

Comments and docs cite headings in AGENTS.md, CONTRIBUTING.md, PRD.md, PRODUCT.md, FEATURES.md,
DECISIONS.md, DEVELOPMENT.md, SCHEMA.md and DESIGN.md **by exact title**, each pointer on one
line: `DECISIONS.md "Undo"`, the name in backticks or a link where the sentence needs one, the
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
`tests` and `scripts`; in every doc in the map, `CLAUDE.md`, `README.md`, `docs/design/*.md` and
`src-tauri/clippy.toml`; and in `.github/`, `.githooks/`, `.claude/agents/` and the project's own
skills in `.claude/skills/`, not the vendored `design-taste` and `web-design-guidelines`. Comment
length it checks in the four source folders only. It also holds DESIGN.md's front matter to
`src/styles/app.css`: every colour, radius, spacing and text token of the base look, at the same
value, and every component reference pointing at a real token.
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
