---
name: steward
description: Conventions for driving a Filmstrip pull request to merged — CI, the Review status, auto-merge, needs-human and Dependabot. Read when acting on pull-request events.
---

# Stewarding a pull request

- **The queue lands it.** The `queue` skill runs the `reviewer` subagent on the head commit; on a
  pass it arms `gh pr merge <n> --squash --auto`, and GitHub squashes it, its title the commit
  subject, once Gates, Title and Review pass on `main`'s ruleset. Nothing bypasses them
  (`--admin` is denied).
- **Review** is a commit status the `reviewer` agent sets on the commit it reviewed, and only on
  a pass, after posting its review ending in `<!-- review: pass -->`. A push makes a new head
  with no status, so it needs a fresh review. No other session or agent sets it.
- **`needs-human`** holds a pull request for the owner: the Hold workflow marks its head
  Review = failure as the label goes on, the reviewer sets no status on it, and the queue arms no
  merge and takes off one already armed. Never remove the label yourself.
- **Dependabot:** for its grouped npm and cargo updates, the Dependabot workflow marks each
  head Dependabot pushed reviewed and arms the merge, so they merge on green by themselves; one
  whose Gates fail gets a fix round from the queue, then a review. A lone
  update or any GitHub Actions bump goes through the queue like any pull request: the reviewer
  reviews it. A major the queue skill's step 1 says to skip is closed with one comment, or held
  with `needs-human` when it fixes a security advisory.
- **A fork's pull request** with a failed review, a red check or a conflict waits for its author's
  push: AGENTS.md "Rules".
- **Commits and descriptions carry no AI attribution**: no co-author trailer, no generated-by
  line. They are authored as the repository's owner.
- **A red `main`** is fixed before anything else lands.
