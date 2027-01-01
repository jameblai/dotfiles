import { BunServices } from "@effect/platform-bun"
import { Effect, Exit, Layer, Option } from "effect"
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import type { ComponentServices } from "../lib/component.ts"
import { layerHomeFiles } from "../lib/home-files.ts"
import { Machine } from "../lib/machine.ts"
import type { MachineInfo } from "../lib/machine.ts"
import { layerMacosDefaults } from "../lib/macos-defaults.ts"
import { layerPackageManager } from "../lib/package-manager.ts"
import { layerProcesses } from "../lib/processes.ts"
import { layerRemoteDownloads } from "../lib/remote-downloads.ts"
import { TerminalOutput } from "../lib/terminal-output.ts"

/** Machine to imitate. */
export type TestHost = Pick<MachineInfo, "os" | "hostname" | "hasDesktop">

/**
 * A temporary machine: its own home, repo, `/etc` and PATH.
 *
 * **Details**
 *
 * Tests use dot's real adapters. Programs that would change the real machine or use the network are
 * small scripts in the temporary PATH, and every call to one is logged.
 */
export interface TestMachine extends Disposable {
  readonly info: MachineInfo
  /** Writes a file, given by its absolute path or its path in the test directory. */
  readonly write: (path: string, text: string) => void
  readonly read: (path: string) => string
  readonly exists: (path: string) => boolean
  /** Adds a program to PATH. Its arguments are logged before the script runs. */
  readonly program: (name: string, script?: string) => void
  /** Makes curl answer an address with this text. Any other address fails. */
  readonly serve: (url: string, text: string) => void
  /** Commands run so far, such as `brew update`. */
  readonly calls: () => ReadonlyArray<string>
  /** Answers dot's questions. Without this, nobody is at the terminal. */
  readonly answerWith: (answer: (question: string) => string) => void
  /** Lines dot printed so far. */
  readonly printed: () => ReadonlyArray<string>
  readonly run: <A, E>(effect: Effect.Effect<A, E, ComponentServices | BunServices.BunServices>) => Promise<A>
  /** Runs an effect that must fail, and returns its typed error. */
  readonly runFailure: <A, E>(
    effect: Effect.Effect<A, E, ComponentServices | BunServices.BunServices>
  ) => Promise<E>
}

// The only real programs on the temporary PATH. All of /usr/bin would let tools installed on this
// machine, such as gh, pass for tools on the test machine.
const realPrograms = [
  "bash", "cat", "chmod", "cp", "dirname", "env", "git", "grep", "gzip", "id", "mkdir", "mv", "perl", "plutil", "rm", "sed",
  "sh", "ssh-keygen", "tar", "tee", "touch", "tr"
]

const curlScript = `
output=""; url=""
while [ $# -gt 0 ]; do
  case "$1" in
    -o) output="$2"; shift 2 ;;
    --retry|--retry-delay|--connect-timeout|--user-agent) shift 2 ;;
    -*) shift ;;
    *) url="$1"; shift ;;
  esac
done
file="$TEST_ROOT/web/$(printf %s "$url" | tr -c 'A-Za-z0-9' _)"
[ -f "$file" ] || { echo "no such address" >&2; exit 22; }
if [ -n "$output" ]; then cp "$file" "$output"; else cat "$file"; fi
`

/** Creates a temporary machine. Dispose it to delete everything. */
export const makeTestMachine = (host: TestHost): TestMachine => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "dot-test-")))
  const at = (path: string) => path.startsWith("/") ? path : join(root, path)
  const write = (path: string, text: string) => {
    mkdirSync(dirname(at(path)), { recursive: true })
    writeFileSync(at(path), text)
  }
  const program = (name: string, script = "") => {
    const path = `bin/${name}`
    write(
      path,
      `#!/bin/sh\nTEST_ROOT='${root}'\nprintf '%s\\n' "${name}\${*:+ $*}" >> "$TEST_ROOT/calls.log"\n${script}\n`
    )
    chmodSync(at(path), 0o755)
  }
  const info: MachineInfo = {
    ...host,
    user: "james",
    home: `${root}/home`,
    repo: `${root}/repo`,
    configHome: `${root}/home/.config`,
    path: `${root}/home/.local/bin:${root}/bin:${root}/real-bin`,
    editor: "nvim",
    systemRoot: root,
    restartedBy: Option.none()
  }
  mkdirSync(info.home, { recursive: true })
  mkdirSync(info.repo, { recursive: true })
  mkdirSync(at("real-bin"))
  for (const name of realPrograms) {
    const path = Bun.which(name, { PATH: "/usr/bin:/bin" })
    if (path !== null) symlinkSync(path, at(`real-bin/${name}`))
  }
  program("curl", curlScript)
  // Inert by default, for programs that would change the real machine.
  for (const name of ["killall", "chsh", "usermod", "defaults", "dscl", "getent", "systemctl", "loginctl", "apt-get", "dnf", "brew", "ssh"]) {
    program(name)
  }
  // Runs only stubs and tools that write where they are told.
  program(
    "sudo",
    `case "$1" in tee|rm|install) exec "$@" ;; esac
[ -x "$TEST_ROOT/bin/$1" ] || { echo "sudo $1 is not allowed in tests" >&2; exit 97; }
exec "$@"`
  )

  const printed: Array<string> = []
  let answerQuestion: ((question: string) => string) | undefined
  const print = (marker: string) => (text: string) => Effect.sync(() => void printed.push(`${marker}${text}`))
  const layerCapturedOutput = Layer.succeed(
    TerminalOutput,
    TerminalOutput.of({
      header: print("==> "),
      success: print("✓ "),
      info: print("· "),
      warning: print("⚠ "),
      failure: print("✗ "),
      plain: print(""),
      ask: (question) => Effect.sync(() => Option.fromNullishOr(answerQuestion?.(question)))
    })
  )
  const layer = Layer.mergeAll(layerPackageManager, layerRemoteDownloads, layerMacosDefaults).pipe(
    Layer.provideMerge(Layer.mergeAll(layerProcesses, layerHomeFiles)),
    Layer.provideMerge(Layer.mergeAll(Layer.succeed(Machine, info), layerCapturedOutput, BunServices.layer))
  )

  return {
    info,
    write,
    program,
    read: (path) => readFileSync(at(path), "utf8"),
    exists: (path) => existsSync(at(path)),
    serve: (url, text) => write(`web/${url.replaceAll(/[^A-Za-z0-9]/gu, "_")}`, text),
    calls: () =>
      existsSync(at("calls.log"))
        ? readFileSync(at("calls.log"), "utf8").split("\n").filter((line) => line !== "" && !line.startsWith("curl "))
        : [],
    answerWith: (answer) => {
      answerQuestion = answer
    },
    printed: () => [...printed],
    run: (effect) => Effect.runPromise(Effect.provide(effect, layer)),
    runFailure: async (effect) => {
      const exit = await Effect.runPromiseExit(Effect.flip(Effect.provide(effect, layer)))
      if (Exit.isSuccess(exit)) return exit.value
      throw new Error("Expected a typed failure, but the effect succeeded or crashed", { cause: exit.cause })
    },
    [Symbol.dispose]: () => rmSync(root, { recursive: true, force: true })
  }
}

/** perlica, the Mac. */
export const perlica: TestHost = { os: "darwin", hostname: "perlica", hasDesktop: true }

/** tsuzuri, the Debian machine. */
export const tsuzuri: TestHost = { os: "debian", hostname: "tsuzuri", hasDesktop: false }

/** mela, the Fedora desktop. */
export const mela: TestHost = { os: "fedora", hostname: "mela", hasDesktop: true }
