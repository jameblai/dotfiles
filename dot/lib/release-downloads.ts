import { Effect, Schema } from "effect"
import { HomeFiles } from "./home-files.ts"
import { Machine } from "./machine.ts"
import { Processes } from "./processes.ts"
import { RemoteDownloads } from "./remote-downloads.ts"

/** Failure to find a tool's newest release. */
export class ReleaseUnreadable extends Schema.TaggedError<ReleaseUnreadable>()("ReleaseUnreadable", {
  url: Schema.String,
  message: Schema.String
}) {}

const Release = Schema.fromJsonString(Schema.Struct({ tag_name: Schema.NonEmptyString }))
const decodeRelease = Schema.decodeUnknownEffect(Release)

/**
 * Returns the tag of a project's newest release, such as `v1.7.12`.
 *
 * @param url - The `releases/latest` address of the GitHub or Forgejo API.
 */
export const readLatestReleaseTag = Effect.fnUntraced(function*(url: string) {
  const downloads = yield* RemoteDownloads
  const release = yield* downloads.readText(url).pipe(
    Effect.flatMap(decodeRelease),
    Effect.catchTag("SchemaError", () =>
      Effect.fail(
        new ReleaseUnreadable({
          url,
          message: `Could not read the newest release from ${url} because the answer has no tag. ` +
            "Open the address to see what changed, then run dot again."
        })
      ))
  )
  return release.tag_name
})

/** Downloads a `.tar.gz` or `.tar.xz` and unpacks it, or only the named members, into an existing directory. */
export const unpackArchive = Effect.fnUntraced(function*(
  url: string,
  directory: string,
  members: ReadonlyArray<string> = []
) {
  const machine = yield* Machine
  const downloads = yield* RemoteDownloads
  const files = yield* HomeFiles
  const processes = yield* Processes
  const archive = `${machine.home}/.local/state/dot/download-${process.pid}.tar`
  yield* Effect.gen(function*() {
    yield* files.ensureDirectory(`${machine.home}/.local/state/dot`)
    yield* files.ensureDirectory(directory)
    yield* downloads.saveTo(url, archive)
    yield* processes.run("tar", ["-xf", archive, "-C", directory, ...members])
  }).pipe(Effect.ensuring(Effect.ignore(files.remove(archive))))
})
