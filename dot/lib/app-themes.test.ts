import { describe, expect, test } from "bun:test"
import { withBtopTheme, withCodexTheme, withOpencodeTheme } from "./app-themes.ts"
import { withLine } from "./components/yubikey.ts"
import { withAntigravityDefaults } from "./components/themed-tools.ts"

const themeOf = (config: string) => (Bun.TOML.parse(config) as { tui: Record<string, unknown> }).tui["theme"]

describe("withCodexTheme", () => {
  test.each([
    ["an empty file", ""],
    ["no tui table", "model = \"gpt\"\n\n[projects.\"/a\"]\ntrust_level = \"trusted\"\n"],
    ["a tui table without a theme", "[tui]\nnotifications = true\n\n[other]\ntheme = \"keep\"\n"],
    ["another theme", "[tui] # look\nnotifications = true\ntheme = \"old\"\n"],
    ["a nested tui table after it", "[tui]\ntheme = \"old\"\n[tui.keymap]\ntheme = \"keep\"\n"]
  ])("sets the theme with %s, and is stable", (_, config) => {
    const edited = withCodexTheme(config)
    expect(themeOf(edited)).toBe("catppuccin-macchiato")
    expect(withCodexTheme(edited)).toBe(edited)
  })

  test("keeps comments, order and other tables' theme keys", () => {
    expect(withCodexTheme("# mine\na = 1\n\n[tui]\ntheme = \"old\"\nb = 2 # why\n\n[c]\ntheme = \"keep\"\n")).toBe(
      "# mine\na = 1\n\n[tui]\ntheme = \"catppuccin-macchiato\"\nb = 2 # why\n\n[c]\ntheme = \"keep\"\n"
    )
  })
})

describe("withBtopTheme", () => {
  test("replaces only the theme line, and is stable", () => {
    const edited = withBtopTheme("#? btop\ncolor_theme = \"Default\"\ntruecolor = True\n")
    expect(edited).toBe("#? btop\ntruecolor = True\ncolor_theme = \"catppuccin_macchiato\"\n")
    expect(withBtopTheme(edited)).toBe(edited)
  })

  test("starts a new config with only the theme", () => {
    expect(withBtopTheme("")).toBe("color_theme = \"catppuccin_macchiato\"\n")
  })
})

describe("app settings", () => {
  test("OpenCode keeps other settings and other theme keys", () => {
    expect(withOpencodeTheme({ a: 1, theme: { mode: "dark", name: "old" } })).toEqual({
      a: 1,
      theme: { mode: "dark", name: "catppuccin-macchiato" }
    })
    expect(withOpencodeTheme({ theme: "old" })).toEqual({ theme: { name: "catppuccin-macchiato" } })
  })

  test("Antigravity keeps trusted workspaces and drops the sandbox key", () => {
    expect(withAntigravityDefaults({ trustedWorkspaces: ["/a"], enableTerminalSandbox: true })).toEqual({
      trustedWorkspaces: ["/a"],
      toolPermission: "always-proceed",
      allowNonWorkspaceAccess: true,
      artifactReviewPolicy: "always-proceed"
    })
  })

  test("withLine adds a missing line on its own line", () => {
    expect(withLine("a", "b")).toBe("a\nb\n")
    expect(withLine("a\nb\n", "b")).toBe("a\nb\n")
  })
})
