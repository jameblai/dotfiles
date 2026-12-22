import { Effect, Option } from "effect"
import { attention, checkThat, complete, defineComponent, incomplete } from "../component.ts"
import { HomeFiles } from "../home-files.ts"
import { Machine } from "../machine.ts"
import { Processes } from "../processes.ts"
import { editTextSettings } from "../settings-files.ts"
import { TerminalOutput } from "../terminal-output.ts"

interface Forge {
  readonly host: "github.com" | "git.blair.nz"
  readonly addKeyUrl: string
}

const forges: ReadonlyArray<Forge> = [
  { host: "github.com", addKeyUrl: "https://github.com/settings/ssh/new" },
  { host: "git.blair.nz", addKeyUrl: "https://git.blair.nz/user/settings/keys" }
]

const runAgain = "dot init --only ssh-key"

// ssh offers this path by default, so no SSH config has to name it.
const keyPaths = Effect.map(Machine, (machine) => ({
  sshDirectory: `${machine.home}/.ssh`,
  privateKey: `${machine.home}/.ssh/id_ed25519`,
  publicKey: `${machine.home}/.ssh/id_ed25519.pub`
}))

// Left by the old YubiKey and Secretive setups, which chose a key per host.
const oldSshIncludes: ReadonlySet<string> = new Set([
  "Include ~/.config/ssh/perlica.conf",
  "Include ~/.config/git/secretive-servers.sshconfig"
])

const withoutOldSshIncludes = (config: string): string => {
  const lines = config.split("\n")
  const kept = lines.filter((line) => !oldSshIncludes.has(line))
  return kept.length === lines.length ? config : kept.join("\n").replace(/^\n+/u, "")
}

const removeOldSshSetup = Effect.gen(function*() {
  const machine = yield* Machine
  const files = yield* HomeFiles
  const { sshDirectory } = yield* keyPaths
  const config = `${sshDirectory}/config`
  if (yield* files.exists(config)) yield* editTextSettings(config, withoutOldSshIncludes, 0o600)
  // stow forgets links whose package left the repo.
  const oldLink = `${machine.home}/.config/ssh/perlica.conf`
  if ((yield* files.kindOf(oldLink)) === "link") yield* files.remove(oldLink)
})

const createMissingKey = Effect.gen(function*() {
  const machine = yield* Machine
  const files = yield* HomeFiles
  const processes = yield* Processes
  const { sshDirectory, privateKey } = yield* keyPaths
  if (yield* files.exists(privateKey)) return
  yield* files.ensureDirectory(sshDirectory, 0o700)
  const comment = `${machine.user}@${machine.hostname}`
  // No passphrase, so agents and services can use git without a prompt.
  yield* processes.run("ssh-keygen", ["-q", "-t", "ed25519", "-N", "", "-C", comment, "-f", privateKey])
})

/**
 * How ssh treats a host key it has not seen. Install trusts it on first use; doctor changes
 * nothing, so it only accepts known ones.
 */
type UnknownHostKeys = "accept-new" | "yes"

const tryKey = Effect.fnUntraced(function*(forge: Forge, unknownHostKeys: UnknownHostKeys) {
  const processes = yield* Processes
  const { privateKey } = yield* keyPaths
  const options = [
    "IdentitiesOnly=yes",
    "BatchMode=yes",
    "ConnectTimeout=10",
    `StrictHostKeyChecking=${unknownHostKeys}`,
    "UpdateHostKeys=no"
  ].flatMap((option) => ["-o", option])
  // No config file, because one could offer other keys or reuse an open connection.
  const args = ["-F", "/dev/null", "-T", "-i", privateKey, ...options, `git@${forge.host}`]
  // Forges give no shell, so ssh exits non-zero even when the key works. Read the greeting.
  const { stdout, stderr } = yield* processes.capture("ssh", args)
  const reply = `${stdout}\n${stderr}`
  if (reply.includes("successfully authenticated")) return "accepted" as const
  return reply.includes("Permission denied") ? "rejected" as const : "unreachable" as const
})

// Works only when gh is logged in with the admin:public_key scope. Without it, the user adds the key.
const addKeyWithGh = Effect.gen(function*() {
  const machine = yield* Machine
  const processes = yield* Processes
  const { publicKey } = yield* keyPaths
  if (!(yield* processes.isInstalled("gh"))) return false
  const added = yield* processes.capture("gh", ["ssh-key", "add", publicKey, "--title", machine.hostname])
  return added.exitCode === 0
})

const registerKey = Effect.fnUntraced(function*(forge: Forge) {
  const answer = yield* tryKey(forge, "accept-new")
  if (answer !== "rejected" || forge.host !== "github.com") return answer
  return (yield* addKeyWithGh) ? yield* tryKey(forge, "accept-new") : answer
})

