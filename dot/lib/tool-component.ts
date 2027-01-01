import { Effect, Result, Schema } from "effect"
import { checkThat, complete, defineComponent, failed, incomplete } from "./component.ts"
import type { Component, ComponentFailure, ComponentServices, Requirement, StepOutcome, Target } from "./component.ts"
import { HomeFiles } from "./home-files.ts"
import { Machine, systemPath } from "./machine.ts"
import { Processes } from "./processes.ts"
import type { CommandOptions } from "./processes.ts"
import { RemoteDownloads } from "./remote-downloads.ts"
import type { InstallScript } from "./remote-downloads.ts"

/** Failure of an install that finished without leaving the tool where dot looks for it. */
export class ToolStillMissing extends Schema.TaggedError<ToolStillMissing>()("ToolStillMissing", {
  tool: Schema.String,
  message: Schema.String
}) {}

/** Where a tool counts as installed: anywhere on PATH, or at one path, under the home directory or not. */
export type ToolLocation =
  | { readonly program: string }
  | { readonly homePath: string }
  | { readonly systemPath: `/${string}` }

/** Command that updates an installed tool. */
export interface UpdateCommand {
  readonly program: string
  readonly args: ReadonlyArray<string>
  readonly env?: Readonly<Record<string, string>>
}

type ComponentEffect<A> = Effect.Effect<A, ComponentFailure, ComponentServices>

/** A command-line tool with its own installer and updater. */
export interface Tool<Name extends string> {
  readonly name: Name
  readonly title: string
  readonly target: Target
  readonly requirement: Requirement
  readonly location: ToolLocation
  /** The tool's install script, or an effect for a tool that has none. */
  readonly installer: InstallScript | ComponentEffect<void>
  /** Runs before the installer, only when the tool is missing. */
  readonly beforeInstall?: ComponentEffect<void>
  /** Update command. Without it, updating only installs a missing tool. */
  readonly updater?: UpdateCommand | ComponentEffect<void>
  /** Runs after every install and update, for settings that belong to the tool. Must be safe to run again. */
  readonly configure?: ComponentEffect<StepOutcome>
}

/** Reports whether a tool is installed. */
export const isToolInstalled = Effect.fnUntraced(function*(location: ToolLocation) {
  if ("program" in location) return yield* Effect.flatMap(Processes, (processes) => processes.isInstalled(location.program))
  const machine = yield* Machine
  return yield* Effect.flatMap(HomeFiles, (files) => files.exists("homePath" in location ? `${machine.home}/${location.homePath}` : systemPath(machine, location.systemPath)))
})

const runCommand = (command: UpdateCommand) =>
  Effect.flatMap(Processes, (processes) => {
    const options: CommandOptions = command.env === undefined ? {} : { env: command.env }
    return processes.run(command.program, command.args, options)
  })

/** Defines the component for a command-line tool: install when missing, update, and check. */
export const defineToolComponent = <const Name extends string>(tool: Tool<Name>): Component<Name> => {
  const { installer, updater } = tool

  const installMissing: ComponentEffect<void> = Effect.gen(function*() {
    yield* tool.beforeInstall ?? Effect.void
    yield* "url" in installer
      ? Effect.flatMap(RemoteDownloads, (downloads) => downloads.runInstallScript(installer))
      : installer
    if (yield* isToolInstalled(tool.location)) return
    return yield* new ToolStillMissing({
      tool: tool.name,
      message: `The ${tool.title} installer finished, but dot cannot find the tool. ` +
        "Read the installer's output for where it went, then run dot again."
    })
  })

  const configure = tool.configure ?? Effect.succeed(complete)

  const install: ComponentEffect<StepOutcome> = Effect.gen(function*() {
    if (!(yield* isToolInstalled(tool.location))) yield* installMissing
    return yield* configure
  })

  const update: ComponentEffect<StepOutcome> = Effect.gen(function*() {
    if (!(yield* isToolInstalled(tool.location))) {
      yield* installMissing
      return yield* configure
    }
    const updated = yield* Effect.result(
      updater === undefined ? Effect.void : "program" in updater ? runCommand(updater) : updater
    )
    const configured = yield* configure
    // The tool is still installed, so a failed update is a warning even for a required tool.
    return Result.isSuccess(updated)
      ? configured
      : incomplete(`${tool.title} did not update. ${updated.failure.message}`, `Retry with: dot update --only ${tool.name}`)
  })

  return defineComponent({
    name: tool.name,
    title: tool.title,
    target: tool.target,
    requirement: tool.requirement,
    install,
    ...(updater === undefined ? {} : { update: () => update }),
    check: Effect.map(isToolInstalled(tool.location), (installed) => [
      checkThat(
        installed,
        `${tool.title}: installed`,
        failed(`${tool.title} is missing`, `Run: dot init --only ${tool.name}`)
      )
    ])
  })
}
