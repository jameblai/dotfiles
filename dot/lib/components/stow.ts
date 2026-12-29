import { Effect, Option, Schema } from "effect"
import { attention, checkThat, complete, defineComponent, failed } from "../component.ts"
import { HomeFiles } from "../home-files.ts"
import { Machine } from "../machine.ts"
import { Processes } from "../processes.ts"

/** Failure to link dotfiles because files that stow does not own are in the way. */
export class StowRejected extends Schema.TaggedError<StowRejected>()("StowRejected", {
  message: Schema.String
}) {}

// --no-folding links files, not directories, so apps can't write runtime state or
// secrets (fish_variables, conf.d/secrets.fish) into the repo.
const stowArgs = Effect.fnUntraced(function*(...mode: ReadonlyArray<string>) {
  const machine = yield* Machine
  const files = yield* HomeFiles
  const names = yield* files.listDirectory(`${machine.repo}/home`)
  const packages: Array<string> = []
  for (const name of names) {
    if ((yield* files.kindOf(`${machine.repo}/home/${name}`)) !== "directory") continue
    // The Cua skill is for a local desktop, which only macOS has. Tinycast is a macOS app.
    if ((name === "pi-cua" || name === "tinycast") && machine.os !== "darwin") continue
    packages.push(name)
  }
  return ["--no-folding", ...mode, "--dir", `${machine.repo}/home`, "--target", machine.home, ...packages]
})

// Antigravity creates an empty mcp_config.json on first run, which blocks stow.
const removeEmptyAntigravityConfig = Effect.gen(function*() {
  const machine = yield* Machine
  const files = yield* HomeFiles
  const path = `${machine.home}/.gemini/config/mcp_config.json`
  if ((yield* files.kindOf(path)) !== "file") return
  if (Option.contains(yield* files.readText(path), "")) yield* files.remove(path)
})

/** Dotfiles in home/, linked into the home directory with GNU Stow. */
export const stow = defineComponent({
  name: "stow",
  title: "Dotfiles",
  target: "all",
  requirement: "required",
  install: Effect.gen(function*() {
    const processes = yield* Processes
    yield* removeEmptyAntigravityConfig
    yield* processes.run("stow", yield* stowArgs("--restow")).pipe(
      Effect.catchTag("CommandExitedNonZero", () =>
        Effect.fail(
          new StowRejected({
            message: "Could not link the dotfiles because stow reported conflicts, and it linked nothing. " +
              "Move the files it listed, then run dot again."
          })
        ))
    )
    return complete
  }),
  check: Effect.gen(function*() {
    const machine = yield* Machine
    const processes = yield* Processes
    const simulated = yield* processes.capture("stow", yield* stowArgs("--stow", "--simulate", "--verbose"))
    const pending = simulated.stderr.split("\n").filter((line) => line.startsWith("LINK: ")).length
    const status = yield* processes.capture("git", [
      // Otherwise status may rewrite the index, and doctor changes nothing.
      "--no-optional-locks",
      "-C",
      machine.repo,
      "status",
      "--porcelain",
      "--",
      "home"
    ])
    const linkAgain = "Run: dot init --only stow"
    return [
      // After a conflict, stow does not say which links are missing.
      simulated.exitCode === 0
        ? checkThat(pending === 0, "Every dotfile is linked", attention(`${pending} dotfiles are not linked`, linkAgain))
        : failed(
          "Files that stow does not own block the dotfile links",
          "Run dot init --only stow, and move the files it lists."
        ),
      checkThat(yield* processes.isInstalled("dot"), "dot is on PATH", attention("dot is not on PATH", linkAgain)),
      // Installers that edit shell config write through the links into the repo.
      checkThat(
        status.stdout.trim() === "",
        "home/ has no uncommitted changes",
        attention("home/ has uncommitted changes", `Look at them with: git -C ${machine.repo} status home`)
      )
    ]
  })
})