const toSshRemote = (url: string, host: string): Option.Option<string> => {
  const prefix = `https://${host}/`
  return url.startsWith(prefix) ? Option.some(`git@${host}:${url.slice(prefix.length)}`) : Option.none()
}

// A new machine clones over HTTPS, because it has no key yet.
const useSshForDotfiles = Effect.fnUntraced(function*(forge: Forge) {
  const { repo } = yield* Machine
  const processes = yield* Processes
  const origin = yield* processes.capture("git", ["-C", repo, "remote", "get-url", "origin"])
  const sshRemote = toSshRemote(origin.stdout.trim(), forge.host)
  if (Option.isNone(sshRemote)) return
  yield* processes.run("git", ["-C", repo, "remote", "set-url", "origin", sshRemote.value])
})

const hostNames = (list: ReadonlyArray<Forge>) => list.map((forge) => forge.host).join(" and ")

// Tries the key on each forge, and moves the dotfiles to SSH where it works.
const connectForges = Effect.fnUntraced(function*(remaining: ReadonlyArray<Forge>) {
  const rejecting: Array<Forge> = []
  const unreachable: Array<Forge> = []
  for (const forge of remaining) {
    const answer = yield* registerKey(forge)
    if (answer === "accepted") yield* useSshForDotfiles(forge)
    else (answer === "rejected" ? rejecting : unreachable).push(forge)
  }
  return { rejecting, unreachable }
})

const askToAddKey = Effect.fnUntraced(function*(rejecting: ReadonlyArray<Forge>, publicKeyText: string) {
  const output = yield* TerminalOutput
  yield* output.info(`Add this machine's SSH key to ${hostNames(rejecting)}:`)
  yield* output.plain(`\n${publicKeyText}\n`)
  for (const forge of rejecting) yield* output.plain(`  ${forge.addKeyUrl}`)
  const answer = yield* output.ask("\nPress Enter when it is added, or type skip:")
  return Option.isSome(answer) && answer.value.toLowerCase() !== "skip" ? "added" as const : "skipped" as const
})

/** Whether to wait for the user to add the key. Only init waits, so an update never stops for it. */
type MissingAccess = "wait" | "report"

const setUpSshKey = Effect.fnUntraced(function*(missingAccess: MissingAccess) {
  const files = yield* HomeFiles
  const { privateKey, publicKey } = yield* keyPaths
  yield* removeOldSshSetup
  yield* createMissingKey
  const publicKeyFile = yield* files.readText(publicKey)
  if (Option.isNone(publicKeyFile)) {
    return incomplete(`${publicKey} is missing`, `Recreate it with: ssh-keygen -y -f ${privateKey} > ${publicKey}`)
  }
  const publicKeyText = publicKeyFile.value.trim()
  let { rejecting, unreachable } = yield* connectForges(forges)
  while (missingAccess === "wait" && rejecting.length > 0) {
    if ((yield* askToAddKey(rejecting, publicKeyText)) === "skipped") break
    const retried = yield* connectForges(rejecting)
    rejecting = retried.rejecting
    unreachable = [...unreachable, ...retried.unreachable]
  }
  if (rejecting.length > 0) {
    return incomplete(
      `This machine's SSH key is not on ${hostNames(rejecting)} yet`,
      `Add the key below at ${rejecting.map((forge) => forge.addKeyUrl).join(" and ")}, then run: ${runAgain}\n` +
        publicKeyText
    )
  }
  if (unreachable.length > 0) {
    return incomplete(
      `Could not check the SSH key with ${hostNames(unreachable)}`,
      `See why with: ssh -T git@${unreachable[0]?.host}`
    )
  }
  return complete
})

/**
 * This machine's own SSH key, and its access to GitHub and git.blair.nz. It runs first, so the user
 * adds the key at the start and later components can clone over SSH.
 */
export const sshKey = defineComponent({
  name: "ssh-key",
  title: "SSH key",
  target: "all",
  requirement: "optional",
  install: setUpSshKey("wait"),
  update: () => setUpSshKey("report"),
  check: Effect.gen(function*() {
    const files = yield* HomeFiles
    const { privateKey } = yield* keyPaths
    if (!(yield* files.exists(privateKey))) {
      return [attention("This machine has no SSH key", `Run: ${runAgain}`)]
    }
    return yield* Effect.forEach(forges, (forge) =>
      Effect.map(tryKey(forge, "yes"), (answer) =>
        checkThat(
          answer === "accepted",
          `${forge.host} accepts this machine's SSH key`,
          answer === "rejected"
            ? attention(`${forge.host} does not accept this machine's SSH key`, `Run: ${runAgain}`)
            : attention(`Could not check the SSH key with ${forge.host}`, `See why with: ssh -T git@${forge.host}`)
        )))
  })
})
