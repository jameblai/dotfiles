---
name: babysit-pr
description: Monitor a pull request through review and CI. Use when the user asks to monitor, watch, or babysit a PR.
---

# Babysit PR

## Waiting

Handle the checks and comments that already exist, then wait with one watcher
per PR. Use the first of these that fits, rather than your own polling or
`sleep` loop:

1. **The harness can watch PRs** (a tool that wakes this thread when a PR
   changes): start it and end your turn. Stop it before handing off, blocking,
   or asking the user a question.
2. **GitHub:** run `scripts/pr-wait <pr> [--repo owner/name] [--until ready|green|any-change]`
   from this skill's directory, in the background if the harness can wake you
   when it exits. Exit 0 = condition met or merged, 1 = needs action, 2 = bad
   input.
3. **Forgejo:** run `fj pr status <id> --host <host> --wait` from a checkout of
   the repository. It covers checks only, so read `fj pr view <id> comments`
   and `fj pr review <id> list` once it exits. `fj` can't show inline review
   threads: tell the user to check those.

If a wake needs no action, end your turn silently. If watching fails on GitHub
rate limits, check `gh api rate_limit --jq .resources.graphql` and use REST
(`gh api repos/<owner>/<repo>/pulls/<n>` and `.../commits/<sha>/check-runs`)
when GraphQL is low.

## Reviews and CI

- Act only on checks and comments newer than the latest push, plus threads that
  are still unresolved. Verify every finding from a review bot against the code
  before changing anything, and separate real breaks from CI flakes.
- Dismiss false positives and low-value asks with a written reason, then resolve
  the thread (`leaving-pr-comments`).
- Keep the PR small: prove each fix, keep a permanent test only if it clears
  the repo's testing bar, and prefer deleting or narrowing code. If review
  fixes start growing the PR meaningfully, stop and check with the user.

## Base branch and merge

- Fetch and check the base branch before calling the PR ready; a watcher may
  report conflicts without reporting that the branch is behind. Rebase if it is
  behind, conflicts, or if new base commits touch this PR's files.
- If another PR makes this one obsolete, stop watching, report it, and ask
  before closing unless closure was authorized.
- Merge only if explicitly requested; otherwise stop watching and report that
  the PR is ready.
