import { Config, Context, Effect, FileSystem, Layer, Option, Schema } from "effect"
import { hostname, userInfo } from "node:os"

/** Operating systems dot sets up. */
export type MachineOs = "darwin" | "debian" | "fedora"

/** Facts about the machine dot runs on, read once at startup. */
export interface MachineInfo {
  readonly os: MachineOs
  /** Whether someone can log in to a graphical desktop here. Always true on macOS. */
  readonly hasDesktop: boolean
  /** Short host name, without a domain. */
  readonly hostname: string
  readonly user: string
  readonly home: string
  /** Absolute path of the dotfiles checkout this dot belongs to. */
  readonly repo: string
  /** Where XDG-style config lives, usually `~/.config`. */
  readonly configHome: string
  /** PATH used to find and run every tool. */
  readonly path: string
  /** `$EDITOR`, or nvim. */
  readonly editor: string
  /** Directory that system paths such as `/etc` are under. Only tests change it from `/`. */
  readonly systemRoot: string
  /** Process ID of the dot that restarted this one and still holds the run lock. */
  readonly restartedBy: Option.Option<number>
}

/** Service that holds the facts about this machine. */
export class Machine extends Context.Service<Machine, MachineInfo>()("dot/Machine") {}

/** Failure to start because dot does not support this operating system. */
export class UnsupportedMachine extends Schema.TaggedError<UnsupportedMachine>()("UnsupportedMachine", {
  platform: Schema.String,
  message: Schema.String
}) {}

/** Failure to start because an environment variable dot needs is missing or malformed. */
export class EnvironmentUnreadable extends Schema.TaggedError<EnvironmentUnreadable>()("EnvironmentUnreadable", {
  message: Schema.String
}) {}

const macosBasePath = "/opt/homebrew/bin:/opt/homebrew/sbin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin"

/**
 * Returns the PATH dot uses to find tools.
 *
 * **Details**
 *
 * Tool directories come first even before they exist, so a tool installed by one
 * component is found by the next one in the same run. New Vite+ installs use
 * `~/.local/share/vite-plus`; older ones stay in `~/.vite-plus`. On macOS the rest
 * of the caller's PATH is dropped, so leftover Nix tools never count as installed.
 */
export const makeToolPath = (os: MachineOs, home: string, inheritedPath: string): string =>
  [
    `${home}/.vite-plus/bin`,
    `${home}/.local/share/vite-plus/bin`,
    `${home}/.bun/bin`,
    `${home}/.cargo/bin`,
    `${home}/.opencode/bin`,
    `${home}/.grok/bin`,
    `${home}/.hunk/bin`,
    `${home}/.local/bin`,
    os === "darwin" ? macosBasePath : inheritedPath
  ].join(":")

/** Returns the absolute path of a system file such as `/etc/shells` on this machine. */
export const systemPath = (machine: MachineInfo, path: `/${string}`): string =>
  machine.systemRoot === "/" ? path : `${machine.systemRoot}${path}`

const EnvironmentConfig = Config.all({
  home: Config.NonEmptyString("HOME"),
  path: Config.NonEmptyString("PATH"),
  editor: Config.NonEmptyString("EDITOR").pipe(Config.withDefault("nvim")),
  configHome: Config.option(Config.NonEmptyString("XDG_CONFIG_HOME")),
  restartedBy: Config.option(Config.Int("DOT_RESTARTED_BY"))
})

const detectOs = Effect.gen(function*() {
  if (process.platform === "darwin") return "darwin" as const
  const files = yield* FileSystem.FileSystem
  const has = (path: string) => files.exists(path).pipe(Effect.orElseSucceed(() => false))
  if (process.platform === "linux" && (yield* has("/etc/debian_version"))) return "debian" as const
  if (process.platform === "linux" && (yield* has("/etc/fedora-release"))) return "fedora" as const
  return yield* new UnsupportedMachine({
    platform: process.platform,
    message: `dot supports macOS, Debian and Fedora, not this machine (${process.platform}). ` +
      "Run it on perlica, tsuzuri or mela."
  })
})

// Looks for a desktop instead of a VM, because a VM can have one and a physical server may not.
// systemd's default target does not tell: Debian uses graphical.target without a desktop too.
const detectDesktop = Effect.fnUntraced(function*(os: MachineOs) {
  if (os === "darwin") return true
  const files = yield* FileSystem.FileSystem
  const sessions = yield* Effect.forEach(
    ["/usr/share/wayland-sessions", "/usr/share/xsessions"],
    (directory) => files.readDirectory(directory).pipe(Effect.orElseSucceed((): Array<string> => []))
  )
  return sessions.flat().some((name) => name.endsWith(".desktop"))
})

/** Layer that reads this machine's facts from the environment and operating system. */
export const layerMachine = (repo: string) =>
  Layer.effect(
    Machine,
    Effect.gen(function*() {
      const os = yield* detectOs
      const environment = yield* EnvironmentConfig.pipe(
        Effect.mapError((error) =>
          new EnvironmentUnreadable({
            message: `dot could not read its environment variables: ${error.message.replaceAll(/\s+/gu, " ")}. ` +
              "Set the variable named there, then run dot again."
          })
        )
      )
      return Machine.of({
        os,
        hasDesktop: yield* detectDesktop(os),
        hostname: hostname().split(".")[0] ?? hostname(),
        user: userInfo().username,
        home: environment.home,
        repo,
        configHome: Option.getOrElse(environment.configHome, () => `${environment.home}/.config`),
        path: makeToolPath(os, environment.home, environment.path),
        editor: environment.editor,
        systemRoot: "/",
        restartedBy: environment.restartedBy
      })
    })
  )
