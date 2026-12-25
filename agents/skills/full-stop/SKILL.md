---
name: full-stop
description: Take the current change to a reviewed, green PR, and stop before merging.
disable-model-invocation: true
---

# Full Stop

Complete the task end-to-end until the PR is ready for the user to merge. Never
merge it.

## Permissions and guardrails

- You may commit, push, rebase, and `--force-with-lease` on this task's branch.
- You may run direct proof and tests without asking first (browser, device,
  app, dev server), overriding ask-first test rules.
- **Never merge**, enable auto-merge, enter a merge queue, push to the default
  branch, or delegate merging. Disable existing auto-merge and remove the PR
  from any merge queue before starting and before each push.

## Steps

1. **Finish the change:** Create a branch if on the default branch. Make the
   smallest change that solves the goal.
2. **Prove it:** Verify every change directly (repro before/after, repo checks,
   or running the app for UI/runtime work). Delete temporary repro tests unless
   they clear the repo's testing bar.
3. **Review it:** Commit, rebase onto the latest base branch, then run
   `sol-loop`. Skip this only when the diff is just docs, comments, or
   formatting. If the loop ends without approval, stop and ask the user.
4. **Open the PR:** Push, then use `file-pr`, or update the PR that already
   exists. Attach screenshots when they help.
5. **Babysit to ready:** Use `babysit-pr`. Prove any fixes before pushing.
6. **Stop at the gate:** Confirm on the live forge that the PR is open, up to
   date with its base branch, mergeable, and not draft or `WIP:`; that
   auto-merge is off and required checks are green; and that review findings and
   human change requests are resolved. Stop watching and hand off.

## WIP on pushback

If the PR is open and the user pushes back in any way (disagrees, asks for
changes, or questions the diff), mark it WIP immediately before investigating or
editing:

1. Prefix the title with `WIP:`, and on GitHub convert it to a draft
   (`gh pr ready --undo`).
2. Confirm auto-merge is off and the PR is not in a merge queue. If it is
   already merged or closed, stop and report immediately.
3. Keep it WIP while iterating or if handing back unresolved. Once resolved and
   pushed, remove `WIP:` and mark it ready (`gh pr ready`) so CI and review run
   before you stop at the gate.

## Handoff and blockers

Report: PR link, head SHA, readiness state (ready / waiting on human approval /
blocked), proof, review outcome, risks, and explicit confirmation that the PR
is open, unmerged, and whether it is WIP.

If blocked (cannot prove the change, ambiguous goal, obsolete PR, or
out-of-scope action), stop watching and ask the user, through the harness's
question tool if it has one, with your recommendation first.
