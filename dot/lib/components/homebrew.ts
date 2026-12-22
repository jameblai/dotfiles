import { Effect } from "effect"
import { checkThat, complete, defineComponent, failed } from "../component.ts"
import { CommandNotStarted, Processes } from "../processes.ts"

const nextStep = "Install Homebrew from https://brew.sh, then run dot again."

/** Homebrew itself. Its packages are the packages component, which also updates Homebrew. */
export const homebrew = defineComponent({
  name: "homebrew",
  title: "Homebrew",
  target: "darwin",
  requirement: "required",
  // Homebrew's installer needs an admin password and a person to read it, so only
  // scripts/install.sh runs it.
  install: Effect.gen(function*() {
    const processes = yield* Processes
    if (yield* processes.isInstalled("brew")) return complete
    return yield* new CommandNotStarted({
      program: "brew",
      reason: "ProgramMissing",
      message: `Homebrew is not installed. ${nextStep}`
    })
  }),
  check: Effect.gen(function*() {
    const processes = yield* Processes
    return [
      checkThat(yield* processes.isInstalled("brew"), "Homebrew is installed", failed("Homebrew is not installed", nextStep))
    ]
  })
})
