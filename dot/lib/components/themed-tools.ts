import { Effect, Option } from "effect"
import { themeName, withBtopTheme, withCodexTheme, withOpencodeTheme } from "../app-themes.ts"
import { attention, checkThat, complete, defineComponent, incomplete } from "../component.ts"
import { HomeFiles } from "../home-files.ts"
import { Machine, systemPath } from "../machine.ts"
import { Processes } from "../processes.ts"
import { editJsonSettings, editTextSettings } from "../settings-files.ts"
import type { JsonSettings } from "../settings-files.ts"
import { TerminalOutput } from "../terminal-output.ts"
import { defineToolComponent } from "../tool-component.ts"

// Apps that write their own settings files, so those files cannot be links into this repo.
// dot edits only its own keys in them.

/** Returns Antigravity's settings with dot's choices set and everything else kept. */
export const withAntigravityDefaults = (settings: JsonSettings): JsonSettings => {
  const { enableTerminalSandbox: _, ...kept } = settings
  return {
    ...kept,
    toolPermission: "always-proceed",
    allowNonWorkspaceAccess: true,
    artifactReviewPolicy: "always-proceed",
    // Antigravity trims prompt history to 2000 entries by default; -1 keeps all of it.
    historySize: -1
  }
}

/** Antigravity CLI and its settings. */
export const antigravity = defineToolComponent({
  name: "antigravity",
  title: "Antigravity CLI",
  target: "all",
  requirement: "optional",
  location: { program: "agy" },
  installer: {
    url: "https://antigravity.google/cli/install.sh",
    shell: "bash",
    // The bootstrapper doesn't forward these flags to its native shell setup.
    adapt: (script) => {
      const setup = "\"$BINARY_PATH\" install "
      return script.includes(setup)
        ? Option.some(script.replaceAll(setup, `${setup}--skip-aliases --skip-path `))
        : Option.none()
    }
  },
  updater: { program: "agy", args: ["update"] },
  // It rewrites settings.json on startup and keeps this machine's trustedWorkspaces there.
  configure: Effect.gen(function*() {
    const machine = yield* Machine
    yield* editJsonSettings(`${machine.home}/.gemini/antigravity-cli/settings.json`, withAntigravityDefaults)
    return complete
  })
})

const removeLegacyOpencode = Effect.gen(function*() {
  const processes = yield* Processes
  // npm-installed OpenCode v1 would hide v2 in ~/.opencode/bin.
  const program = yield* processes.findProgram("opencode")
  if (Option.exists(program, (path) => path.includes("vite-plus/"))) {
    yield* processes.run("npm", ["uninstall", "-g", "opencode-ai"])
  }
})

/** OpenCode and its theme. */
export const opencode = defineToolComponent({
  name: "opencode",
  title: "OpenCode",
  target: "all",
  requirement: "optional",
  location: { homePath: ".opencode/bin/opencode" },
  installer: { url: "https://opencode.ai/v2/install", shell: "bash", args: ["--no-modify-path"] },
  updater: Effect.gen(function*() {
    yield* removeLegacyOpencode
    yield* Effect.flatMap(Processes, (processes) => processes.run("opencode", ["upgrade"]))
  }),
  configure: Effect.gen(function*() {
    const machine = yield* Machine
    yield* removeLegacyOpencode
    yield* editJsonSettings(`${machine.configHome}/opencode/cli.json`, withOpencodeTheme)
    return complete
  })
})

