import { Effect, Option } from "effect"
import { attention, checkThat, complete, defineComponent, incomplete } from "../component.ts"
import { HomeFiles } from "../home-files.ts"
import { Machine } from "../machine.ts"
import { PackageManager } from "../package-manager.ts"
import { Processes } from "../processes.ts"

const describeMissing = (names: ReadonlyArray<string>) => `${names.length} not installed: ${names.join(", ")}`

const installListedPackages = Effect.gen(function*() {
  const packages = yield* PackageManager
  // The package manager printed why; the list below names what is still missing.
  yield* Effect.catchTag(packages.installListed, "CommandExitedNonZero", () => Effect.void)
  yield* linkDebianNames
  return yield* packages.missing
})

// Debian renames these binaries.
const linkDebianNames = Effect.gen(function*() {
  const machine = yield* Machine
  if (machine.os !== "debian") return
  const processes = yield* Processes
  const files = yield* HomeFiles
  for (const [debianName, name] of [["batcat", "bat"], ["fdfind", "fd"]] as const) {
    const program = yield* processes.findProgram(debianName)
    if (Option.isSome(program)) yield* files.link(program.value, `${machine.home}/.local/bin/${name}`)
  }
})

/** Packages in packages/Brewfile on macOS, packages/debian.txt on Debian and packages/fedora.txt on Fedora. */
export const packages = defineComponent({
  name: "packages",
  title: "Packages",
  target: "all",
  requirement: "required",
  install: Effect.gen(function*() {
    const machine = yield* Machine
    const manager = yield* PackageManager
    // A new Debian machine has no package index yet. brew and dnf refresh their own. Offline, the
    // packages may all be there already, so carry on and report what is missing.
    if (machine.os === "debian") {
      yield* Effect.catchTag(manager.refreshIndex, "CommandExitedNonZero", () => Effect.void)
    }
    const missing = yield* installListedPackages
    return missing.length === 0
      ? complete
      : incomplete(describeMissing(missing), "Retry with: dot init --only packages")
  }),
  // One failed upgrade is reported instead of stopping the run, so config is still linked.
  update: () =>
    Effect.gen(function*() {
      const manager = yield* PackageManager
      const refreshed = yield* Effect.isSuccess(manager.refreshIndex)
      const missing = yield* installListedPackages
      const upgraded = yield* Effect.isSuccess(manager.upgradeAll)
      const problems = [
        ...(refreshed ? [] : ["the package index did not refresh"]),
        ...(missing.length === 0 ? [] : [describeMissing(missing)]),
        ...(upgraded ? [] : ["some upgrades failed"])
      ]
      return problems.length === 0
        ? complete
        : incomplete(problems.join("; "), "Read the output above, then retry with: dot update --only packages")
    }),
  check: Effect.gen(function*() {
    const manager = yield* PackageManager
    const missing = yield* manager.missing
    return [
      checkThat(
        missing.length === 0,
        "Every listed package is installed",
        attention(describeMissing(missing), "Run: dot init --only packages")
      )
    ]
  })
})
