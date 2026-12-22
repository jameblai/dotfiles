import { Effect, Option } from "effect"
import { attention, checkThat, complete, defineComponent, incomplete } from "../component.ts"
import { HomeFiles } from "../home-files.ts"
import { Machine } from "../machine.ts"
import { MacosDefaults } from "../macos-defaults.ts"
import { appForDomain, matchesMacosSetting, parseMacosSettings } from "../macos-settings.ts"
import type { MacosSetting } from "../macos-settings.ts"
import { TerminalOutput } from "../terminal-output.ts"

const readSettingsFile = Effect.gen(function*() {
  const machine = yield* Machine
  const files = yield* HomeFiles
  const text = yield* files.readText(`${machine.repo}/macos/defaults.conf`)
  const lines = parseMacosSettings(Option.getOrElse(text, () => ""))
  return {
    settings: lines.flatMap((line) => line.status === "setting" ? [line.setting] : []),
    invalidLines: lines.flatMap((line) => line.status === "invalid" ? [line.lineNumber] : [])
  }
})

const isApplied = Effect.fnUntraced(function*(setting: MacosSetting) {
  const defaults = yield* MacosDefaults
  const current = yield* defaults.read(setting.domain, setting.key)
  return Option.isSome(current) && matchesMacosSetting(setting, current.value)
})

const findDrift = (settings: ReadonlyArray<MacosSetting>) =>
  Effect.filter(settings, (setting) => Effect.map(isApplied(setting), (applied) => !applied))

const lineFormat = "Write them as DOMAIN KEY TYPE VALUE."

const nameOf = (setting: MacosSetting) => `${setting.domain} ${setting.key}`

/** macOS settings in macos/defaults.conf. */
export const macosDefaults = defineComponent({
  name: "macos-defaults",
  title: "macOS settings",
  target: "darwin",
  requirement: "optional",
  install: Effect.gen(function*() {
    const defaults = yield* MacosDefaults
    const output = yield* TerminalOutput
    const { settings, invalidLines } = yield* readSettingsFile
    const changed = yield* findDrift(settings)
    for (const setting of changed) {
      yield* defaults.write(setting)
      yield* output.info(`Set ${nameOf(setting)} to ${setting.value}`)
    }
    // Only when something changed: a restart closes Finder windows.
    const apps = new Set(changed.flatMap((setting) => Option.toArray(appForDomain(setting.domain))))
    for (const app of apps) yield* defaults.restartApp(app)

    if (invalidLines.length > 0) {
      return incomplete(
        `macos/defaults.conf has lines dot cannot read: ${invalidLines.join(", ")}`,
        lineFormat
      )
    }
    // A management profile can accept a write and keep its own value.
    const refused = yield* findDrift(changed)
    return refused.length === 0
      ? complete
      : incomplete(
        `macOS kept its own value for ${refused.map(nameOf).join(", ")}`,
        "Remove them from macos/defaults.conf if a profile manages them."
      )
  }),
  check: Effect.gen(function*() {
    const { settings, invalidLines } = yield* readSettingsFile
    const drift = yield* findDrift(settings)
    return [
      checkThat(
        invalidLines.length === 0,
        "macos/defaults.conf is readable",
        attention(`macos/defaults.conf has unreadable lines: ${invalidLines.join(", ")}`, lineFormat)
      ),
      checkThat(
        drift.length === 0,
        "macOS settings match macos/defaults.conf",
        attention(
          `Settings differ from macos/defaults.conf: ${drift.map(nameOf).join(", ")}`,
          "Run: dot init --only macos-defaults"
        )
      )
    ]
  })
})
