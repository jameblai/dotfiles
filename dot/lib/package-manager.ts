import { Context, Effect, Layer, Option, Schema } from "effect"
import { HomeFiles } from "./home-files.ts"
import type { FileAccessFailed } from "./home-files.ts"
import { Machine } from "./machine.ts"
import { parsePackageList } from "./package-lists.ts"
import type { PackageEntry, PackageListFormat } from "./package-lists.ts"
import { Processes } from "./processes.ts"
import type { CommandExitedNonZero, CommandNotStarted } from "./processes.ts"

/** Failure to add or remove a package of a kind this machine cannot manage. */
export class PackageKindUnsupported extends Schema.TaggedError<PackageKindUnsupported>()("PackageKindUnsupported", {
  name: Schema.String,
  kind: Schema.String,
  message: Schema.String
}) {}

type CommandFailure = CommandExitedNonZero | CommandNotStarted

/** Service over the machine's package manager: Homebrew on macOS, apt on Debian, dnf on Fedora. */
export class PackageManager extends Context.Service<PackageManager, {
  /** Package list this machine installs from. */
  readonly listFile: string
  readonly listFormat: PackageListFormat
  /** Returns the names of listed packages that are not installed. */
  readonly missing: Effect.Effect<ReadonlyArray<string>, CommandFailure | FileAccessFailed>
  /** Installs every listed package that is missing. One bad package does not stop the others. */
  readonly installListed: Effect.Effect<void, CommandFailure | FileAccessFailed>
  /** Gets the newest package index. */
  readonly refreshIndex: Effect.Effect<void, CommandFailure>
  /** Upgrades every installed package. */
  readonly upgradeAll: Effect.Effect<void, CommandFailure>
  readonly install: (entry: PackageEntry) => Effect.Effect<void, CommandFailure | PackageKindUnsupported>
  readonly uninstall: (entry: PackageEntry) => Effect.Effect<void, CommandFailure | PackageKindUnsupported>
  readonly isInstalled: (entry: PackageEntry) => Effect.Effect<boolean, CommandFailure>
}>()("dot/PackageManager") {}

const kindUnsupported = (entry: PackageEntry, message: string) =>
  new PackageKindUnsupported({ name: entry.name, kind: entry.kind, message })

// Without these, brew asks before upgrading and quits apps to replace them,
// which would close an app that has agents running in it.
const brewEnv = { HOMEBREW_NO_ASK: "1", HOMEBREW_NO_UPGRADE_QUIT_CASKS: "1" }

const layerHomebrew = Layer.effect(
  PackageManager,
  Effect.gen(function*() {
    const machine = yield* Machine
    const processes = yield* Processes
    const listFile = `${machine.repo}/packages/Brewfile`
    const brew = (...args: ReadonlyArray<string>) => processes.run("brew", args, { env: brewEnv })

    const kindFlag = (entry: PackageEntry) =>
      entry.kind === "formula"
        ? Effect.succeed("--formula")
        : entry.kind === "cask"
        ? Effect.succeed("--cask")
        : Effect.fail(
          kindUnsupported(entry, `dot cannot install or remove ${entry.name} by itself. Edit ${listFile} by hand.`)
        )

    return PackageManager.of({
      listFile,
      listFormat: "brewfile",
      // brew knows aliases (python is python@3.14), so ask it instead of comparing names.
      missing: Effect.gen(function*() {
        const result = yield* processes.capture(
          "brew",
          ["bundle", "check", "--verbose", "--no-upgrade", "--file", listFile],
          { env: { ...brewEnv, HOMEBREW_NO_AUTO_UPDATE: "1" } }
        )
        if (result.exitCode === 0) return []
        const names = `${result.stdout}\n${result.stderr}`.split("\n").flatMap((line) => {
          const name = /^→ \w+ (.+) needs to be /u.exec(line)?.[1]
          return name === undefined ? [] : [name]
        })
        return names.length > 0 ? names : ["packages that brew did not name"]
      }),
      // brew bundle goes through the whole list even when some packages fail.
      installListed: brew("bundle", "install", "--no-upgrade", "--file", listFile),
      refreshIndex: brew("update"),
      // brew bundle also upgrades App Store apps; brew upgrade covers dependencies.
      upgradeAll: Effect.gen(function*() {
        const bundle = yield* Effect.result(brew("bundle", "install", "--upgrade", "--file", listFile))
        yield* brew("upgrade")
        yield* Effect.fromResult(bundle)
      }),
      install: (entry) => Effect.flatMap(kindFlag(entry), (flag) => brew("install", flag, entry.name)),
      uninstall: (entry) => Effect.flatMap(kindFlag(entry), (flag) => brew("uninstall", flag, entry.name)),
      isInstalled: (entry) =>
        Effect.map(
          processes.capture("brew", ["list", entry.kind === "cask" ? "--cask" : "--formula", entry.name]),
          (result) => result.exitCode === 0
        )
    })
  })
)

