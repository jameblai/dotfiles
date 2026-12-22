import { Effect, Schema } from "effect"
import { HomeFiles } from "./home-files.ts"
import { Machine } from "./machine.ts"
import { Processes } from "./processes.ts"

/** Failure to get the latest dotfiles from the remote. */
export class PullFailed extends Schema.TaggedError<PullFailed>()("PullFailed", {
  repo: Schema.String,
  message: Schema.String
}) {}

/** Refusal to change this machine from a git worktree. */
export class RunFromWorktree extends Schema.TaggedError<RunFromWorktree>()("RunFromWorktree", {
  repo: Schema.String,
  message: Schema.String
}) {}

/**
 * Checks that this dot belongs to the main checkout, not a worktree.
 *
 * **Details**
 *
 * stow and the skill links point at the checkout that made them, so a run from a worktree would leave
 * the live config pointing at a directory that is soon deleted.
 *
 * @returns Nothing, or fails with `RunFromWorktree`.
 */
export const requireMainCheckout = Effect.gen(function*() {
  const machine = yield* Machine
  const files = yield* HomeFiles
  // A worktree's .git is a file that points at the main checkout.
  if ((yield* files.kindOf(`${machine.repo}/.git`)) !== "file") return
  return yield* new RunFromWorktree({
    repo: machine.repo,
    message: `dot did not run because ${machine.repo} is a git worktree, and your config would then link to it. ` +
      "Run dot from the main checkout, or add --dry-run."
  })
})

/**
 * Pulls the dotfiles, and never creates a merge.
 *
 * @returns Whether the pull changed dot itself, or fails with `PullFailed`.
 */
export const pullDotfiles = Effect.gen(function*() {
  const { repo } = yield* Machine
  const processes = yield* Processes
  const head = Effect.map(
    processes.capture("git", ["-C", repo, "rev-parse", "HEAD"]),
    (result) => result.stdout.trim()
  )
  const before = yield* head
  yield* processes.run("git", ["-C", repo, "pull", "--ff-only"]).pipe(
    Effect.catchTag("CommandExitedNonZero", (error) =>
      Effect.fail(
        new PullFailed({
          repo,
          message: `Could not pull ${repo}: git stopped with exit code ${error.exitCode}, so no component was updated. ` +
            "Fix what git printed, or update without pulling: dot update --no-pull"
        })
      ))
  )
  const after = yield* head
  if (before === after) return "dot unchanged" as const
  const diff = yield* processes.capture("git", ["-C", repo, "diff", "--quiet", before, after, "--", "dot"])
  return diff.exitCode === 0 ? "dot unchanged" as const : "dot changed" as const
})
