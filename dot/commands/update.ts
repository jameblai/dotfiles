import { Effect, Schema } from "effect"
import { Command, Flag } from "effect/cli"
import { dryRunFlag, selectionFlags } from "../lib/command-flags.ts"
import { componentRegistry } from "../lib/component-registry.ts"
import { printPlan, runSteps } from "../lib/component-runner.ts"
import { selectComponents } from "../lib/component-selection.ts"
import type { SelectionFlags } from "../lib/component-selection.ts"
import { pullDotfiles, requireMainCheckout } from "../lib/dotfiles-repo.ts"
import { Machine } from "../lib/machine.ts"
import { Processes } from "../lib/processes.ts"
import { holdRunLock } from "../lib/run-lock.ts"
import { TerminalOutput } from "../lib/terminal-output.ts"

/** Failure of the new dot that an update started, which has already printed why. */
export class RestartedUpdateFailed extends Schema.TaggedError<RestartedUpdateFailed>()("RestartedUpdateFailed", {
  exitCode: Schema.Number,
  message: Schema.String
}) {}

const noPullFlag = Flag.Boolean("no-pull").pipe(
  Flag.withDescription("Update without pulling the dotfiles first"),
  Flag.withDefault(false)
)

// This process already loaded the old code, so run the new version and wait for it. The run
// lock stays with this process; the new one recognizes its parent (see holdRunLock).
const restartUpdate = Effect.fnUntraced(function*(flags: SelectionFlags) {
  const machine = yield* Machine
  const processes = yield* Processes
  const args = [
    "update",
    "--no-pull",
    ...(flags.only === "" ? [] : ["--only", flags.only]),
    ...(flags.skip === "" ? [] : ["--skip", flags.skip])
  ]
  yield* processes.run(`${machine.repo}/dot/bin/dot`, args, { env: { DOT_RESTARTED_BY: String(process.pid) } }).pipe(
    Effect.catchTag("CommandExitedNonZero", (error) =>
      Effect.fail(new RestartedUpdateFailed({ exitCode: error.exitCode, message: "The restarted dot update failed." })))
  )
})

/** The `dot update` command. */
export const update = Command.make(
  "update",
  { ...selectionFlags, dryRun: dryRunFlag, noPull: noPullFlag },
  (flags) =>
    Effect.scoped(Effect.gen(function*() {
      const machine = yield* Machine
      const output = yield* TerminalOutput
      if (flags.dryRun) {
        const selection = yield* selectComponents(componentRegistry, machine, flags)
        yield* printPlan("update", selection)
        if (!flags.noPull) yield* output.info(`Before these: git pull --ff-only in ${machine.repo}`)
        return
      }
      yield* requireMainCheckout
      yield* holdRunLock
      if (!flags.noPull) {
        yield* output.header("Pulling the dotfiles")
        if ((yield* pullDotfiles) === "dot changed") {
          yield* output.info("The pull changed dot, so the new version takes over.")
          return yield* restartUpdate(flags)
        }
      }
      // Names are checked after the pull, which can add components.
      const selection = yield* selectComponents(componentRegistry, machine, flags)
      yield* runSteps("update", selection)
      yield* output.header("Update finished.")
    }))
).pipe(Command.withDescription("Pull the dotfiles, then update everything"))
