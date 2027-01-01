import { Effect } from "effect"
import { HomeFiles } from "./home-files.ts"
import { systemPath } from "./machine.ts"
import type { MachineInfo } from "./machine.ts"
import { Processes } from "./processes.ts"
import { replaceSystemText } from "./system-files.ts"

/** Another project's rpm repository, for packages Fedora lacks. */
export interface RpmRepository {
  readonly file: `/etc/yum.repos.d/${string}.repo`
  /** Text of the repository file. It names the signing key. */
  readonly text: string
  readonly packages: ReadonlyArray<string>
}

/** Reports whether an rpm repository's file exists. */
export const hasRpmRepository = (machine: MachineInfo, repository: RpmRepository) =>
  Effect.flatMap(HomeFiles, (files) => files.exists(systemPath(machine, repository.file)))

/** Adds an rpm repository and installs its packages. The packages component upgrades them. */
export const installFromRpmRepository = Effect.fnUntraced(function*(repository: RpmRepository) {
  const processes = yield* Processes
  yield* replaceSystemText(repository.file, repository.text)
  // -y also accepts the signing key, which the repository file names.
  yield* processes.run("sudo", ["dnf", "install", "-y", ...repository.packages])
})
