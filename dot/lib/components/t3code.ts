import { Effect } from "effect"
import { attention, checkThat, complete, defineComponent } from "../component.ts"
import type { UpdateRequest } from "../component.ts"
import { HomeFiles } from "../home-files.ts"
import { Machine } from "../machine.ts"
import { Processes } from "../processes.ts"
import { RemoteDownloads } from "../remote-downloads.ts"
import { TerminalOutput } from "../terminal-output.ts"

const serviceFile = Effect.map(Machine, (machine) => `${machine.home}/.config/systemd/user/t3code.service`)

const lingers = Effect.gen(function*() {
  const machine = yield* Machine
  const processes = yield* Processes
  const result = yield* processes.capture("loginctl", ["show-user", machine.user, "--property=Linger", "--value"])
  return result.stdout.trim() === "yes"
})

// Without lingering, systemd stops the user's services, and so T3 Code, when they log out.
const keepRunningAfterLogout = Effect.gen(function*() {
  const machine = yield* Machine
  const processes = yield* Processes
  if (!(yield* lingers)) yield* processes.run("sudo", ["loginctl", "enable-linger", machine.user])
})

// Each step runs only when something is missing, because restarting the service interrupts
// its agents.
const installMissing = Effect.gen(function*() {
  const machine = yield* Machine
  const files = yield* HomeFiles
  const processes = yield* Processes
  const downloads = yield* RemoteDownloads
  const output = yield* TerminalOutput
  if (!(yield* processes.isInstalled("t3"))) {
    yield* downloads.runInstallScript({ url: "https://t3.codes/install.sh", shell: "sh" })
  }
  yield* keepRunningAfterLogout
  if (yield* files.exists(yield* serviceFile)) return complete

  // Let devices on the LAN and tailnet connect; they still need a pairing code.
  const environmentFile = `${machine.home}/.t3/service.env`
  if (!(yield* files.exists(environmentFile))) {
    yield* files.replaceText(environmentFile, "T3CODE_LAN=true\n", { newFileMode: 0o600 })
  }
  yield* processes.run("t3", ["service", "install"], { stdin: "nothing" })
  // Keep the server, SSH and Tailscale up when agents use all the memory. The
  // out-of-memory setting applies after a restart.
  yield* processes.run("t3", ["service", "protect", "--yes"], { stdin: "nothing" })
  yield* processes.run("t3", ["service", "restart"], { stdin: "nothing" })
  yield* output.info("Run \"t3 connect\" to sign in to T3 Connect.")
  return complete
})

/** T3 Code as a user service on tsuzuri and mela that keeps running after logout. perlica has the desktop app. */
export const t3code = defineComponent({
  name: "t3code",
  title: "T3 Code",
  target: { hosts: ["tsuzuri", "mela"] },
  requirement: "optional",
  install: installMissing,
  update: (request: UpdateRequest) =>
    Effect.gen(function*() {
      const processes = yield* Processes
      const output = yield* TerminalOutput
      if (!(yield* processes.isInstalled("t3"))) return yield* installMissing
      if (request === "everything") {
        yield* output.info("Left alone, because updating interrupts its agents. Update with: dot update --only t3code")
        return yield* installMissing
      }
      yield* processes.run("t3", ["update"], { stdin: "nothing" })
      return yield* installMissing
    }),
  check: Effect.gen(function*() {
    const files = yield* HomeFiles
    const processes = yield* Processes
    const installAgain = "Run: dot init --only t3code"
    return [
      checkThat(
        yield* processes.isInstalled("t3"),
        "T3 Code is installed",
        attention("T3 Code is not installed", installAgain)
      ),
      checkThat(
        yield* files.exists(yield* serviceFile),
        "The T3 Code service is installed",
        attention("The T3 Code service is not installed", installAgain)
      ),
      checkThat(
        yield* lingers,
        "T3 Code keeps running after logout",
        attention("T3 Code stops when you log out", installAgain)
      )
    ]
  })
})
