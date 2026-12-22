import { describe, expect, test } from "bun:test"
import { spawnSync } from "node:child_process"
import { lstatSync, mkdirSync, statSync, symlinkSync } from "node:fs"
import { makeTestMachine, perlica, tsuzuri } from "../../tests/test-machine.ts"
import type { TestHost, TestMachine } from "../../tests/test-machine.ts"
import { sshKey } from "./ssh-key.ts"

// Answers like a forge: a greeting for a known key, and a non-zero exit either way.
const sshScript = `
for last; do :; done
host="\${last#git@}"
[ -f "$TEST_ROOT/offline" ] && { echo "Connection timed out" >&2; exit 255; }
[ -f "$TEST_ROOT/accepts/$host" ] && { echo "Hi james! You've successfully authenticated" >&2; exit 1; }
echo "git@$host: Permission denied (publickey)." >&2
exit 255`

const makeKeyMachine = (host: TestHost): TestMachine => {
  const machine = makeTestMachine(host)
  machine.program("ssh", sshScript)
  machine.program("gh", "exit 1")
  return machine
}

const git = (machine: TestMachine, ...args: ReadonlyArray<string>) =>
  spawnSync("git", ["-C", machine.info.repo, ...args], { encoding: "utf8" }).stdout.trim()

const accept = (machine: TestMachine, ...hosts: ReadonlyArray<string>) => {
  for (const host of hosts) machine.write(`accepts/${host}`, "")
}

describe("ssh-key", () => {
  test("creates a private key once, and says where to add it", async () => {
    using machine = makeKeyMachine(tsuzuri)
    const outcome = await machine.run(sshKey.install)
    const publicKey = machine.read("home/.ssh/id_ed25519.pub").trim()
    expect(publicKey).toStartWith("ssh-ed25519 ")
    expect(publicKey).toEndWith(" james@tsuzuri")
    expect(statSync(`${machine.info.home}/.ssh`).mode & 0o777).toBe(0o700)
    expect(statSync(`${machine.info.home}/.ssh/id_ed25519`).mode & 0o777).toBe(0o600)
    expect(outcome).toMatchObject({
      status: "incomplete",
      problem: "This machine's SSH key is not on github.com and git.blair.nz yet",
      nextStep: expect.stringContaining(publicKey)
    })
    await machine.run(sshKey.install)
    expect(machine.read("home/.ssh/id_ed25519.pub").trim()).toBe(publicKey)
  })

  test("adds the key to GitHub when gh is allowed to", async () => {
    using machine = makeKeyMachine(tsuzuri)
    accept(machine, "git.blair.nz")
    machine.program("gh", "mkdir -p \"$TEST_ROOT/accepts\"; : > \"$TEST_ROOT/accepts/github.com\"")
    expect(await machine.run(sshKey.install)).toEqual({ status: "complete" })
    expect(machine.calls()).toContain(`gh ssh-key add ${machine.info.home}/.ssh/id_ed25519.pub --title tsuzuri`)
    await machine.run(sshKey.install)
    expect(machine.calls().filter((call) => call.startsWith("gh "))).toHaveLength(1)
  })

  test("moves the dotfiles to SSH only once the key works there", async () => {
    using machine = makeKeyMachine(tsuzuri)
    const https = "https://git.blair.nz/jamesblair/dotfiles.git"
    git(machine, "init", "--quiet")
    git(machine, "remote", "add", "origin", https)
    accept(machine, "github.com")
    await machine.run(sshKey.install)
    expect(git(machine, "remote", "get-url", "origin")).toBe(https)
    accept(machine, "git.blair.nz")
    expect(await machine.run(sshKey.install)).toEqual({ status: "complete" })
    expect(git(machine, "remote", "get-url", "origin")).toBe("git@git.blair.nz:jamesblair/dotfiles.git")
  })

  test("init waits until the key works on every forge", async () => {
    using machine = makeKeyMachine(tsuzuri)
    const hosts = ["github.com", "git.blair.nz"]
    machine.answerWith(() => {
      accept(machine, hosts.shift() ?? "")
      return ""
    })
    expect(await machine.run(sshKey.install)).toEqual({ status: "complete" })
    const asked = machine.printed().filter((line) => line.startsWith("· Add this machine's SSH key"))
    expect(asked).toEqual([
      "· Add this machine's SSH key to github.com and git.blair.nz:",
      "· Add this machine's SSH key to git.blair.nz:"
    ])
  })

  test("skip continues without access, and an update never asks", async () => {
    using machine = makeKeyMachine(tsuzuri)
    let questions = 0
    machine.answerWith(() => {
      questions++
      return "skip"
    })
    expect(await machine.run(sshKey.install)).toMatchObject({ status: "incomplete" })
    expect(questions).toBe(1)
    expect(await machine.run(sshKey.update?.("everything") ?? sshKey.install)).toMatchObject({ status: "incomplete" })
    expect(questions).toBe(1)
  })

  test("does not ask for the key to be added when the network is down", async () => {
    using machine = makeKeyMachine(tsuzuri)
    machine.write("offline", "")
    expect(await machine.run(sshKey.install)).toMatchObject({
      problem: "Could not check the SSH key with github.com and git.blair.nz"
    })
    expect(machine.calls().some((call) => call.startsWith("gh "))).toBe(false)
  })

  test("removes the old YubiKey SSH setup and keeps the rest of the config", async () => {
    using machine = makeKeyMachine(perlica)
    machine.write("home/.ssh/config", "Include ~/.config/ssh/perlica.conf\n\nHost a\n")
    mkdirSync(`${machine.info.home}/.config/ssh`, { recursive: true })
    const link = `${machine.info.home}/.config/ssh/perlica.conf`
    symlinkSync("gone", link)
    await machine.run(sshKey.install)
    expect(machine.read("home/.ssh/config")).toBe("Host a\n")
    expect(lstatSync(link, { throwIfNoEntry: false })).toBeUndefined()
  })

  test("doctor reports each forge, and trusts no new host key", async () => {
    using machine = makeKeyMachine(perlica)
    expect(await machine.run(sshKey.check)).toMatchObject([{ problem: "This machine has no SSH key" }])
    machine.write("home/.ssh/id_ed25519", "key")
    accept(machine, "github.com")
    expect(await machine.run(sshKey.check)).toMatchObject([{ status: "passed" }, { status: "attention" }])
    expect(machine.calls().every((call) => call.includes("StrictHostKeyChecking=yes"))).toBe(true)
  })
})
