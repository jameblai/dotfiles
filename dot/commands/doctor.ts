import { Effect } from "effect"
import { Command } from "effect/cli"
import { selectionFlags } from "../lib/command-flags.ts"
import { componentRegistry } from "../lib/component-registry.ts"
import { runChecks } from "../lib/component-runner.ts"
import { selectComponents } from "../lib/component-selection.ts"
import { Machine } from "../lib/machine.ts"

/** The `dot doctor` command. */
export const doctor = Command.make("doctor", selectionFlags, (flags) =>
  Effect.gen(function*() {
    const machine = yield* Machine
    yield* runChecks(yield* selectComponents(componentRegistry, machine, flags))
  })).pipe(Command.withDescription("Check everything and change nothing. Exits 1 if a required check fails."))
