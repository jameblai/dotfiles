import { BunRuntime, BunServices } from "@effect/platform-bun"
import { Data, Effect, Layer, Runtime } from "effect"
import { CliError, Command } from "effect/cli"
import { realpathSync } from "node:fs"
import { components } from "../commands/components.ts"
import { doctor } from "../commands/doctor.ts"
import { edit } from "../commands/edit.ts"
import { init } from "../commands/init.ts"
import { packageCommand } from "../commands/package.ts"
import { update } from "../commands/update.ts"
import { layerHomeFiles } from "./home-files.ts"
import { layerMachine } from "./machine.ts"
import { layerMacosDefaults } from "./macos-defaults.ts"
import { layerPackageManager } from "./package-manager.ts"
import { layerProcesses } from "./processes.ts"
import { layerRemoteDownloads } from "./remote-downloads.ts"
import { layerTerminalOutput, TerminalOutput } from "./terminal-output.ts"

// Exits with 1 after the reason is already on the terminal.
class DotFailed extends Data.TaggedError("DotFailed") {
  override readonly [Runtime.errorReported] = false
}

const repo = realpathSync(`${import.meta.dir}/../..`)
const isColorTerminal = process.stdout.isTTY === true && (process.env["NO_COLOR"] ?? "") === ""

const layerDot = Layer.mergeAll(layerPackageManager, layerRemoteDownloads, layerMacosDefaults).pipe(
  Layer.provideMerge(Layer.mergeAll(layerProcesses, layerHomeFiles)),
  Layer.provideMerge(layerMachine(repo))
)

// Outside layerDot, so a machine dot cannot read still gets a readable error.
const layerTerminal = Layer.merge(layerTerminalOutput(isColorTerminal ? "color" : "plain"), BunServices.layer)

const dot = Command.make("dot").pipe(
  Command.withDescription("Set up, update and check this machine from the dotfiles"),
  Command.withSubcommands([init, update, doctor, components, packageCommand, edit])
)

Command.run(dot, { version: "1.0.0" }).pipe(
  Effect.provide(layerDot),
  Effect.catch((error) =>
    Effect.gen(function*() {
      const output = yield* TerminalOutput
      // Usage errors are already on the terminal, and carry their own exit code.
      if (CliError.isCliError(error)) return yield* Effect.fail(error)
      if (error._tag !== "RestartedUpdateFailed") yield* output.failure(error.message)
      return yield* new DotFailed()
    })
  ),
  Effect.provide(layerTerminal),
  BunRuntime.runMain
)
