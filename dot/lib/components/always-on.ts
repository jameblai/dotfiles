import { Effect } from "effect"
import { attention, checkThat, complete, defineComponent } from "../component.ts"
import { Processes } from "../processes.ts"

// KDE suspends an idle desktop, which would stop T3 Code's agents.
const sleepTargets = ["sleep.target", "suspend.target", "hibernate.target", "hybrid-sleep.target"]

const awakeTargets = Effect.gen(function*() {
  const processes = yield* Processes
  const result = yield* processes.capture("systemctl", ["is-enabled", ...sleepTargets])
  const states = result.stdout.trim().split("\n")
  return sleepTargets.filter((_, index) => states[index]?.trim() !== "masked")
})

/** Keeps mela awake: nothing can suspend or hibernate it. */
export const alwaysOn = defineComponent({
  name: "always-on",
  title: "Never sleep",
  target: { hosts: ["mela"] },
  requirement: "optional",
  install: Effect.gen(function*() {
    const processes = yield* Processes
    const targets = yield* awakeTargets
    if (targets.length > 0) yield* processes.run("sudo", ["systemctl", "mask", ...targets])
    return complete
  }),
  check: Effect.gen(function*() {
    const targets = yield* awakeTargets
    return [
      checkThat(
        targets.length === 0,
        "Sleep is turned off",
        attention(`These can still put the machine to sleep: ${targets.join(", ")}`, "Run: dot init --only always-on")
      )
    ]
  })
})
