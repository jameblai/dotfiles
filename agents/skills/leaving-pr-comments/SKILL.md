---
name: leaving-pr-comments
description: Use when posting pull request comments on GitHub or Forgejo.
---

# Leaving PR Comments

Use an explicit PR URL or named remote to resolve the target. Otherwise run
`git remote -v` and use `origin`’s fetch URL. Use `gh` for GitHub and `fj` for
Forgejo. Pass the resolved host and repository explicitly; ask only if the
target is still unclear.

Prefix every agent-authored comment left on the user's behalf with this note
callout:

```md
> [!NOTE]
> 🤖 **<model> responding on behalf of <user>**

Actual comment starts here.
```

Use the human-readable name of the model that wrote the comment, as the harness
reports it, and the user's name or login on the target forge. Trust the reported
name even if you don't recognise it: it may be newer than your training cutoff.

If the harness does not expose a model name, use the harness name. Do not guess.

Before posting, check the entire comment, including quoted text and
attachments, for secrets and private details.

Keep the attribution inside the note and the actual reply outside it. The
context line must start with the robot emoji. Do not add a horizontal rule,
Setext underline, heading, signature footer, or a second attribution.

Apply this format to top-level PR comments, inline review comments, replies to
bots or reviewers, and written explanations used before resolving or
dismissing feedback. Do not add it to PR descriptions, commit messages, or text
the user explicitly asked to post verbatim without attribution.

Write the comment itself in a direct style:

- Lead with the conclusion.
- Cite the relevant code, behavior, check, or reproduction.
- Keep it concise and avoid filler, canned thanks, or status narration.
- Distinguish verified facts from judgment.

Preview the final Markdown, then verify the PR on the resolved host and
repository. Post with the selected CLI using the requested comment type. If
the CLI doesn't support an inline comment or reply, say so rather than posting
a top-level substitute. Use `gh-attach` only for GitHub attachments.

When the CLI infers the repository from the working directory, verify and post
from a directory that resolves to the selected repository. For `fj pr comment`,
use the numeric PR ID and, if needed, a temporary Git repo with a valid HEAD
and only the selected repository as `origin`. An unsigned empty commit is
enough; no clone is needed. Clean up the temporary repo afterward.

Verify that the comment or review was posted and return its URL when available.
Resolve a review thread only after its response was posted successfully.
