import { Option } from "effect"

/** One macOS setting that dot keeps at a value. */
export type MacosSetting =
  & { readonly domain: string; readonly key: string }
  & (
    | { readonly type: "bool"; readonly value: boolean }
    | { readonly type: "int" | "float"; readonly value: number }
    | { readonly type: "string"; readonly value: string }
  )

/** Result of parsing one line of the settings file. */
export type MacosSettingsLine =
  | { readonly status: "setting"; readonly setting: MacosSetting }
  | { readonly status: "invalid"; readonly lineNumber: number }

const parseSetting = (line: string): Option.Option<MacosSetting> => {
  const [, domain, key, type, value] = /^(\S+)\s+(\S+)\s+(\S+)\s+(.+)$/u.exec(line) ?? []
  if (domain === undefined || key === undefined || value === undefined) return Option.none()
  switch (type) {
    case "bool":
      return value === "true" || value === "false"
        ? Option.some({ domain, key, type, value: value === "true" })
        : Option.none()
    case "int":
    case "float":
      return Number.isFinite(Number(value)) ? Option.some({ domain, key, type, value: Number(value) }) : Option.none()
    case "string":
      return Option.some({ domain, key, type, value })
    default:
      return Option.none()
  }
}

/** Parses `macos/defaults.conf`: `DOMAIN KEY TYPE VALUE` per line, with `#` comments. */
export const parseMacosSettings = (text: string): ReadonlyArray<MacosSettingsLine> =>
  text.split("\n").flatMap((rawLine, index): ReadonlyArray<MacosSettingsLine> => {
    const line = rawLine.trim()
    if (line === "" || line.startsWith("#")) return []
    return [Option.match(parseSetting(line), {
      onNone: () => ({ status: "invalid", lineNumber: index + 1 }),
      onSome: (setting) => ({ status: "setting", setting })
    })]
  })

/** Reports whether the text `defaults read` printed equals a setting's value. */
export const matchesMacosSetting = (setting: MacosSetting, current: string): boolean => {
  switch (setting.type) {
    case "bool":
      return current === (setting.value ? "1" : "0")
    case "int":
    case "float":
      return current !== "" && Number(current) === setting.value
    case "string":
      return current === setting.value
  }
}

/** Returns the app that must restart to pick up a domain's settings, or none when only a new login does. */
export const appForDomain = (domain: string): Option.Option<"Dock" | "Finder"> => {
  if (domain === "com.apple.dock") return Option.some("Dock")
  if (domain === "com.apple.finder") return Option.some("Finder")
  return Option.none()
}
