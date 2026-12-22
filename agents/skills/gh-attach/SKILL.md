---
name: gh-attach
description: Upload images or videos to GitHub PRs, issues, and comments with gh --attach. Use when attaching screenshots, recordings, or visual evidence to GitHub.
---

# GitHub CLI attachments

Upload local images and videos directly from the terminal with `gh` and its repeatable `--attach` flag.

## Supported commands

`--attach` works on `gh pr create`, `gh pr edit`, `gh pr comment`, `gh issue create`, `gh issue edit`, and `gh issue comment`. Each command accepts up to 50 `--attach` flags.

`gh issue edit` accepts `--attach` only when editing a single issue.

`gh pr review` has no `--attach` flag. Post review media with `gh pr comment`, or add it to the PR description with `gh pr edit`.

Check `gh <command> --help` for other command flags such as `--edit-last`.

## Placement and body rewriting

Two placement modes control where an attachment lands:

- **Inline.** Reference the local file path inside `--body` or `--body-file`, such as `![Palette comparison](./palette.png)`, and pass the same file with `--attach`. `gh` uploads the file and rewrites the Markdown reference in place to the uploaded asset URL, keeping the alt text written in the body. Paths inside `--body-file` resolve relative to that file's directory, falling back to the working directory.
- **Appended.** `gh` appends any `--attach` file that the body does not reference to the end of the body or comment.

When running `gh pr edit` or `gh issue edit` without `--body` or `--body-file`, `gh` preserves the existing body and appends the attachments. Passing `--body` or `--body-file` replaces the entire body. To embed media inside a specific section of an existing PR, fetch the current body first, add the local Markdown reference in place, and pass the updated file back with `--body-file` and `--attach`.

```sh
# Append a screenshot to an existing PR body with alt text
gh pr edit 314 --attach './palette.png#24-colour dark-mode comparison'

# Embed an image inline in a specific section and append a video recording
gh pr view 314 --json body --jq .body > /tmp/pr-body.md
# Edit /tmp/pr-body.md to include ![Palette comparison](./palette.png)
gh pr edit 314 --body-file /tmp/pr-body.md \
  --attach ./palette.png \
  --attach ./walkthrough.mp4

# Post a comment with multiple attachments
gh pr comment 314 \
  --body 'Before and after states:' \
  --attach './before.png#Before fix' \
  --attach './after.png#After fix'
```

## Alt text and videos

For images appended without an inline Markdown reference, specify alt text after `#`, as in `--attach './login.png#The login error state'`. If you omit `#`, `gh` uses the filename. An inline Markdown reference keeps its own alt text.

Videos render as an embedded player and take no alt text. Pass video paths with no `#` suffix, as in `--attach ./demo.mp4`.

## Limits and failure handling

- **Formats and sizes.** Images support `png`, `jpg`, `jpeg`, `gif`, `webp`, and `svg` up to 10 MB per file. Videos support `mp4`, `mov`, and `webm` up to 10 MB on free plans and 100 MB on paid plans.
- **Environment.** `--attach` requires `gh` v2.99.0 or newer, write access to the target repository, and GitHub.com or GitHub Enterprise Cloud. GitHub Enterprise Server does not support `--attach`. Run `gh --version` if `gh` rejects the flag.
- **Partial uploads.** On `create` and `edit`, if some uploads succeed and others fail, `gh` still creates or updates the PR or issue with the successful attachments, prints its URL to stdout, and exits non-zero. Inspect the PR or issue before retrying so you do not create a duplicate PR or upload the same file twice.

## Verification

After uploading, confirm the command exited with status 0 and inspect the updated PR or issue with `gh pr view --json body --jq .body`, `gh pr view --comments`, or `gh issue view` to verify that `gh` rewrote every local path to a hosted GitHub asset URL in the expected place.
