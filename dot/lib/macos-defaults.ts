import { Context, Effect, Layer, Option, Schema } from "effect"
import type { MacosSetting } from "./macos-settings.ts"
import { Processes } from "./processes.ts"
import type { CommandNotStarted } from "./processes.ts"

/** Failure to write a macOS setting. */
export class MacosDefaultsFailed extends Schema.TaggedError<MacosDefaultsFailed>()("MacosDefaultsFailed", {
  domain: Schema.String,
  key: Schema.String,
  message: Schema.String
}) {}

/** Service over macOS's user defaults database. */
export class MacosDefaults extends Context.Service<MacosDefaults, {
  /** Returns a setting's value as `defaults read` prints it, or none when it is not set. */
  readonly read: (domain: string, key: string) => Effect.Effect<Option.Option<string>, CommandNotStarted>
  readonly write: (setting: MacosSetting) => Effect.Effect<void, MacosDefaultsFailed | CommandNotStarted>
  /** Quits an app that macOS starts again by itself. */
  readonly restartApp: (app: "Dock" | "Finder") => Effect.Effect<void, CommandNotStarted>
}>()("dot/MacosDefaults") {}

/** Layer that uses the `defaults` command. */
export const layerMacosDefaults = Layer.effect(
  MacosDefaults,
  Effect.gen(function*() {
    const processes = yield* Processes
    return MacosDefaults.of({
      read: (domain, key) =>
        Effect.map(
          processes.capture("defaults", ["read", domain, key]),
          (result) => result.exitCode === 0 ? Option.some(result.stdout.replace(/\n$/u, "")) : Option.none()
        ),
      write: Effect.fnUntraced(function*(setting) {
        const result = yield* processes.capture("defaults", [
          "write",
          setting.domain,
          setting.key,
          `-${setting.type}`,
          String(setting.value)
        ])
        if (result.exitCode === 0) return
        return yield* new MacosDefaultsFailed({
          domain: setting.domain,
          key: setting.key,
          message: `Could not write the macOS setting ${setting.domain} ${setting.key} (${result.stderr.trim()}). ` +
            "Check its line in macos/defaults.conf, then run dot again."
        })
      }),
      restartApp: (app) => Effect.asVoid(processes.capture("killall", [app]))
    })
  })
)
