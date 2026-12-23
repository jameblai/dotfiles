# `.bare` repository roots

## Create a root

From the folder that should contain the root (for example `~/Projects`):

```bash
mkdir <name> && cd <name>
git clone --bare <url> .bare
printf '%s\n' 'gitdir: ./.bare' >.git
git config remote.origin.fetch '+refs/heads/*:refs/remotes/origin/*'
git config core.logAllRefUpdates true
git config worktree.useRelativePaths true
git fetch --prune origin
git remote set-head origin --auto
default=$(git symbolic-ref --short refs/remotes/origin/HEAD | sed 's#^origin/##')
git for-each-ref --format='%(refname:short)' refs/heads | grep -vx "$default" | xargs -r -n1 git branch -D
git worktree add "$default" "$default"
git -C "$default" branch --set-upstream-to="origin/$default" "$default"
```

`git clone --bare` copies every remote branch as a local branch, frozen at clone time. The `branch -D` line deletes those copies so `wt new` tracks `origin` instead of reusing a stale snapshot; they hold nothing that `origin` lacks.

Setup is complete when every invariant below holds and `wt ls` lists the default-branch worktree.

## Convert an existing clone

Create a fresh root next to the old clone, then move work across through Git:

1. In the old clone, list what exists only locally: `git status`, `git stash list`, `git branch -vv` (branches with no upstream or `ahead`), and ignored files worth keeping (`.env*` and similar).
2. Push each local-only branch, or fetch it into the new root with `git -C <root> fetch <old-clone> <branch>:<branch>`. Turn each stash into a commit on a branch before moving it.
3. Copy keepers like `.env*` into `<root>/<default>`, and list them in `<root>/.worktree/copy` so new worktrees get them (`**/.env*` covers every depth).
4. Remove the old clone's linked worktrees with `git worktree remove`, then move the old clone aside rather than deleting it.

Conversion is complete when every branch and stash from step 1 is reachable in the new root and the old clone has been moved aside.

## Invariants

Run from the root:

```bash
git rev-parse --is-bare-repository     # true
git config --get remote.origin.fetch   # +refs/heads/*:refs/remotes/origin/*
git config --get core.logAllRefUpdates # true
git config --get worktree.useRelativePaths # true
git symbolic-ref refs/remotes/origin/HEAD  # refs/remotes/origin/<default>
wt ls                                  # every worktree is a direct child
```

## Recover

- **Stale registrations** (a worktree folder deleted without `wt rm`): `wt prune` lists them, `wt prune --yes` removes them.
- **Moved root or worktree**: run `git worktree repair` from the root, then check `wt ls` and `git -C <path> status --short --branch` for each worktree.
- **`origin/HEAD` missing** (new branches fail to find a base): `git remote set-head origin --auto`.
