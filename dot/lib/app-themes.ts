import type { JsonSettings } from "./settings-files.ts"

/** Name of the theme every tool uses. */
export const themeName = "catppuccin-macchiato"

const isJsonObject = (value: unknown): value is JsonSettings =>
  typeof value === "object" && value !== null && !Array.isArray(value)

/** Returns OpenCode's `cli.json` settings with the theme set and everything else kept. */
export const withOpencodeTheme = (settings: JsonSettings): JsonSettings => ({
  ...settings,
  theme: { ...(isJsonObject(settings["theme"]) ? settings["theme"] : {}), name: themeName }
})

/** Returns btop's config with the theme line set and everything else kept. */
export const withBtopTheme = (config: string): string => {
  const line = "color_theme = \"catppuccin_macchiato\""
  if (config.split("\n").includes(line)) return config
  const others = config.trim() === ""
    ? []
    : config.replace(/\n$/u, "").split("\n").filter((other) => !/^color_theme\s*=/u.test(other))
  return `${[...others, line].join("\n")}\n`
}

/**
 * Returns Codex's `config.toml` with `tui.theme` set and everything else kept.
 *
 * **Details**
 *
 * Edits lines instead of parsing the file, because Codex's comments and order must survive.
 */
export const withCodexTheme = (config: string): string => {
  const line = `theme = "${themeName}"`
  const lines = config.replace(/\n$/u, "").split("\n")
  const isHeader = (text: string) => /^\s*\[/u.test(text)
  const tuiStart = lines.findIndex((text) => /^\s*\[tui\]\s*(#.*)?$/u.test(text))
  if (tuiStart === -1) {
    return `${config.trim() === "" ? "" : `${lines.join("\n")}\n\n`}[tui]\n${line}\n`
  }
  const nextHeader = lines.findIndex((text, index) => index > tuiStart && isHeader(text))
  const tuiEnd = nextHeader === -1 ? lines.length : nextHeader
  const tui = lines.slice(tuiStart + 1, tuiEnd).filter((text) => !/^\s*theme\s*=/u.test(text))
  return `${[...lines.slice(0, tuiStart + 1), line, ...tui, ...lines.slice(tuiEnd)].join("\n")}\n`
}
