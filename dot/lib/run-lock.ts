import { Effect, FileSystem, Option, Path, Schema } from "effect"
import { Machine } from "./machine.ts"

/** Failure to start because another dot run is changing this machine. */
export class RunLockHeld extends Schema.TaggedError<RunLockHeld>()("RunLockHeld", {
  lockFile: Schema.String,
  message: Schema.String
}) {}

/** Failure to create the run lock file. */
export class RunLockUnavailable extends Schema.TaggedError<RunLockUnavailable>()("RunLockUnavailable", {
  lockFile: Schema.String,
  message: Schema.String
}) {}

const isRunning = (pid: number) => {
  try {
    process.kill(pid, 0)
    return true
  } catch (error) {
    // EPERM means the process exists but belongs to someone else.
    return error instanceof Error && "code" in error && error.code === "EPERM"
  }
}

/**
 * Holds the run lock until the scope closes, so two runs never use stow or a package manager at once.
 *
 * **Details**
 *
 * The lock is a file with the holder's process ID. It is created by linking a finished file into
 * place, so it never exists without an ID, and a lock whose process is gone is replaced.
 *
 * **Gotchas**
 *
 * After pulling a new version of itself, dot starts that version as a child and waits. The parent
 * keeps the lock, so the child accepts it only when its real parent is the holder.
 *
 * @returns Nothing, or fails with `RunLockHeld` when another run has it, or `RunLockUnavailable` when
 * the lock file cannot be created.
 */
export const holdRunLock = Effect.gen(function*() {
  const machine = yield* Machine
  const files = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const lockFile = path.join(machine.home, ".local/state/dot/run.lock")

  const holder = files.readFileString(lockFile).pipe(
    Effect.map((text) => Number.parseInt(text, 10)),
    Effect.option,
    Effect.map(Option.filter(Number.isInteger))
  )

  const current = yield* holder
  if (
    Option.isSome(current) && Option.isSome(machine.restartedBy) &&
    current.value === machine.restartedBy.value && current.value === process.ppid
  ) return

  const unavailable = (error: { readonly message: string }) =>
    new RunLockUnavailable({
      lockFile,
      message: `Could not create the run lock ${lockFile} (${error.message}). Check that you own its directory, ` +
        "then run dot again."
    })

  const candidate = `${lockFile}.${process.pid}`
  const claim = files.link(candidate, lockFile).pipe(
    Effect.as(true),
    Effect.catchIf((error) => error.reason._tag === "AlreadyExists", () => Effect.succeed(false)),
    Effect.mapError(unavailable)
  )

  const acquire = Effect.gen(function*() {
    yield* files.makeDirectory(path.dirname(lockFile), { recursive: true }).pipe(Effect.mapError(unavailable))
    yield* files.writeFileString(candidate, `${process.pid}\n`).pipe(Effect.mapError(unavailable))
    if (yield* claim) return
    const other = yield* holder
    if (Option.isNone(other) || !isRunning(other.value)) {
      yield* files.remove(lockFile, { force: true }).pipe(Effect.mapError(unavailable))
      if (yield* claim) return
    }
    return yield* new RunLockHeld({
      lockFile,
      message: `Another dot run is changing this machine${
        Option.isSome(other) ? ` (process ${other.value})` : ""
      }. Wait for it to finish. If none is running, delete ${lockFile} and try again.`
    })
  }).pipe(Effect.ensuring(Effect.ignore(files.remove(candidate, { force: true }))))

  yield* Effect.acquireRelease(acquire, () => Effect.ignore(files.remove(lockFile, { force: true })))
})
