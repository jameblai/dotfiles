import { Effect, Option, Schema } from "effect"
import { HomeFiles } from "./home-files.ts"
import { Machine, systemPath } from "./machine.ts"
import type { MachineInfo } from "./machine.ts"
import { Processes } from "./processes.ts"
import { RemoteDownloads } from "./remote-downloads.ts"

/** Failure to add an apt repository because Debian's release facts are missing. */
export class AptRepositoryRejected extends Schema.TaggedError<AptRepositoryRejected>()("AptRepositoryRejected", {
  repository: Schema.String,
  message: Schema.String
}) {}

/** Another project's apt repository, for packages Debian lacks or ships too old. */
export interface AptRepository {
  readonly name: string
  readonly keyUrl: string
  readonly keyFile: `/etc/apt/keyrings/${string}`
  readonly sourceFile: `/etc/apt/sources.list.d/${string}`
  /** Returns the source file's text for this machine. */
  readonly source: (release: DebianRelease) => string
  /** Preferences that make apt choose this repository's version. */
  readonly preferences?: { readonly file: `/etc/apt/preferences.d/${string}`; readonly text: string }
  readonly packages: ReadonlyArray<string>
  readonly installFlags?: ReadonlyArray<string>
}

/** Facts apt source files need about this Debian install. */
export interface DebianRelease {
  readonly codename: string
  readonly architecture: string
}

const readDebianRelease = Effect.fnUntraced(function*(repository: string) {
  const machine = yield* Machine
  const files = yield* HomeFiles
  const processes = yield* Processes
  const osRelease = Option.getOrElse(yield* files.readText(systemPath(machine, "/etc/os-release")), () => "")
  const codename = /^VERSION_CODENAME="?([a-z]+)"?$/mu.exec(osRelease)?.[1]
  const architecture = (yield* processes.capture("dpkg", ["--print-architecture"])).stdout.trim()
  if (codename === undefined || architecture === "") {
    return yield* new AptRepositoryRejected({
      repository,
      message: `Could not add the ${repository} apt repository because Debian's codename or architecture is unknown. ` +
        "Check /etc/os-release and dpkg --print-architecture, then run dot again."
    })
  }
  return { codename, architecture } satisfies DebianRelease
})

/** Reports whether an apt repository's source file exists. */
export const hasAptRepository = (machine: MachineInfo, repository: AptRepository) =>
  Effect.flatMap(HomeFiles, (files) => files.exists(systemPath(machine, repository.sourceFile)))

/**
 * Adds an apt repository and installs its packages.
 *
 * **Details**
 *
 * The source file is written last, after the key, so an interrupted run is picked up again next time.
 */
export const installFromAptRepository = Effect.fnUntraced(function*(repository: AptRepository) {
  const machine = yield* Machine
  const processes = yield* Processes
  const downloads = yield* RemoteDownloads
  const files = yield* HomeFiles
  const release = yield* readDebianRelease(repository.name)
  const staging = `${machine.home}/.local/state/dot/apt-${process.pid}`

  // sudo cannot write through our own file service, so stage each file and install it.
  const installSystemFile = (staged: string, path: `/${string}`) =>
    processes.run("sudo", ["install", "-D", "-m", "0644", staged, systemPath(machine, path)])

  yield* Effect.gen(function*() {
    yield* files.ensureDirectory(staging)
    yield* downloads.saveTo(repository.keyUrl, `${staging}/key`)
    yield* installSystemFile(`${staging}/key`, repository.keyFile)
    if (repository.preferences !== undefined) {
      yield* files.replaceText(`${staging}/preferences`, repository.preferences.text, { newFileMode: 0o644 })
      yield* installSystemFile(`${staging}/preferences`, repository.preferences.file)
    }
    yield* files.replaceText(`${staging}/source`, repository.source(release), { newFileMode: 0o644 })
    yield* installSystemFile(`${staging}/source`, repository.sourceFile)
  }).pipe(Effect.ensuring(Effect.ignore(files.remove(staging))))

  yield* processes.run("sudo", ["apt-get", "update", "-qq"])
  yield* processes.run("sudo", [
    "apt-get",
    "install",
    "-y",
    "-qq",
    ...(repository.installFlags ?? []),
    ...repository.packages
  ])
})
