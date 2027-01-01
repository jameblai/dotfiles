import { Effect } from "effect"
import { HomeFiles } from "./home-files.ts"
import { Machine, systemPath } from "./machine.ts"
import { Processes } from "./processes.ts"

/** Replaces a root-owned file such as `/etc/yum.repos.d/rex.repo`. Everyone can read it. */
export const replaceSystemText = Effect.fnUntraced(function*(path: `/${string}`, text: string) {
  const machine = yield* Machine
  const files = yield* HomeFiles
  const processes = yield* Processes
  const staging = `${machine.home}/.local/state/dot/system-file-${process.pid}`
  // sudo cannot write through our own file service, so stage the file and install it.
  yield* files.replaceText(staging, text, { newFileMode: 0o644 }).pipe(
    Effect.andThen(processes.run("sudo", ["install", "-D", "-m", "0644", staging, systemPath(machine, path)])),
    Effect.ensuring(Effect.ignore(files.remove(staging)))
  )
})
