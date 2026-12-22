import { Effect } from "effect"
import { Command } from "effect/cli"
import { dryRunFlag, selectionFlags } from "../lib/command-flags.ts"
import { componentRegistry } from "../lib/component-registry.ts"
import { printPlan, runSteps } from "../lib/component-runner.ts"
import { selectComponents } from "../lib/component-selection.ts"
import { requireMainCheckout } from "../lib/dotfiles-repo.ts"
import { Machine } from "../lib/machine.ts"
import { holdRunLock } from "../lib/run-lock.ts"
import { TerminalOutput } from "../lib/terminal-output.ts"

/** The `dot init` command. */
export const init = Command.make("init", { ...selectionFlags, dryRun: dryRunFlag }, (flags) =>
  Effect.scoped(Effect.gen(function*() {
    const machine = yield* Machine
    const output = yield* TerminalOutput
    const selection = yield* selectComponents(componentRegistry, machine, flags)
    if (flags.dryRun) return yield* printPlan("init", selection)
    yield* requireMainCheckout
    yield* holdRunLock
    yield* runSteps("init", selection)
    yield* output.header("Done. Open a new terminal.")
  }))).pipe(Command.withDescription("Install everything on this machine. Safe to run again."))
