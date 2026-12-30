# Workflow

For contributors and agents, and anyone curious how the work is run. [All docs](README.md).

**The queue is GitHub issues.** `docs/PRD.md` says what the app must do; each capability not yet
built is an issue with acceptance criteria, labelled `design` until it is drawn and `ready` once it
can be built.

## A contributor's pull request

A pull request a person wrote is held to the same bar as an agent's. These parts apply to it:

- **"Designs"**, when it changes the interface: it is built from the drawings, and a shape it adds
  goes in `docs/DESIGN.md`.
- **"Review"**: the `reviewer` agent posts its findings on the pull request, and a push is reviewed
  again. The queue picks up only the owner's pull requests and Dependabot's by itself, so the owner
  starts the review of any other. The reviewer reads a fork's change but runs none of its code
  unless the owner allows it: its gates are CI's, and a failed review waits for the author's push.
  A pull request labelled `needs-human` waits for the owner: the reviewer never passes it while the
  label is on. The Hold workflow cannot mark one from a fork, so one that had already passed still
  merges unless its auto-merge is turned off too:
  DECISIONS.md "Hold and Dependabot on pull_request".
- **"Review tiers"**: what it touches sets how deep the review goes and which CI jobs run, and
  its title is checked. The builder's model, effort and gates are for agents; a person runs every
  gate, as CONTRIBUTING.md "Before opening a pull request" says.
- **"Testing main"**: what CI runs on it, and on `main` once it has merged.

"Slices" and "Running the queue" say how the project's own work is built. A contributor needs
neither of them, nor the Claude app.

## Slices

The interface was built one slice at a time — window bar, frame, navigation, grid, the visual
direction, pane, selection, search, menus, settings — each from two to four candidates the owner
picked between in the real window. What won is written into DECISIONS.md.

**Now each capability is an issue**, built from its drawing by the `deliver` skill. Candidates
come back only when a pull request is labelled `needs-human` for a direction the drawings do not
settle: the dev readout at the foot of a debug window switches between them, by click or by the
digit beside each, and its last entry shows every candidate at once. A production build always
takes the first. When the owner picks, the others and their picker entry are deleted.

## Designs

The pages in `docs/design/` draw the look the interface is built from; its README lists them, and
`LOOK.md` has their rules. What a surface does is in `docs/PRODUCT.md`, and its states and words in
`docs/DESIGN.md`. The `design-pass` skill draws `docs/design/BACKLOG.md` in the pages directly
(DECISIONS.md "The look"). **A feature that adds a shape adds it to `docs/DESIGN.md`**, and its
states are checked on the real surface.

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
owner, and what the next run should know.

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
Dependabot workflow sets it for Dependabot's grouped npm and cargo updates, which the gates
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
| `docs` | Only `docs/` but `WORKFLOW.md` and `DEVELOPMENT.md`, a root `*.md` but `AGENTS.md`, `CLAUDE.md` and `CONTRIBUTING.md`, `.github/ISSUE_TEMPLATE/` and the pull request template | `sonnet`, `medium` | `sonnet`, `low` | `lint`, `check:docs` |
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

`docs/WORKFLOW.md`, `docs/DEVELOPMENT.md` and `CONTRIBUTING.md` are `standard` at least: they hold
this table, the gates and the rules for follow-ups, which the queue and `deliver` follow.
A file's changed lines are the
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

**CI by path.** `ci.yml` runs `docs` (lint, `check:docs`, `check`, `check:bundle`,
`test:scripts`) on every run, so every TypeScript change is typechecked and every pull request,
Dependabot's among them, builds the production frontend. On a pull request a `changes` job asks
`node scripts/pr-tier.mjs --jobs <n>` which of `frontend` (`check:bundle` again, on the Windows
the release is built on, `test`, `test:e2e`), `frontend-timing` (`test:timing`, for the paths
DEVELOPMENT.md "Tests" lists), `rust` (every Rust gate, the ffmpeg script's test and the bindings
check) and `worktree-script` the changed paths need; a path no rule names needs them all, and so
does a change to the classifier. A file a Rust test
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
green first. To test `main` sooner, run CI by hand from the Actions tab. `perf.yml` runs every
frame-rate case, gated or not, at 02:47, between the two, and the Nightly never waits on it
(DEVELOPMENT.md "Tests"). Why a schedule: DECISIONS.md "Testing main on a schedule".
