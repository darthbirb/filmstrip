---
name: queue
description: Work Filmstrip's issue queue from this session until it is empty — each issue built by a fresh builder subagent, reviewed by the independent reviewer subagent, fixed and re-reviewed until it passes, then merged once CI is green. Use when asked to run, work or continue the queue, or to land a pull request someone built.
---

# Work the queue

This session is the orchestrator. It holds only summaries: every issue is built and every review
is done in a subagent with a fresh context, so the session stays small however many issues it
takes. GitHub holds the state, so a run that stops (a usage limit, the app closing) resumes from
the issues and pull requests; "continue the queue" picks up where it left off.

**Tiers.** Each builder, fixer and reviewer starts at its tier's model and effort, from the table
in `docs/WORKFLOW.md` "Review tiers", passed as `model` and `effort` on the Agent call;
`inherit` leaves `model` off, so it runs on this session's model. A builder's tier is its
issue's `tier:<t>` label, `standard` without one. A pull request's tier is the higher of what
`node scripts/pr-tier.mjs <n>` prints, run in the main checkout and never from the pull
request's own copy, and the issue's label; it is set as the pull request's only `tier:<t>`
label. Labels only raise it.

## Each turn of the loop

0. **Auto mode.** The owner starts the session in Auto mode, so nothing waits on a prompt; the
   deny rules in `.claude/settings.json` still hold. In any other mode, say so and ask once.
