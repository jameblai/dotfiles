import { Effect } from "effect"
import { Command, Flag } from "effect/cli"
import { formatTarget, runsOn } from "../lib/component.ts"
import { componentRegistry } from "../lib/component-registry.ts"
import { Machine } from "../lib/machine.ts"
import { TerminalOutput } from "../lib/terminal-output.ts"

const namesFlag = Flag.Boolean("names").pipe(
  Flag.withDescription("Print only the names"),
  Flag.withDefault(false)
)

/** The `dot components` command. */
export const components = Command.make("components", { names: namesFlag }, (flags) =>
  Effect.gen(function*() {
    const machine = yield* Machine
    const output = yield* TerminalOutput
    const rows = componentRegistry.map((component) => [
      component.name,
      formatTarget(component.target),
      component.requirement,
      runsOn(component.target, machine) ? "yes" : "no",
      component.title
    ])
    if (flags.names) return yield* output.plain(componentRegistry.map((component) => component.name).join("\n"))
    const table = [["NAME", "RUNS ON", "REQUIREMENT", "HERE", "TITLE"], ...rows]
    const widths = [0, 1, 2, 3].map((column) => Math.max(...table.map((row) => row[column]?.length ?? 0)))
    yield* output.plain(
      table.map((row) => row.map((cell, column) => cell.padEnd(widths[column] ?? 0)).join("  ")).join("\n")
    )
  })).pipe(Command.withDescription("List what dot manages, in run order"))
