import { Effect, Option } from "effect"
import { attention, checkThat, complete, defineComponent } from "../component.ts"
import { HomeFiles } from "../home-files.ts"
import { Machine, systemPath } from "../machine.ts"
import { CommandNotStarted, Processes } from "../processes.ts"

// SHELL keeps its old value until the next login, so ask the account database.
const readLoginShell = Effect.gen(function*() {
  const machine = yield* Machine
  const processes = yield* Processes
  if (machine.os === "darwin") {
    const record = yield* processes.capture("dscl", [".", "-read", `/Users/${machine.user}`, "UserShell"])
    return record.stdout.replace(/^UserShell: /u, "").trim()
  }
  const record = yield* processes.capture("getent", ["passwd", machine.user])
  return record.stdout.trim().split(":").at(-1) ?? ""
})

/** Fish as the login shell. */
export const loginShell = defineComponent({
  name: "login-shell",
  title: "Fish as login shell",
  target: "all",
  requirement: "optional",
  install: Effect.gen(function*() {
    const machine = yield* Machine
    const files = yield* HomeFiles
    const processes = yield* Processes
    const fish = yield* processes.findProgram("fish")
    if (Option.isNone(fish)) {
      return yield* new CommandNotStarted({
        program: "fish",
        reason: "ProgramMissing",
        message: "Fish is not installed, so it cannot be the login shell. Run: dot init --only packages,login-shell"
      })
    }
    if ((yield* readLoginShell) === fish.value) return complete
    const shellsFile = systemPath(machine, "/etc/shells")
    const shells = Option.getOrElse(yield* files.readText(shellsFile), () => "")
    if (!shells.split("\n").includes(fish.value)) {
      yield* processes.run("sudo", ["tee", "-a", shellsFile], { stdin: { text: `${fish.value}\n` } })
    }
    yield* processes.run("sudo", ["chsh", "-s", fish.value, machine.user])
    return complete
  }),
  check: Effect.gen(function*() {
    const processes = yield* Processes
    const fish = yield* processes.findProgram("fish")
    return [
      checkThat(
        Option.contains(fish, yield* readLoginShell),
        "Fish is the login shell",
        attention("Fish is not the login shell", "Run: dot init --only login-shell")
      )
    ]
  })
})
