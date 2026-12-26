import { Effect } from "effect"
import { hasAptRepository, installFromAptRepository } from "../apt-repositories.ts"
import type { AptRepository } from "../apt-repositories.ts"
import { themeName } from "../app-themes.ts"
import { attention, checkThat, complete, defineComponent, incomplete } from "../component.ts"
import type { UpdateRequest } from "../component.ts"
import { HomeFiles } from "../home-files.ts"
import { Machine, systemPath } from "../machine.ts"
import { Processes } from "../processes.ts"
import { TerminalOutput } from "../terminal-output.ts"

const importThemeByHand = "Open Rex, turn on Remote Control, then run: dot init --only rex-theme"

const isThemeImported = Effect.gen(function*() {
  const processes = yield* Processes
  const exported = yield* processes.capture("defaults", ["export", "com.superlogical.rex", "-"])
  if (exported.exitCode !== 0) return false
  const themes = yield* processes.capture(
    "plutil",
    ["-extract", "Workspace\\.customThemes", "raw", "-o", "-", "-"],
    { stdin: { text: exported.stdout } }
  )
  return themes.exitCode === 0 &&
    Buffer.from(themes.stdout, "base64").toString("utf8").includes(`"name":"${themeName}"`)
})

const rexServerCli = Effect.map(
  Machine,
  (machine) =>
    `${machine.home}/Library/Application Support/com.superlogical.rex/RexServer/Versions/Current/` +
    "Rex Server.app/Contents/MacOS/rex"
)

/** Rex for Mac's theme. The app keeps imported themes in its own settings. */
export const rexTheme = defineComponent({
  name: "rex-theme",
  title: "Rex theme",
  target: "darwin",
  requirement: "optional",
  install: Effect.gen(function*() {
    const processes = yield* Processes
    const files = yield* HomeFiles
    const rex = yield* rexServerCli
    if (!(yield* files.exists(rex))) {
      const output = yield* TerminalOutput
      yield* output.info("Rex is not installed, so there is no theme to import.")
      return complete
    }
    if (yield* isThemeImported) return complete
    // The import needs the app running with Remote Control on.
    const imported = yield* processes.run(rex, ["config", "reload"]).pipe(
      Effect.andThen(processes.run(rex, ["do", "import_catppuccin_macchiato"])),
      Effect.isSuccess
    )
    return imported ? complete : incomplete("The Rex theme is not imported", importThemeByHand)
  }),
  check: Effect.gen(function*() {
    const files = yield* HomeFiles
    if (!(yield* files.exists(yield* rexServerCli))) return []
    return [
      checkThat(
        yield* isThemeImported,
        "Rex has the Catppuccin theme",
        attention("Rex does not have the Catppuccin theme", importThemeByHand)
      )
    ]
  })
})

// Superlogical's own install steps for the Rex package, snapshot channel.
const rexRepository: AptRepository = {
  name: "Rex",
  keyUrl: "https://pkgs.superlogical.com/rex/keys/rex-archive-keyring.gpg",
  keyFile: "/etc/apt/keyrings/rex-archive-keyring.gpg",
  sourceFile: "/etc/apt/sources.list.d/rex.sources",
  source: () =>
    [
      "Types: deb",
      "URIs: https://pkgs.superlogical.com/rex/apt",
      "Suites: snapshot",
      "Components: main",
      "Signed-By: /etc/apt/keyrings/rex-archive-keyring.gpg",
      ""
    ].join("\n"),
  preferences: {
    file: "/etc/apt/preferences.d/rex",
    text: "Package: rex\nPin: origin pkgs.superlogical.com\nPin-Priority: 1001\n"
  },
  packages: ["rex"],
  installFlags: ["--allow-downgrades"]
}

// Superlogical's rpm repository file, on the snapshot channel like the apt one.
const rexRpmRepositoryFile = "/etc/yum.repos.d/rex.repo"
const rexRpmRepository = [
  "[rex]",
  "name=Rex (snapshot)",
  "baseurl=https://pkgs.superlogical.com/rex/rpm/snapshot/$basearch",
  "enabled=1",
  "gpgcheck=1",
  "repo_gpgcheck=1",
  "gpgkey=https://pkgs.superlogical.com/rex/keys/rex.asc",
  ""
].join("\n")

