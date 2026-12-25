---
name: full-send
description: Take a change to a merged PR, unattended. Use only when the user says "full send".
---

# Full Send

Complete the task end-to-end unattended, from current state to a merged PR.
Only assume this autonomy when the user explicitly says "full send".

## Permissions granted

- Merge the PR once the merge gate passes.
- Force-push this task's branch with `--force-with-lease` after a rebase.
- Run whatever direct proof or tests the change needs without asking first
  (including browser, simulator/device, app, or dev-server checks). This
  overrides ask-first test rules, not repo rules on *how* to test or what
  permanent CI tests to keep.

## Steps

1. **Finish the change:** Create a branch if on the default branch. Make the
   smallest change that solves the goal.
2. **Prove it:** Verify every change directly (repro before/after, repo checks,
   or running the app for UI/runtime work). Delete temporary repro tests unless
   they clear the repo's testing bar.
3. **Review it:** Commit, rebase onto the latest base branch, then run
   `sol-loop`. Skip this only when the diff is just docs, comments, or
   formatting. If the loop ends without approval, treat it as a blocker.
4. **Open the PR:** Push, then use `file-pr`, or update the PR that already
   exists. Attach screenshots when they help.
5. **Babysit to green:** Use `babysit-pr` to stay active through CI and review.
   Prove any fixes before pushing.
6. **Merge:** When the merge gate passes, merge via the repo's normal method
   (never `--admin`). If a merge queue or auto-merge is used, wait until the
   forge shows the PR as merged.
7. **Report:** Share the PR link, merge commit, proof, review outcome, and
   decisions made.

## Merge gate

All true on the latest commit:

- Proof covers every change in the diff.
- Required checks are green and review bots finished (each finding fixed or
  dismissed with a reason; ignore bot "needs human review" stamps if confident).
- No human review still requests changes.
- Branch is up to date with its base branch and mergeable. If it is behind or
  conflicts, rebase and re-verify.

## Asking the user

If blocked (cannot prove the change, merge gate cannot pass, ambiguous goal,
obsolete PR, or out-of-scope action like prod/data deletion), stop watching the
PR and ask the user, through the harness's question tool if it has one, with the
PR link, blocker, and options (recommendation first). Decide everything else
yourself and list those calls in the final report.
