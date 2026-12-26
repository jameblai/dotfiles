import { Effect, Option, Schema } from "effect"
import { Argument, Command, Flag } from "effect/cli"
import { HomeFiles } from "../lib/home-files.ts"
import { addPackage, findPackage, parsePackageList, removePackage } from "../lib/package-lists.ts"
import type { PackageEntry } from "../lib/package-lists.ts"
import { PackageManager } from "../lib/package-manager.ts"
import { holdRunLock } from "../lib/run-lock.ts"
import { TerminalOutput } from "../lib/terminal-output.ts"

/** Failure to remove a package that is not in this machine's package list. */
export class PackageNotListed extends Schema.TaggedError<PackageNotListed>()("PackageNotListed", {
  name: Schema.String,
  message: Schema.String
}) {}

/** Failure to add a package whose name would not survive being written to the package list. */
export class PackageNameInvalid extends Schema.TaggedError<PackageNameInvalid>()("PackageNameInvalid", {
  name: Schema.String,
  message: Schema.String
}) {}

const nameArgument = Argument.String("name")

const readPackageList = Effect.gen(function*() {
  const manager = yield* PackageManager
  const files = yield* HomeFiles
  const text = Option.getOrElse(yield* files.readText(manager.listFile), () => "")
  return { text, entries: parsePackageList(manager.listFormat, text) }
})

const writePackageList = Effect.fnUntraced(function*(text: string) {
  const manager = yield* PackageManager
  const files = yield* HomeFiles
  yield* files.replaceText(manager.listFile, text, { newFileMode: 0o644 })
})

const add = Command.make(
  "add",
  {
    name: nameArgument,
    cask: Flag.Boolean("cask").pipe(
      Flag.withDescription("The package is a Homebrew cask (a macOS app or font)"),
      Flag.withDefault(false)
    )
  },
  ({ name, cask }) =>
    Effect.scoped(Effect.gen(function*() {
      const manager = yield* PackageManager
      const output = yield* TerminalOutput
      if (!/^[A-Za-z0-9][A-Za-z0-9@+._/-]*$/u.test(name)) {
        return yield* new PackageNameInvalid({
          name,
          message: `Could not add "${name}" because it is not a package name. Check the spelling and try again.`
        })
      }
      yield* holdRunLock
      const { entries, text } = yield* readPackageList
      if (entries.some((entry) => entry.name === name)) {
        return yield* output.success(`${name} is already in ${manager.listFile}`)
      }
      const kind = cask ? "cask" : manager.listFormat === "brewfile" ? "formula" : "plain"
      const entry: PackageEntry = { kind, name }
      yield* manager.install(entry)
      yield* writePackageList(addPackage(manager.listFormat, text, entry))
      yield* output.success(`Installed ${name} and added it to ${manager.listFile}. Commit the change to keep it.`)
    }))
).pipe(Command.withDescription("Install a package and add it to this machine's package list"))

const remove = Command.make("remove", { name: nameArgument }, ({ name }) =>
  Effect.scoped(Effect.gen(function*() {
    const manager = yield* PackageManager
    const output = yield* TerminalOutput
    yield* holdRunLock
    const { entries, text } = yield* readPackageList
    const entry = findPackage(entries, name)
    if (Option.isNone(entry)) {
      return yield* new PackageNotListed({
        name,
        message: `Could not remove ${name} because it is not in ${manager.listFile}. Check the name in that file.`
      })
    }
    // Uninstall first, so a refusal (something depends on it) leaves the list right.
    if (yield* manager.isInstalled(entry.value)) yield* manager.uninstall(entry.value)
    yield* writePackageList(removePackage(manager.listFormat, text, entry.value))
    yield* output.success(`Removed ${entry.value.name}, also from ${manager.listFile}. Commit the change to keep it.`)
  }))).pipe(Command.withDescription("Uninstall a package and remove it from this machine's package list"))

/** The `dot package` command. */
export const packageCommand = Command.make("package").pipe(
  Command.withDescription("Add or remove packages in packages/Brewfile, debian.txt or fedora.txt"),
  Command.withSubcommands([add, remove])
)
