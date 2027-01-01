import { Context, Effect, FileSystem, Layer, Option, Schema } from "effect"
import { Processes } from "./processes.ts"
import type { CommandNotStarted } from "./processes.ts"

/** Failure to download a file. */
export class DownloadFailed extends Schema.TaggedError<DownloadFailed>()("DownloadFailed", {
  url: Schema.String,
  message: Schema.String
}) {}

/** Failure of a tool's own install script. */
export class InstallScriptFailed extends Schema.TaggedError<InstallScriptFailed>()("InstallScriptFailed", {
  url: Schema.String,
  exitCode: Schema.Number,
  message: Schema.String
}) {}

/** Refusal to run an install script that no longer has the text dot must change first. */
export class InstallScriptChanged extends Schema.TaggedError<InstallScriptChanged>()("InstallScriptChanged", {
  url: Schema.String,
  message: Schema.String
}) {}

/** A tool's install script and how to run it. */
export interface InstallScript {
  readonly url: string
  readonly shell: "bash" | "sh"
  readonly args?: ReadonlyArray<string>
  readonly env?: Readonly<Record<string, string>>
  /** Edits the script before it runs. Returns none when the text to edit is gone. */
  readonly adapt?: (script: string) => Option.Option<string>
}

/** Service that downloads files and runs install scripts from the internet. */
export class RemoteDownloads extends Context.Service<RemoteDownloads, {
  readonly saveTo: (url: string, path: string) => Effect.Effect<void, DownloadFailed | CommandNotStarted>
  readonly readText: (url: string) => Effect.Effect<string, DownloadFailed | CommandNotStarted>
  /**
   * Downloads an install script in full, then runs it without a terminal to ask questions on.
   */
  readonly runInstallScript: (
    script: InstallScript
  ) => Effect.Effect<void, DownloadFailed | InstallScriptFailed | InstallScriptChanged | CommandNotStarted>
}>()("dot/RemoteDownloads") {}

const curlArgs = [
  "-fsSL",
  "--retry",
  "3",
  "--retry-delay",
  "2",
  "--connect-timeout",
  "20"
]

const codebergUserAgent = "dot/1.0 (+https://git.blair.nz/jamesblair/dotfiles)"

// Codeberg's API answers 403 to curl's default user agent, so tell it who is asking.
const curlArgsFor = (url: string) =>
  url.startsWith("https://codeberg.org/") ? [...curlArgs, "--user-agent", codebergUserAgent] : curlArgs

/** Layer that downloads with curl. */
export const layerRemoteDownloads = Layer.effect(
  RemoteDownloads,
  Effect.gen(function*() {
    const processes = yield* Processes
    const files = yield* FileSystem.FileSystem

    const readText = Effect.fnUntraced(function*(url: string) {
      const result = yield* processes.capture("curl", [...curlArgsFor(url), url])
      if (result.exitCode === 0) return result.stdout
      return yield* downloadFailed(url, result.stderr)
    })

    const downloadFailed = (url: string, detail: string) =>
      new DownloadFailed({
        url,
        message: `Could not download ${url} (${detail.trim()}). Check the network, then run dot again.`
      })

    return RemoteDownloads.of({
      readText,
      saveTo: Effect.fnUntraced(function*(url, path) {
        const result = yield* processes.capture("curl", [...curlArgsFor(url), "-o", path, url])
        if (result.exitCode !== 0) return yield* downloadFailed(url, result.stderr)
      }),
      runInstallScript: Effect.fnUntraced(function*(script) {
        const original = yield* readText(script.url)
        const adapted = script.adapt === undefined ? Option.some(original) : script.adapt(original)
        if (Option.isNone(adapted)) {
          return yield* new InstallScriptChanged({
            url: script.url,
            message: `The install script ${script.url} changed, so dot did not run it: it could now edit your ` +
              "shell config. Read the script and update its component in dot/lib/components."
          })
        }
        yield* Effect.scoped(Effect.gen(function*() {
          const file = yield* files.makeTempFileScoped({ prefix: "dot-install-" }).pipe(
            Effect.tap((path) => files.writeFileString(path, adapted.value)),
            Effect.mapError((error) => downloadFailed(script.url, error.message))
          )
          yield* processes.run(script.shell, [file, ...(script.args ?? [])], {
            stdin: "nothing",
            ...(script.env === undefined ? {} : { env: script.env })
          })
        })).pipe(
          Effect.catchTag("CommandExitedNonZero", (error) =>
            Effect.fail(
              new InstallScriptFailed({
                url: script.url,
                exitCode: error.exitCode,
                message: `The install script ${script.url} stopped with exit code ${error.exitCode}. ` +
                  "Fix the problem it printed, then run dot again."
              })
            ))
        )
      })
    })
  })
)
