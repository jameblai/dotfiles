import { Effect, Option } from "effect"
import { complete } from "../component.ts"
import { Machine } from "../machine.ts"
import { Processes } from "../processes.ts"
import { RemoteDownloads } from "../remote-downloads.ts"
import { defineToolComponent } from "../tool-component.ts"

// Tools that update themselves. None of their installers may edit shell config:
// config.fish is a link into this repo and already sets up PATH.

const updateBun = Effect.gen(function*() {
  const machine = yield* Machine
  const processes = yield* Processes
  const program = yield* processes.findProgram("bun")
  // Older setups got Bun from npm through Vite+, whose copy comes first on PATH.
  const isOwnInstall = Option.exists(program, (path) => path.startsWith(`${machine.home}/.bun/`))
  yield* isOwnInstall
    ? processes.run("bun", ["upgrade"])
    : processes.run("npm", ["install", "-g", "--allow-scripts=bun", "bun@latest"])
})

/** Bun, which runs dot. On macOS it comes from the Brewfile. */
export const bun = defineToolComponent({
  name: "bun",
  title: "Bun",
  target: "debian",
  requirement: "required",
  location: { program: "bun" },
  // The installer edits the config of the shell in SHELL, and leaves an unknown one alone.
  installer: { url: "https://bun.sh/install", shell: "bash", env: { SHELL: "none" } },
  updater: updateBun
})

const vitePlusEnv = { VP_SELF_SETUP_NO_MODIFY_PATH: "1" }

/** Vite+, which provides Node.js, npm and pnpm. */
export const vitePlus = defineToolComponent({
  name: "vite-plus",
  title: "Vite+ and Node.js",
  target: "all",
  requirement: "required",
  location: { program: "vp" },
  installer: {
    url: "https://vite.plus",
    shell: "bash",
    env: { ...vitePlusEnv, CI: "1", VP_NODE_MANAGER: "yes" }
  },
  updater: Effect.gen(function*() {
    const processes = yield* Processes
    yield* processes.run("vp", ["upgrade"], { env: vitePlusEnv })
    yield* processes.run("vp", ["env", "install", "lts"])
  }),
  configure: Effect.gen(function*() {
    const processes = yield* Processes
    yield* processes.run("vp", ["env", "default", "lts"])
    // By default Vite+ prefers any npm or pnpm already on PATH. Homebrew's node (a
    // basedpyright dependency) brings its own npm, so make Vite+'s copies win.
    yield* processes.run("vp", ["env", "on", "npm"])
    yield* processes.run("vp", ["env", "on", "pnpm"])
    return complete
  })
})

/** Rust, through rustup. */
export const rust = defineToolComponent({
  name: "rust",
  title: "Rust",
  target: "all",
  requirement: "optional",
  location: { program: "rustup" },
  installer: { url: "https://sh.rustup.rs", shell: "sh", args: ["-y", "--no-modify-path"] },
  updater: { program: "rustup", args: ["update"] }
})

/** Claude Code. */
export const claudeCode = defineToolComponent({
  name: "claude-code",
  title: "Claude Code",
  target: "all",
  requirement: "optional",
  location: { program: "claude" },
  installer: { url: "https://claude.ai/install.sh", shell: "bash" },
  updater: { program: "claude", args: ["update"] }
})

/** Grok CLI. */
export const grok = defineToolComponent({
  name: "grok",
  title: "Grok CLI",
  target: "all",
  requirement: "optional",
  location: { program: "grok" },
  // The installer has no flag to leave shell config alone, but does so for an unknown shell.
  installer: { url: "https://x.ai/cli/install.sh", shell: "bash", env: { SHELL: "none" } },
  updater: { program: "grok", args: ["update"], env: { SHELL: "none" } }
})

/** Pi, the coding agent. Needs the Node.js from Vite+. */
export const pi = defineToolComponent({
  name: "pi",
  title: "Pi",
  target: "all",
  requirement: "optional",
  location: { program: "pi" },
  installer: {
    url: "https://pi.dev/install.sh",
    shell: "sh",
    // The installer asks questions on /dev/tty even without a terminal on standard input. With a
    // missing path it takes the defaults: install into ~/.pi/agent, link ~/.local/bin/pi, and
    // leave shell config alone.
    adapt: (script) => Option.some(script.replaceAll("/dev/tty", "/nonexistent/tty"))
  },
  updater: { program: "pi", args: ["update", "--all"] }
})

/**
 * browse, which Pi's and Antigravity's MCP configs start. Only the program: pairing a browser is
 * manual.
 */
export const browse = defineToolComponent({
  name: "browse",
  title: "browse",
  target: "all",
  requirement: "optional",
  location: { homePath: ".local/bin/browse" },
  installer: Effect.gen(function*() {
    const machine = yield* Machine
    const downloads = yield* RemoteDownloads
    yield* downloads.runInstallScript({
      url: "https://opencode.ai/browse/install",
      shell: "bash",
      args: ["--no-setup"],
      env: { XDG_BIN_HOME: `${machine.home}/.local/bin` }
    })
  }),
  updater: { program: "browse", args: ["update"] }
})

const installCuaDriver = Effect.gen(function*() {
  const machine = yield* Machine
  const downloads = yield* RemoteDownloads
  yield* downloads.runInstallScript({
    url: "https://cua.ai/driver/install.sh",
    shell: "bash",
    args: ["--bin-dir", `${machine.home}/.local/bin`, "--no-connect", "--no-test", "--no-modify-path"]
  })
})

/** Cua Driver. Only macOS has a local desktop, and Pi's computer MCP uses this exact path. */
export const cuaDriver = defineToolComponent({
  name: "cua-driver",
  title: "Cua Driver",
  target: "darwin",
  requirement: "optional",
  location: { homePath: ".local/bin/cua-driver" },
  installer: installCuaDriver,
  // Its own `update --apply` reruns the installer without our flags, which keep it from
  // editing agent and shell config.
  updater: Effect.gen(function*() {
    const processes = yield* Processes
    const check = yield* processes.capture("cua-driver", ["check-update", "--json", "--no-cache"])
    if (/"update_available":\s*true/u.test(check.stdout)) yield* installCuaDriver
  })
})
