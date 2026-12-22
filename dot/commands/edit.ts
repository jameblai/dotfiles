import { Effect } from "effect"
import { Command } from "effect/cli"
import { Machine } from "../lib/machine.ts"
import { Processes } from "../lib/processes.ts"

/** The `dot edit` command. */
export const edit = Command.make("edit", {}, () =>
  Effect.gen(function*() {
    const machine = yield* Machine
    const processes = yield* Processes
    // EDITOR can carry arguments, such as "code --wait".
    const [program = "nvim", ...args] = machine.editor.trim().split(/\s+/u)
    yield* processes.run(program, [...args, machine.repo], { cwd: machine.repo })
  })).pipe(Command.withDescription("Open the dotfiles in $EDITOR"))