const installRexOnFedora = Effect.gen(function*() {
  const machine = yield* Machine
  const files = yield* HomeFiles
  const processes = yield* Processes
  const staging = `${machine.home}/.local/state/dot/rpm-${process.pid}`
  yield* Effect.gen(function*() {
    yield* files.ensureDirectory(staging)
    yield* files.replaceText(`${staging}/rex.repo`, rexRpmRepository, { newFileMode: 0o644 })
    // sudo cannot write through our own file service, so stage the file and install it.
    yield* processes.run("sudo", [
      "install",
      "-D",
      "-m",
      "0644",
      `${staging}/rex.repo`,
      systemPath(machine, rexRpmRepositoryFile)
    ])
  }).pipe(Effect.ensuring(Effect.ignore(files.remove(staging))))
  // -y also accepts Superlogical's signing key, which the repository file names.
  yield* processes.run("sudo", ["dnf", "install", "-y", "rex"])
})

const hasRexRepository = Effect.gen(function*() {
  const machine = yield* Machine
  const files = yield* HomeFiles
  return machine.os === "fedora"
    ? yield* files.exists(systemPath(machine, rexRpmRepositoryFile))
    : yield* hasAptRepository(machine, rexRepository)
})

const oldRexProblem = "Rex still runs from /usr/local/bin, not from its package"
const switchRex = "Switching ends every program in its sessions. When ready, run: dot update --only rex-server"

const setUpRexServer = Effect.fnUntraced(function*(request: UpdateRequest) {
  const machine = yield* Machine
  const files = yield* HomeFiles
  const processes = yield* Processes
  const packagedRex = systemPath(machine, "/usr/bin/rex")
  const oldRex = systemPath(machine, "/usr/local/bin/rex")

  if (!(yield* hasRexRepository) || !(yield* files.exists(packagedRex))) {
    yield* machine.os === "fedora" ? installRexOnFedora : installFromAptRepository(rexRepository)
  }
  if (yield* files.exists(oldRex)) {
    // Stopping the old server ends every program in its sessions.
    if (request === "everything") {
      return incomplete(oldRexProblem, switchRex)
    }
    yield* processes.run(oldRex, ["server", "uninstall"])
    yield* processes.run("sudo", ["rm", oldRex])
  }
  // rex.socket serves local rex commands. rex.service also starts the server and its tailnet
  // node at boot; the drop-in in home/rex adds the Tailscale flags, because
  // `rex server tailscale on` lasts only until the server stops.
  const enabled = yield* processes.capture("systemctl", ["--user", "is-enabled", "rex.service"])
  if (request === "named" || enabled.exitCode !== 0) {
    yield* processes.run(packagedRex, ["server", "install"])
    yield* processes.run("systemctl", ["--user", "daemon-reload"])
    yield* processes.run("systemctl", ["--user", "enable", "rex.service"])
  }
  return complete
})

/** Rex server on tsuzuri and mela, from its apt or rpm package. The packages component upgrades it. */
export const rexServer = defineComponent({
  name: "rex-server",
  title: "Rex server",
  target: { hosts: ["tsuzuri", "mela"] },
  requirement: "optional",
  install: setUpRexServer("named"),
  update: setUpRexServer,
  check: Effect.gen(function*() {
    const machine = yield* Machine
    const files = yield* HomeFiles
    const processes = yield* Processes
    const enabled = yield* processes.capture("systemctl", ["--user", "is-enabled", "rex.service"])
    const installAgain = "Run: dot init --only rex-server"
    return [
      checkThat(
        yield* files.exists(systemPath(machine, "/usr/bin/rex")),
        "The Rex package is installed",
        attention("The Rex package is not installed", installAgain)
      ),
      checkThat(
        !(yield* files.exists(systemPath(machine, "/usr/local/bin/rex"))),
        "Rex runs from its package",
        attention(oldRexProblem, switchRex)
      ),
      checkThat(
        enabled.exitCode === 0,
        "The Rex server starts at boot",
        attention("The Rex server does not start at boot", installAgain)
      )
    ]
  })
})
