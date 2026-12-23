import { Effect, Equal, Option } from "effect"
import { attention, checkThat, complete, defineComponent } from "../component.ts"
import { HomeFiles } from "../home-files.ts"
import { Machine } from "../machine.ts"
import { Processes } from "../processes.ts"

const extensionDirectory = Effect.map(Machine, (machine) => `${machine.repo}/home/pi/.pi/agent/extensions/mpl`)

// A copy of the lockfile that the last install finished with. npm ci deletes node_modules first,
// so a failed install leaves no copy.
const installedLockfile = "node_modules/.dot-installed-lockfile.json"

const isInstalled = Effect.gen(function*() {
  const files = yield* HomeFiles
  const directory = yield* extensionDirectory
  const installed = yield* files.readText(`${directory}/${installedLockfile}`)
  return Option.isSome(installed) && Equal.equals(installed, yield* files.readText(`${directory}/package-lock.json`))
})

/** npm packages of Pi's mpl extension, which draws charts. Pi does not install them for a local extension. */
export const piMpl = defineComponent({
  name: "pi-mpl",
  title: "Pi charts",
  target: "all",
  requirement: "optional",
  install: Effect.gen(function*() {
    if (yield* isInstalled) return complete
    const files = yield* HomeFiles
    const processes = yield* Processes
    const directory = yield* extensionDirectory
    yield* processes.run("npm", ["ci", "--omit=dev", "--no-audit", "--no-fund"], {
      cwd: directory,
      // npm fetches GitHub packages over SSH, but a new machine's key may not be on GitHub.
      env: {
        GIT_CONFIG_COUNT: "1",
        GIT_CONFIG_KEY_0: "url.https://github.com/.insteadOf",
        GIT_CONFIG_VALUE_0: "ssh://git@github.com/"
      }
    })
    const lockfile = yield* files.readText(`${directory}/package-lock.json`)
    if (Option.isSome(lockfile)) {
      yield* files.replaceText(`${directory}/${installedLockfile}`, lockfile.value, { newFileMode: 0o644 })
    }
    return complete
  }),
  check: Effect.map(isInstalled, (installed) => [
    checkThat(
      installed,
      "Pi can draw charts",
      attention("The packages for Pi's charts are missing or out of date", "Run: dot init --only pi-mpl")
    )
  ])
})