// npm-installed Codex ran under Vite+'s Node, so its updater installed into a prefix that
// wasn't on PATH, and Codex offered the same update on every launch. Remove every npm copy:
// one left on PATH also makes the standalone installer edit shell config.
const removeNpmCodex = Effect.gen(function*() {
  const machine = yield* Machine
  const processes = yield* Processes
  const files = yield* HomeFiles
  const npmPackage = "@openai/codex"
  if (yield* files.exists(systemPath(machine, `/opt/homebrew/lib/node_modules/${npmPackage}`))) {
    yield* processes.run(systemPath(machine, "/opt/homebrew/bin/npm"), ["uninstall", "-g", npmPackage])
  }
  for (const vpHome of [`${machine.home}/.vite-plus`, `${machine.home}/.local/share/vite-plus`]) {
    const vp = `${vpHome}/bin/vp`
    if (yield* files.exists(vp)) {
      const globals = yield* processes.capture(vp, ["list", "-g"])
      if (globals.stdout.split("\n").some((line) => line.startsWith(`${npmPackage}@`))) {
        yield* processes.run(vp, ["remove", "-g", npmPackage])
      }
    }
    for (const version of yield* files.listDirectory(`${vpHome}/js_runtime/node`)) {
      const runtime = `${vpHome}/js_runtime/node/${version}`
      // Vite+ keeps a lock file beside each runtime, such as 24.24.0.lock, and looking inside a file fails.
      if ((yield* files.kindOf(runtime)) !== "directory") continue
      if (!(yield* files.exists(`${runtime}/lib/node_modules/${npmPackage}`))) continue
      yield* processes.run(`${runtime}/bin/node`, [
        `${runtime}/lib/node_modules/npm/bin/npm-cli.js`,
        "uninstall",
        "-g",
        npmPackage
      ])
    }
  }
})

/**
 * Codex and its theme.
 *
 * **Details**
 *
 * Uses the standalone installer on both machines. The binary lives in ~/.codex/packages/standalone
 * and ~/.local/bin/codex links to it, so Codex's own updater replaces the binary that runs.
 */
export const codex = defineToolComponent({
  name: "codex",
  title: "Codex",
  target: "all",
  requirement: "optional",
  location: { homePath: ".local/bin/codex" },
  beforeInstall: removeNpmCodex,
  installer: { url: "https://chatgpt.com/codex/install.sh", shell: "sh", env: { CODEX_NON_INTERACTIVE: "1" } },
  updater: { program: "codex", args: ["update"], env: { CODEX_NON_INTERACTIVE: "1" } },
  // Codex keeps trusted projects and other state in config.toml.
  configure: Effect.gen(function*() {
    const machine = yield* Machine
    yield* editTextSettings(`${machine.home}/.codex/config.toml`, withCodexTheme, 0o600)
    return complete
  })
})

/** btop's theme. btop rewrites its config on exit and fills in every other setting itself. */
export const btop = defineComponent({
  name: "btop",
  title: "btop theme",
  target: "all",
  requirement: "optional",
  install: Effect.gen(function*() {
    const machine = yield* Machine
    yield* editTextSettings(`${machine.configHome}/btop/btop.conf`, withBtopTheme, 0o644)
    return complete
  }),
  check: Effect.gen(function*() {
    const machine = yield* Machine
    const files = yield* HomeFiles
    const config = Option.getOrElse(yield* files.readText(`${machine.configHome}/btop/btop.conf`), () => "")
    return [
      checkThat(
        config !== "" && withBtopTheme(config) === config,
        "btop uses the Catppuccin theme",
        attention("btop does not use the Catppuccin theme", "Run: dot init --only btop")
      )
    ]
  })
})

/** Plannotator's dark theme, whose file is a dotfile. The light half keeps its own setting. */
export const plannotator = defineComponent({
  name: "plannotator",
  title: "Plannotator theme",
  target: "all",
  requirement: "optional",
  install: Effect.gen(function*() {
    const processes = yield* Processes
    if (!(yield* processes.isInstalled("plannotator"))) {
      const output = yield* TerminalOutput
      yield* output.info("Plannotator is not installed, so there is no theme to set.")
      return complete
    }
    const applied = yield* Effect.isSuccess(processes.run("plannotator", ["theme", "use", themeName, "--dark"]))
    return applied
      ? complete
      : incomplete("The Plannotator theme is not set", "Update Plannotator, then run: dot init --only plannotator")
  }),
  // Plannotator has no command that prints the theme in use, so check the theme's file.
  check: Effect.gen(function*() {
    const machine = yield* Machine
    const processes = yield* Processes
    const files = yield* HomeFiles
    if (!(yield* processes.isInstalled("plannotator"))) return []
    return [
      checkThat(
        yield* files.exists(`${machine.home}/.plannotator/themes/${themeName}.json`),
        "Plannotator has the Catppuccin theme",
        attention("Plannotator's Catppuccin theme is missing", "Run: dot init --only stow,plannotator")
      )
    ]
  })
})