1. **Resume first.** `git fetch --prune origin`. An open pull request that is neither a draft nor
   `needs-human` comes before new work: the owner's; one of Dependabot's whose head branch has no
   `/patch-and-minor-` (a major, or any GitHub Actions bump); or a grouped one of Dependabot's
   whose head has a failing Review or none, or failed Gates. Route it by its head commit:
   - the latest review on that commit ends in `<!-- review: fail -->`: step 5;
   - it ends in `<!-- review: escalate -->`: label the pull request `tier:deep`, then step 4;
   - the head carries the reviewer's Review = success: step 6;
   - it is a grouped one of Dependabot's with failed Gates: step 5, as a fix round for the red
     check; with no verdict to address yet, the review after it is a full one;
   - otherwise (no review of that commit, or only the Hold workflow's failure): step 4.

   Shadow reviews, ending in `<!-- review: shadow-pass -->` or `<!-- review: shadow-fail -->`,
   are never the latest review for routing.

   A Dependabot major is checked against its release notes and the gates. A break that lining
   the code up fixes is a fix round. A major whose break asks for more, or one that adds another
   copy of a crate Tauri still brings in, even if it builds, is closed with one comment saying so,
   unless it fixes a security advisory: then label it `needs-human`. Closing skips the release only
   for a lone update; in a group, comment `@dependabot ignore <name> minor version` for the one
   that breaks.
   DECISIONS.md "Dependency updates wait".

   Then each open issue labelled `in-progress` and none of `blocked` or `needs-human`, judged by
   the pull requests that name it with `Closes` or `Refs` and were opened after it was last
   labelled `in-progress` (its timeline has the time). A merged one means step 6 stopped before
   its bookkeeping: do it now for that pull request. An open one, or one closed unmerged, leaves
   the issue as it is. None: a run stopped before its pull request. A `ready` one goes to step
   3, told to continue from its branch if one was pushed. The `design` ones go together to one
   step 2 design-pass subagent, named for all of them and told the same, so a pass that drew
   several on one branch resumes as one pull request.
2. **Pick.** The open issue labelled `ready` and none of `in-progress`, `blocked` or
   `needs-human`, earliest milestone, lowest number first. None ready but some labelled `design`
   and none of `in-progress`, `blocked` or `needs-human`: start a `general-purpose` subagent:
   "Use the design-pass skill on those issues only, never one labelled `blocked`, up to and
   including opening its pull request; return the pull request number and its head commit".
   If it labelled the pull request `needs-human`, log it and go on; otherwise steps 4 to 7.
   Neither: stop, and say the queue is empty.
3. **Build.** Start a `general-purpose` subagent in the foreground at the issue's tier: "Use the
   deliver skill on issue #n at tier <t>, up to and including opening its pull request. Return
   the pull request number and title, its head commit, and a five-line summary of what changed
   and how it was checked." Wait for it. If it labelled the pull request `needs-human`, log it
   and go to the next issue. A title that reads oddly is a review finding like any other.
4. **Review.** Set the pull request's tier label (Tiers, above), then start the `reviewer`
   subagent in the foreground at that tier: "Review pull request #n at tier <t>, started at
   effort <e>." After a fix round add: "This is a re-review; the last verdict covered <sha>."
   A verdict is a review ending in `<!-- review: pass -->` or `<!-- review: fail -->`;
   escalations and shadow reviews are not verdicts. It posts its review and, on a pass, sets the
   Review status on the commit it reviewed. Wait for it.
   - **Escalated** (`<!-- review: escalate -->`): label the pull request `tier:deep` in place of
     its tier label and review again at `deep`. It is not a fix round.
   - **Shadow.** While the tally below is under 10, a pull request's first `light` review is
     followed by a shadow review of the same commit: the `reviewer` at `deep`, told "Shadow
     review of pull request #n at tier deep, started at effort xhigh; set no status." Its
     verdict changes nothing about the merge, and its findings are never fix-round demands. A
     blocking finding only the shadow made is filed as an issue, labelled `follow-up`.
5. **Fix, at most three rounds.** A fail: start a `general-purpose` subagent at the pull
   request's tier: "Use the deliver skill to address the latest verdict on pull request #n at
   tier <t>: fix every blocking and should-fix finding, and fold in the nits that are plainly
   right, run the gates, push, and return the head commit." Then **Review** again, as a
   re-review. Count the rounds by verdicts, never by reviews posted: still failing at the third
   `<!-- review: fail -->`, label the pull request `needs-human`, comment with what remains in
   dispute, and go on to the next issue.
   A fork's failed review or red check waits for its author's push: log it and go on, with no
   builder unless the owner allows one in chat, which its prompt then says. AGENTS.md "Rules".
6. **Land.** `gh pr merge <n> --squash --auto`, then `gh pr checks <n> --watch --required`. A red
   check is a fix round like any other (step 5), then Review again. Merged: take `in-progress`
   off every issue the pull request names, and close each issue it names with `Closes #n` that
   is still open. A design pass names the features it drew with `Refs #n`: move each from
   `design` to `ready`, so it is built only once its drawing has landed. Then file what the
   reviews left, by CONTRIBUTING.md "Pull requests":
   - the passing review's nits worth doing and its `small edit` out-of-scope findings, together
     as one issue, or none; the other nits are dropped;
   - each `larger` out-of-scope finding as an issue of its own;
   - for a pull request that closed a `follow-up` issue, only the findings marked `blocking`.

   Each is titled as CONTRIBUTING.md "Issues" says, labelled `follow-up` and `ready`, with the
   `tier:<t>` its paths would get, and names the pull request it came from.
7. **Log.** Append one line to `.queue/log.md` (git-ignored): the time, the issue, the pull
   request, the outcome (merged, needs-human, stopped), the tier and any escalation, the model
   and effort each subagent ran at as their final messages report them, the review rounds, the
   issues filed, and anything the next run should know. Then the next turn.

## The shadow tally

The first line of `.queue/log.md` keeps the shadow reviews' tally, and is written as
`Shadow tally: 0/10 · agreed 0 · disagreed 0` when missing:

```text
Shadow tally: 3/10 · agreed 2 · disagreed 1
```

After each shadow review, rewrite that line in place: the count of `light` pull requests
shadowed, how many got the same verdict from both reviews, and how many did not. That pull
request's log line adds `shadow: agreed`, or `shadow: disagreed`, with both verdicts and the
finding one side missed. At 10/10, shadow reviews stop. Tell the owner the tally in the run's
final message the first time it reaches 10/10, with every disagreement, so the owner can keep
`light` as it is or tighten it.

## Rules

- Never merge, and never set the Review status, yourself: the reviewer marks the commit, and
  GitHub merges once Gates, Title and Review are green. Nothing bypasses `main`'s ruleset.
- Labelling a pull request `needs-human` holds it: the Hold workflow marks its head Review =
  failure. Take its armed merge off too (`gh pr merge <n> --disable-auto`).
- One issue at a time, each in its own subagent and branch. Never start a builder while another
  pull request of the owner's is waiting for review or a fix.
- Every issue the queue files carries the `tier:<t>` label its paths would get, so its builder
  starts at the right tier. Review findings are filed only as step 6 says: never one issue per
  nit, and no rolling or standing issue.
- The owner decides only what the `deliver` skill's "When the owner decides" names; everything
  else decides itself. A `needs-human` pull request waits for the owner while the queue goes on.
- When the queue empties and anything merged, bring the Nightly in `latest\`
  (`scripts/update-latest.ps1`) up to date. Release builds only a commit the Gates have passed
  on, so wait for CI's push run on `main`'s new head first: take the head with
  `gh api repos/darthbirb/filmstrip/commits/main --jq .sha`, find its run with
  `gh run list --workflow ci.yml --branch main --event push --commit <sha> --json databaseId`
  (it can take a few seconds to appear), and `gh run watch <id> --exit-status`. Green: run
  `gh workflow run release.yml`. Red, or no push run at all: dispatch nothing, and log it in
  `.queue/log.md` for the next run; a red `main` is fixed before new work.
