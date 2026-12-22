import { Context, Effect, FileSystem, Layer, Option, Path, Schema } from "effect"
import type { PlatformError } from "effect/PlatformError"

/** Failure to read or change a file or directory. */
export class FileAccessFailed extends Schema.TaggedError<FileAccessFailed>()("FileAccessFailed", {
  operation: Schema.Literals([
    "readFile",
    "replaceFile",
    "createDirectory",
    "listDirectory",
    "inspectPath",
    "linkPath",
    "removePath"
  ]),
  path: Schema.String,
  message: Schema.String
}) {}

/** Failure to create a link because a real directory is in its place. */
export class LinkBlockedByDirectory extends Schema.TaggedError<LinkBlockedByDirectory>()("LinkBlockedByDirectory", {
  path: Schema.String,
  message: Schema.String
}) {}

/** What is at a path, without following a link there. */
export type PathKind = "missing" | "file" | "directory" | "link"

/** Permissions for a file that replaceText creates. An existing file keeps its own. */
export interface NewFileMode {
  readonly newFileMode: number
}

/** Service that reads and changes files, directories and links. */
export class HomeFiles extends Context.Service<HomeFiles, {
  /** Returns a file's text, or none when the file does not exist. */
  readonly readText: (path: string) => Effect.Effect<Option.Option<string>, FileAccessFailed>
  /** Replaces a file in one step, so a crash never leaves half a file. */
  readonly replaceText: (path: string, text: string, mode: NewFileMode) => Effect.Effect<void, FileAccessFailed>
  /** Creates a directory and its parents. A given mode also applies when it already exists. */
  readonly ensureDirectory: (path: string, mode?: number) => Effect.Effect<void, FileAccessFailed>
  /** Returns the names in a directory, or nothing when it does not exist. */
  readonly listDirectory: (path: string) => Effect.Effect<ReadonlyArray<string>, FileAccessFailed>
  readonly kindOf: (path: string) => Effect.Effect<PathKind, FileAccessFailed>
  /** Reports whether a path exists, following links. */
  readonly exists: (path: string) => Effect.Effect<boolean, FileAccessFailed>
  /** Returns where a link points, or none when the path is not a link. */
  readonly linkTarget: (path: string) => Effect.Effect<Option.Option<string>, FileAccessFailed>
  /** Links a path to a target, replacing a file or another link, but never a real directory. */
  readonly link: (
    target: string,
    path: string
  ) => Effect.Effect<"linked" | "unchanged", FileAccessFailed | LinkBlockedByDirectory>
  /** Removes a path and everything under it. A link is removed, not its target. */
  readonly remove: (path: string) => Effect.Effect<void, FileAccessFailed>
}>()("dot/HomeFiles") {}

const operationText = {
  readFile: "read",
  replaceFile: "write",
  createDirectory: "create the directory",
  listDirectory: "list the directory",
  inspectPath: "look up",
  linkPath: "create the link",
  removePath: "remove"
} satisfies Record<FileAccessFailed["operation"], string>

const failedTo = (operation: FileAccessFailed["operation"], path: string) => (error: PlatformError) =>
  new FileAccessFailed({
    operation,
    path,
    message: `Could not ${operationText[operation]} ${path} (${error.message}). ` +
      "Check that you own it and that the disk has space, then run dot again."
  })

const isNotFound = (error: PlatformError) => error.reason._tag === "NotFound"

/** Layer that works on the real file system. */
export const layerHomeFiles = Layer.effect(
  HomeFiles,
  Effect.gen(function*() {
    const files = yield* FileSystem.FileSystem
    const path = yield* Path.Path

    // lstat reports a link as a link; exists() follows it.
    const kindOf = (target: string) =>
      files.lstat(target).pipe(
        Effect.map((info): PathKind =>
          info.type === "SymbolicLink" ? "link" : info.type === "Directory" ? "directory" : "file"
        ),
        Effect.catchIf(isNotFound, () => Effect.succeed("missing" as const)),
        Effect.mapError(failedTo("inspectPath", target))
      )

    const linkTarget = Effect.fnUntraced(function*(target: string) {
      if ((yield* kindOf(target)) !== "link") return Option.none<string>()
      return yield* files.readLink(target).pipe(
        Effect.asSome,
        Effect.mapError(failedTo("inspectPath", target))
      )
    })

    const temporarySibling = (target: string) =>
      path.join(path.dirname(target), `.${path.basename(target)}.dot-${process.pid}`)

    return HomeFiles.of({
      kindOf,
      linkTarget,
      readText: (target) =>
        files.readFileString(target).pipe(
          Effect.asSome,
          Effect.catchIf(isNotFound, () => Effect.succeedNone),
          Effect.mapError(failedTo("readFile", target))
        ),
      replaceText: (target, text, { newFileMode }) =>
        Effect.gen(function*() {
          const mode = yield* files.stat(target).pipe(
            Effect.map((info) => info.mode & 0o777),
            Effect.catchIf(isNotFound, () => Effect.succeed(newFileMode))
          )
          yield* files.makeDirectory(path.dirname(target), { recursive: true })
          const temporary = temporarySibling(target)
          yield* files.remove(temporary, { force: true })
          yield* Effect.gen(function*() {
            yield* files.writeFileString(temporary, text, { mode })
            // The umask can narrow the mode given at creation.
            yield* files.chmod(temporary, mode)
            yield* files.rename(temporary, target)
          }).pipe(Effect.onError(() => Effect.ignore(files.remove(temporary, { force: true }))))
        }).pipe(Effect.mapError(failedTo("replaceFile", target))),
      ensureDirectory: (target, mode) =>
        files.makeDirectory(target, { recursive: true }).pipe(
          Effect.andThen(mode === undefined ? Effect.void : files.chmod(target, mode)),
          Effect.mapError(failedTo("createDirectory", target))
        ),
      listDirectory: (target) =>
        files.readDirectory(target).pipe(
          Effect.map((names) => names.toSorted()),
          Effect.catchIf(isNotFound, () => Effect.succeed([])),
          Effect.mapError(failedTo("listDirectory", target))
        ),
      exists: (target) => files.exists(target).pipe(Effect.mapError(failedTo("inspectPath", target))),
      link: Effect.fnUntraced(function*(target, linkPath) {
        const current = yield* linkTarget(linkPath)
        if (Option.isSome(current) && current.value === target) return "unchanged" as const
        if ((yield* kindOf(linkPath)) === "directory") {
          return yield* new LinkBlockedByDirectory({
            path: linkPath,
            message: `Could not create the link ${linkPath} because a real directory is there. ` +
              "Move the directory away, then run dot again."
          })
        }
        const temporary = temporarySibling(linkPath)
        yield* files.makeDirectory(path.dirname(linkPath), { recursive: true }).pipe(
          Effect.andThen(files.remove(temporary, { force: true })),
          Effect.andThen(files.symlink(target, temporary)),
          Effect.andThen(files.rename(temporary, linkPath)),
          Effect.mapError(failedTo("linkPath", linkPath))
        )
        return "linked" as const
      }),
      remove: (target) =>
        files.remove(target, { recursive: true, force: true }).pipe(Effect.mapError(failedTo("removePath", target)))
    })
  })
)
