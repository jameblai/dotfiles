---
name: worktrees
description: Git worktrees in a `.bare` repository root, managed with the `wt` CLI. Use when creating, listing, or removing worktrees, when splitting work across parallel agents, or when setting up a repository for worktrees.
---

# Git worktrees

Each repository lives in one **root**, with every branch checkout as a direct child:

```text
<root>/
  .bare/       # shared bare repository
  .git         # file: "gitdir: ./.bare"
  .worktree/   # optional setup config, never committed
  main/        # worktree for the default branch
  <dir>/       # one worktree per branch
```

Manage worktrees with `wt` from the root or from inside any worktree. `wt --help` is the authoritative reference for commands and flags. When `wt` reports that the repository is not a `.bare` root, or a worktree needs recovery, read [`references/bare-root.md`](references/bare-root.md).

## Create a worktree

```bash
wt new <branch> --json
```

- New branches start from `origin/HEAD` after a fresh fetch, so a stale local `main` never matters. Pass `--base <rev>` to start elsewhere.
- An existing local branch is checked out as-is and never moved. A nonzero `behind` in the output means `origin` has commits the branch lacks; pull them in the worktree when the task needs them.
- The folder is the branch with `/` turned into `-`; pass `--dir <name>` to override.
- `created: false` means the worktree already existed for that branch: rerunning is safe.
- `setup: "failed"` (nonzero exit) means `.worktree/setup` failed. The worktree is kept; inspect and rerun the setup step by hand.

Creation is complete when the JSON `path` exists and `git -C <path> status --short --branch` shows the expected branch.

## Run work in parallel

When you orchestrate several workers:

1. Create one worktree per task with `wt new <branch> --json`, one branch per task.
2. Hand each worker the absolute `path` from the JSON as its only working directory. Each worker edits, builds, and commits inside its own worktree.
3. Track every worktree you created. After its branch is merged or abandoned, remove it as below.

Orchestration is complete when every task's worktree is either removed or reported to the user with its branch and state.

## Remove a worktree

```bash
wt rm <dir> --delete-branch
```

`wt rm` removes only clean, unlocked worktrees you are not inside. Ignored files such as `node_modules` do not count as changes. When it refuses because of uncommitted changes, commit them, or report them to the user: the work may still matter. `--delete-branch` deletes only merged branches; an unmerged branch is kept and reported, and the user decides its fate.

Removal is complete when `wt ls` no longer lists the folder.

## Setup config

A root may hold `.worktree/` with two optional files, applied only when `wt new` creates a worktree:

- `copy`: one glob per line (`#` comments allowed), matched against untracked files in the default-branch worktree (`<root>/main`) and copied into the new worktree. `*` stays within one folder and `**` matches any depth, so `**/.env*` finds every `.env` file, including at the root. `node_modules` is always skipped, and files that already exist in the new worktree are left alone.
- `setup`: an executable run inside the new worktree, such as `pnpm install`. It receives `WT_ROOT` and `WT_PATH` (the new worktree).
