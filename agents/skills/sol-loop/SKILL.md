---
name: sol-loop
description: Review a change with GPT Sol in a loop until both agents agree. Use when the user says "sol loop", or another skill calls for it.
---

# Sol Loop

Have a second model review your code in a loop before (or after) opening a PR.

Make the smallest possible changes to satisfy the reviewer, and push back on
scope creep.

## Reviewer

Use the newest GPT Sol model available, at high effort, unless the user names
another model. Start a new reviewer in a fresh context for every round and every
loop. Run one at a time, through the first of these that can reach it:

1. **The harness's own delegation or subagent tool.** Prefer this even when a
   CLI would work: the user can then see and steer the review next to this
   thread. Give it a review role if the tool has one.
2. **In Pi, another `pi`**, run from the repo with the brief in a file outside
   it. Pick the highest-versioned plain `gpt-*-sol` that `pi --list-models sol`
   shows for the `openai-codex` provider:

   ```bash
   pi -p --no-session --model openai-codex/<sol model id> --thinking high @<brief file> > <reply file>
   ```

3. **In any other harness, Codex CLI**, with the brief in a file outside the repo:

   ```bash
   codex exec -m <sol model id> --effort high -C <repo> -o <reply file> - < <brief file>
   ```

If none of these can reach a Sol model, tell the user rather than reviewing the change
yourself.

## Budget

- Up to 3 rounds (up to 5 for security, auth, permissions, data loss, or
  concurrency, or if the user asks).
- Stop early if a round only has nits, or if your edits are only docs,
  comments, formatting, or deleting redundant tests.

## 1. Scope

Check `git status --short` and keep unrelated changes out of scope (stop and
ask if they overlap). Find the base commit: `git merge-base HEAD
<remote>/<base-branch>` after a fetch, or `HEAD` for uncommitted work only. Run
the relevant checks before sending for review.

## 2. Review brief

Send this brief in round 1:

```
Review only. Do not edit, commit, push, comment on PRs, or start subagents.
Repo: <abs path>
Base: <sha> (diff with `git diff <base> [-- <paths>]`, plus untracked files in `git status --short`)
Intent: <1-2 sentences>
Out of scope: <scope>
Checks: <results; note missing or pre-failing>

Read surrounding code. Find real bugs, broken callers, or mismatches with intent.
Skip style unless it hides a bug. Favor the smallest change.
Flag unneeded code, guards, or low-value tests (say whether to delete, trim, or fold).
Do not ask for tests on rare edge cases, UI polish, or nits. Only ask for a test if you name the realistic regression and why existing checks miss it.

Severity: blocker (intent is broken), should (real bug callers will hit), nit (everything else).
Reply format:
VERDICT: APPROVE or CHANGES
S1 [blocker|should|nit] <file>:<line> <issue>. Fix: <suggestion>
```

## 3. Handle findings

Verify each finding and its severity yourself. Rare edge cases, other paths,
or bare "add a test" asks are nits no matter how they are labeled.

- **Agree:** Make the smallest fix (prefer deleting or narrowing code over
  adding helpers, caches, or options) and prove it works. Keep a permanent test
  only if it clears the repo's testing bar.
- **Disagree:** Reply with concrete evidence (`file:line`, test, or output).
- **Nit or out of scope:** Decline in one line and note it as a follow-up.

Re-run checks and `git diff --shortstat <base>`. If the change grew meaningfully
from review fixes, stop and check with the user before doing more.

## 4. Follow-up rounds

Run another round only if a blocker or `should` is still open, or if behavior
code changed after the last review.

Send the new reviewer the original brief, the earlier findings with their IDs,
what you fixed or disputed (with evidence), and the diff since the last round.
Ask it to check only open findings and changed code, and mark each old ID as
`resolved` or `still open: <reason>`.

## 5. Finish

- **Approved:** No open blockers or `should` items on the current diff.
- **Stuck or out of rounds:** Summarize both sides in 2-3 lines each and let
  the user decide. Hitting the round limit is not approval.

Do not push during the loop. Push after approval only if the user or the calling
skill asked for it. When there is a PR, add this above its model attribution:

`Reviewed with sol-loop: <N> rounds with <model display name>. Verdict: approved.`

Summarize: rounds, model used, diff size before and after, what changed,
declined findings, and whether you pushed.