const requirePlain = (entry: PackageEntry, manager: string) =>
  entry.kind === "plain"
    ? Effect.void
    : Effect.fail(kindUnsupported(entry, `Only Homebrew has casks, not ${manager}. Leave out --cask.`))

const layerApt = Layer.effect(
  PackageManager,
  Effect.gen(function*() {
    const machine = yield* Machine
    const processes = yield* Processes
    const files = yield* HomeFiles
    const listFile = `${machine.repo}/packages/debian.txt`
    const apt = (...args: ReadonlyArray<string>) => processes.run("sudo", ["apt-get", ...args])

    const installedNames = Effect.map(
      processes.capture("dpkg-query", ["-W", "-f=${db:Status-Status} ${Package}\\n"]),
      (result) =>
        new Set(
          result.stdout.split("\n").flatMap((line) => line.startsWith("installed ") ? [line.slice(10)] : [])
        )
    )

    const missing = Effect.gen(function*() {
      const text = yield* files.readText(listFile)
      const installed = yield* installedNames
      return parsePackageList("plain", Option.getOrElse(text, () => ""))
        .map((entry) => entry.name)
        .filter((name) => !installed.has(name))
    })


    return PackageManager.of({
      listFile,
      listFormat: "plain",
      missing,
      installListed: Effect.gen(function*() {
        const names = yield* missing
        if (names.length === 0) return
        yield* apt("install", "-y", "-qq", ...names).pipe(
          // apt installs nothing when one name is wrong, so try them one at a time.
          Effect.catchTag("CommandExitedNonZero", () =>
            Effect.forEach(names, (name) => Effect.ignore(apt("install", "-y", "-qq", name)), { discard: true }))
        )
      }),
      refreshIndex: apt("update", "-qq"),
      upgradeAll: apt("upgrade", "-y"),
      install: (entry) => Effect.andThen(requirePlain(entry, "apt"), apt("install", "-y", entry.name)),
      // Without -y, apt asks before it removes other packages that depend on this one.
      uninstall: (entry) => Effect.andThen(requirePlain(entry, "apt"), apt("remove", entry.name)),
      isInstalled: (entry) => Effect.map(installedNames, (names) => names.has(entry.name))
    })
  })
)

const layerDnf = Layer.effect(
  PackageManager,
  Effect.gen(function*() {
    const machine = yield* Machine
    const processes = yield* Processes
    const files = yield* HomeFiles
    const listFile = `${machine.repo}/packages/fedora.txt`
    const dnf = (...args: ReadonlyArray<string>) => processes.run("sudo", ["dnf", ...args])

    // Asks what provides each name, so a listed name such as pandoc counts when pandoc-cli provides it.
    const missing = Effect.gen(function*() {
      const text = yield* files.readText(listFile)
      const names = parsePackageList("plain", Option.getOrElse(text, () => "")).map((entry) => entry.name)
      if (names.length === 0) return []
      // rpm translates its messages, and the one parsed below must be in English.
      const result = yield* processes.capture("rpm", ["--query", "--whatprovides", ...names], { env: { LC_ALL: "C" } })
      return `${result.stdout}\n${result.stderr}`.split("\n").flatMap((line) => {
        const name = /^no package provides (.+)$/u.exec(line.trim())?.[1]
        return name === undefined ? [] : [name]
      })
    })

    return PackageManager.of({
      listFile,
      listFormat: "plain",
      missing,
      installListed: Effect.gen(function*() {
        const names = yield* missing
        // Unlike apt, dnf installs the rest when one name is wrong or conflicts with an installed package.
        if (names.length > 0) yield* dnf("install", "-y", "--quiet", "--skip-unavailable", "--skip-broken", ...names)
      }),
      refreshIndex: dnf("makecache", "--quiet"),
      upgradeAll: dnf("upgrade", "-y"),
      install: (entry) => Effect.andThen(requirePlain(entry, "dnf"), dnf("install", "-y", entry.name)),
      // dnf removes only by package name, so pandoc becomes the pandoc-cli that provides it.
      uninstall: (entry) =>
        Effect.gen(function*() {
          yield* requirePlain(entry, "dnf")
          const owner = yield* processes.capture("rpm", ["--query", "--whatprovides", "--queryformat", "%{NAME}\\n", entry.name])
          const name = (owner.exitCode === 0 && owner.stdout.split("\n")[0]?.trim()) || entry.name
          // Without -y, dnf asks before it removes other packages that depend on this one.
          yield* dnf("remove", name)
        }),
      isInstalled: (entry) =>
        Effect.map(processes.capture("rpm", ["--query", "--whatprovides", entry.name]), (result) => result.exitCode === 0)
    })
  })
)

/** Layer that uses this machine's package manager. */
export const layerPackageManager = Layer.unwrap(
  Effect.map(Machine, (machine) => {
    switch (machine.os) {
      case "darwin":
        return layerHomebrew
      case "debian":
        return layerApt
      case "fedora":
        return layerDnf
    }
  })
)
