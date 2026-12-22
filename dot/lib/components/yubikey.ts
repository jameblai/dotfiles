import { Effect, Option } from "effect"
import { attention, checkThat, complete, defineComponent } from "../component.ts"
import { HomeFiles } from "../home-files.ts"
import { Machine } from "../machine.ts"
import { Processes } from "../processes.ts"
import { editTextSettings } from "../settings-files.ts"

const pinentryLine = "pinentry-program /opt/homebrew/bin/pinentry-mac"
const sharedCcidLine = "disable-ccid"

/** Returns a config file's text with a line at the end, unless the line is already there. */
export const withLine = (config: string, line: string): string =>
  config.split("\n").includes(line)
    ? config
    : `${config}${config === "" || config.endsWith("\n") ? "" : "\n"}${line}\n`

const paths = Effect.map(Machine, (machine) => ({
  gitConfig: `${machine.home}/.config/git/config.local`,
  signingConfig: `${machine.home}/.config/git/perlica`,
  gnupg: `${machine.home}/.gnupg`
}))

const includesSigningConfig = Effect.gen(function*() {
  const processes = yield* Processes
  const { gitConfig, signingConfig } = yield* paths
  const includes = yield* processes.capture("git", ["config", "--file", gitConfig, "--get-all", "include.path"])
  return includes.stdout.split("\n").includes(signingConfig)
})

const configureGitSigning = Effect.gen(function*() {
  const machine = yield* Machine
  const files = yield* HomeFiles
  const processes = yield* Processes
  const { gitConfig, signingConfig } = yield* paths
  yield* files.ensureDirectory(`${machine.home}/.config/git`)
  // Drop the include left by the old Secretive setup. git fails when there is none.
  yield* processes.capture("git", [
    "config",
    "--file",
    gitConfig,
    "--fixed-value",
    "--unset-all",
    "include.path",
    `${machine.home}/.config/git/secretive-perlica`
  ])
  if (yield* includesSigningConfig) return
  yield* processes.run("git", ["config", "--file", gitConfig, "--add", "include.path", signingConfig])
})

const configureGpg = Effect.gen(function*() {
  const files = yield* HomeFiles
  const processes = yield* Processes
  const { gnupg } = yield* paths
  yield* files.ensureDirectory(gnupg, 0o700)
  // pinentry-mac asks for the PIN from GUI apps; disable-ccid lets scdaemon share the
  // YubiKey with ykman.
  const agent = yield* editTextSettings(`${gnupg}/gpg-agent.conf`, (text) => withLine(text, pinentryLine), 0o600)
  const scdaemon = yield* editTextSettings(`${gnupg}/scdaemon.conf`, (text) => withLine(text, sharedCcidLine), 0o600)
  if (agent === "changed" || scdaemon === "changed") {
    yield* processes.run("gpgconf", ["--kill", "gpg-agent", "scdaemon"])
  }
})

/**
 * Git tag signing through perlica's YubiKey, kept out of the shared config that tsuzuri also uses.
 */
export const yubikey = defineComponent({
  name: "yubikey",
  title: "YubiKey tag signing",
  target: { host: "perlica" },
  requirement: "optional",
  install: Effect.gen(function*() {
    yield* configureGitSigning
    yield* configureGpg
    return complete
  }),
  check: Effect.gen(function*() {
    const files = yield* HomeFiles
    const { gnupg } = yield* paths
    const hasLine = (path: string, line: string) =>
      Effect.map(files.readText(path), Option.exists((text) => text.split("\n").includes(line)))
    const configureAgain = "Run: dot init --only yubikey"
    return [
      checkThat(
        yield* includesSigningConfig,
        "Git signs tags with the YubiKey",
        attention("Git does not sign tags with the YubiKey", configureAgain)
      ),
      checkThat(
        (yield* hasLine(`${gnupg}/gpg-agent.conf`, pinentryLine)) &&
          (yield* hasLine(`${gnupg}/scdaemon.conf`, sharedCcidLine)),
        "GPG uses the YubiKey",
        attention("GPG is not set up for the YubiKey", configureAgain)
      )
    ]
  })
})
