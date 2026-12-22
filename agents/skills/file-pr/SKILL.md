---
name: file-pr
description: File a concise pull request. Use when the user asks to file, open, or create a PR.
---

# File PR

Use an explicit PR URL or named remote to resolve the target. Otherwise run
`git remote -v` and use `origin`’s fetch URL. Use `gh` for GitHub and `fj` for
Forgejo. Pass the resolved host and repository explicitly; ask only if the
target is still unclear.

Check for an existing PR for the head branch on that repository before
creating one. Use
`gh pr list --repo "$host/$owner/$repo" --head "$head"` on GitHub or
`fj pr search --host "$host" --repo "$owner/$repo" --all` on Forgejo (check
open results for the same source repository and branch). If the user supplied
a PR URL, inspect that PR before considering creation. Review the local diff
against the chosen target's base branch.

PR titles usually become commit messages, so follow the repository's title
conventions. Look at recently merged PRs and Git history for examples. Prefer a
concise, human-readable title that explains why the change matters:

BAD

> ❌ perf(server): negotiate permessage-deflate on the websocket

GOOD

> ✅ perf(server): cut websocket frame size by 70%+ with gzipping

Open the description with a simple explanation of the problem based on the
user's original prompt, then briefly explain the solution. Do not lead with an
implementation inventory:

BAD

> ❌ Removed implicit workspace carry-over from every "new thread" entry point (cmd+n / cmd+shift+o, sidebar v1/v2 buttons, command palette). New threads inherit only the project from context; branch, worktree, and env mode always come from the configured defaults. Deleted buildContextualThreadOptions, startNewThreadInProjectFromContext, and the v1 sidebar's seed-context machinery.

GOOD

> ✅ My "new worktree" default was ignored when starting new threads on existing worktrees. Super unintuitive. Now your preferences always apply.

Include a brief Verification section stating how you proved the change, such as
repro command output, a scenario run, or before/after captures. Say what remains
unverified.

End the description with the model name and harness that made the changes, for
example `Created with <model> in <harness>.` Include subagent models that wrote
part of the change. Use the human-readable model name the harness reports, even
if you don't recognise it: it may be newer than your training cutoff. If the
harness reports no model, name the harness without guessing a model.

Before submission, check the title, description, quotes, and attachments for
secrets and private details.

Open a real PR rather than a draft so review bots run. Use the verified head
and base refs and a reviewed body file:

- GitHub: `gh pr create --repo "$host/$owner/$repo" --head "$head" --base "$base" --title "$title" --body-file "$body_file"`.
- Forgejo: `fj pr create --host "$host" --repo "$owner/$repo" --head "$head" --base "$base" --body-file "$body_file" "$title"`.

On GitHub only, if `gh pr create` hits the GraphQL rate limit, check that the
PR wasn't created, then use REST:
`gh api --hostname "$host" "repos/$owner/$repo/pulls" -f title="$title" -f head="$head" -f base="$base" -F body=@"$body_file"`.
Use `gh-attach` only for GitHub attachments. Return the verified PR URL.

Do not post a follow-up PR comment unless it serves the user's request. When a
comment is needed, use the `leaving-pr-comments` skill.
