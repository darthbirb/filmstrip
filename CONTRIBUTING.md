# Contributing

Filmstrip is built from a queue of GitHub issues, mostly by agents, and the interface follows
drawn sheets, so a large unsolicited change will likely collide with work in flight. Open an
issue first; it is the faster route.

## Getting it running

You need Node 24 (see `.nvmrc`), Rust stable 1.94 or newer, and Windows with Edge installed —
the tests drive the Edge you already have rather than downloading a browser. Elsewhere they fall
back to Playwright's Chromium (`tests/browser.ts`), and Tauri needs
[its prerequisites](https://v2.tauri.app/start/prerequisites/).

```bash
npx --yes pnpm@12.4.1 install
npx --yes pnpm@12.4.1 tauri dev
```

Optionally, `git config core.hooksPath .githooks` once per clone: one hook refuses a commit on
`main`, the other a message that does not follow "Commits" below.

`pnpm` is deliberately not installed globally, and corepack cannot launch pnpm 12, so commands
go through `npx` at the pinned version.

## Before opening a pull request

Every gate in [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md) "Commands" passes. CI runs the same set,
each job only when the pull request's paths need it.

## Conventions

- **A new dependency is named in the pull request with its reason.** Versions are pinned
  exactly, and the supply-chain surface is kept deliberately small.
- Comments explain constraints that a future edit would break silently. Reasoning belongs in
  [docs/DECISIONS.md](docs/DECISIONS.md), which the source cites by heading.

[docs/DEVELOPMENT.md](docs/DEVELOPMENT.md) has the rest.
[docs/WORKFLOW.md](docs/WORKFLOW.md) "A contributor's pull request" says how yours is reviewed.

## Branches, commits and pull requests

`main` is always green and always releasable. Every change reaches it through a pull request,
squash-merged, so `git log main` reads as one line per pull request.

### Branches

- **One branch per pull request**, cut from an up-to-date `main` and deleted once merged.
- **Named `type/topic`**: a commit type below, then two to four lowercase words in kebab case
  naming the outcome, not the mechanism — `feat/context-menus`, `fix/pane-thumbnail-flash`.
  Branches made by tools keep the names the tools give them.

### Pull requests

- **One outcome each**: a feature, a fix, a design pass, a tooling change. A description that
  needs "and also" is two pull requests. A fix found along the way is its own pull request,
  unless the work depends on it.
- **Follow-ups from a review are kept few.** A nit is folded into the fix round when there is
  one; otherwise it is dropped, or grouped as below. The small edits left from one review are
  filed together as one issue, never one issue each, and there is no rolling or standing issue
  for them. A finding outside the change's scope gets an issue of its own only when it is more
  than a small edit; otherwise it joins that grouped issue. Each is labelled `follow-up`, and
  the review of a follow-up's pull request files only its blocking findings.
- **Small enough to review in one sitting**: roughly a thousand changed lines, not counting tests
  and generated bindings. A larger feature lands as several, the Rust side first.
- **The title is the squash commit's subject**, and a line in the release notes, so it follows
  "Commits" below; the Title check holds it to that. The description becomes the commit's body.
  It follows the template: what changes, how it was tested, what is not included, and the issue
  it closes.
- **It merges itself** by squash once Gates, Title and Review pass. Review is a status the
  independent reviewer sets on the head commit it passed; the queue then arms the merge. The
  Dependabot workflow does both for Dependabot's grouped npm and cargo updates; its others go
  through the queue. `needs-human` holds it for the owner.

### Commits

[Conventional Commits](https://www.conventionalcommits.org/), worded for a reader who has never
seen the code:

```text
type(scope): imperative summary of the change

Optional body, wrapped at 72 columns: why, when neither the diff nor docs/DECISIONS.md says.
```

- **Types:** `feat` a new capability, `fix` a bug, `perf`, `refactor` (no change in behaviour),
  `test`, `docs`, `build`, `ci`, `chore`, `revert`. A design pass is `docs(design)`.
- **Scopes** name one area as the code names it: `pane`, `grid`, `nav`, `tree`, `menu`, `tags`,
  `search`, `paste`, `undo`, `export`, `settings`, `frame`, `window`, `zoom`, `ui`, `walk`,
  `jobs`, `fs`, `db`, `media`, `ipc`, `thumbs`, `e2e`, `dev`, `design`, `deps`. A change across
  areas leaves the scope out. A new area is added here and in `.githooks/commit-msg` together.
- **The summary** completes "If applied, this commit will …": an imperative verb, lowercase,
  no full stop, no issue number. Aim for 50 characters; the title is 64 at most, so the subject
  with GitHub's `(#123)` stays within 72.
- **Plain words.** Name the area and the behaviour as a developer new to the project would say
  it: "action" not "act", "status line" not "foot", "permanently" not "for good". Names shown in
  the interface keep their case: Undo, Sorting Box, Recycle Bin, Ctrl+Y.
- **One change.** A summary that needs "and" is usually two pull requests; when the parts are
  one change, name what they share and list them in the body. Name the behaviour, not the
  mechanism, and never another pull request ("the places #290 left").
- **No trailers and no AI attribution.** Authorship is the commit's author.
- **Each commit passes the gates on its own**, so a branch can be bisected before it is squashed.

`.githooks/commit-msg` checks the form: the type and scope, the case, the full stop, an issue
number, a few verbs that report rather than instruct ("added", "fixes"), and the length. Locally
it lets Git's own merges, reverts and fixups through; a title gets no such pass, so a revert is
titled `revert: …`. The wording is the reviewer's to judge.

| Instead of | Write |
|---|---|
| `fix: give the focus on when the pane empties, and after Rename or a note` | `fix: return focus after delete, rename and note edits` |
| `fix: decide whether a key is free in one place` | `refactor: share one keyboard shortcut ownership check` |
| `fix: say why a launch failed in a message box before exiting` | `fix: show a dialog when the app fails to start` |

Subjects on `main` from before this rule do not follow it; don't copy them.

### Issues

An issue's title is a sentence without a type prefix, a full stop or an issue number; its labels
carry the type. A bug states the symptom where it is seen, in the present tense: "Focus moves to
the page after the last file is deleted". A feature or task names the result as an imperative:
"Add a light theme that follows Windows". One problem per issue; a follow-up from a review is
titled for what it fixes, never "leftovers from #298", and its body says where it came from.

### Releases

Each day `main` has moved and passed the Gates, the **Nightly** pre-release is replaced with a
fresh `Filmstrip.zip`: the portable `Filmstrip.exe`, with ffmpeg in `tools\` beside it. Run the
Release workflow by hand for one sooner, once the Gates have passed on `main`'s latest commit;
before then it builds nothing. A release proper is a tag on `main`, `vMAJOR.MINOR.PATCH`, built
the same way with notes drawn from the pull requests since the last tag. The version stays
below 1.0 until every capability in [docs/FEATURES.md](docs/FEATURES.md) is built.

## Licence

Contributions are accepted under [GPL-3.0-or-later](LICENSE), the project's own licence. The
name and mark are not covered by it — see [TRADEMARKS.md](TRADEMARKS.md).
