import { describe, expect, test } from "bun:test"
import { lstatSync, readlinkSync, symlinkSync } from "node:fs"
import { makeTestMachine, perlica, tsuzuri } from "../../tests/test-machine.ts"
import type { TestHost } from "../../tests/test-machine.ts"
import { stow } from "./stow.ts"

const realStow = Bun.which("stow")

const makeStowMachine = (host: TestHost) => {
  const machine = makeTestMachine(host)
  machine.program("stow", `exec ${realStow} "$@"`)
  machine.write("repo/home/fish/.config/fish/config.fish", "# fish\n")
  machine.write("repo/home/gemini/.gemini/config/mcp_config.json", "{}\n")
  machine.write("repo/home/pi-cua/.pi/skills/cua/SKILL.md", "cua\n")
  return machine
}

describe.skipIf(realStow === null)("stow", () => {
  test("links files, keeps directories real, and can run again", async () => {
    using machine = makeStowMachine(perlica)
    await machine.run(stow.install)
    await machine.run(stow.install)
    expect(lstatSync(`${machine.info.home}/.config/fish`).isDirectory()).toBe(true)
    expect(lstatSync(`${machine.info.home}/.config/fish/config.fish`).isSymbolicLink()).toBe(true)
    expect(machine.read("home/.pi/skills/cua/SKILL.md")).toBe("cua\n")
  })

  test("leaves the Cua skill and Tinycast settings out on Debian", async () => {
    using machine = makeStowMachine(tsuzuri)
    machine.write("repo/home/tinycast/.config/tinycast/settings.json", "{}\n")
    await machine.run(stow.install)
    expect(machine.exists("home/.pi/skills/cua/SKILL.md")).toBe(false)
    expect(machine.exists("home/.config/tinycast/settings.json")).toBe(false)
  })

  test("replaces Antigravity's empty config, which blocks stow", async () => {
    using machine = makeStowMachine(perlica)
    machine.write("home/.gemini/config/mcp_config.json", "")
    await machine.run(stow.install)
    expect(machine.read("home/.gemini/config/mcp_config.json")).toBe("{}\n")
  })

  test("a file in the way fails, changes nothing, and shows up in the check", async () => {
    using machine = makeStowMachine(perlica)
    machine.write("home/.config/fish/config.fish", "mine\n")
    expect((await machine.runFailure(stow.install))._tag).toBe("StowRejected")
    expect(machine.read("home/.config/fish/config.fish")).toBe("mine\n")
    expect(machine.exists("home/.gemini/config/mcp_config.json")).toBe(false)
    expect((await machine.run(stow.check))[0]?.status).toBe("failed")
  })

  test("the check counts missing links", async () => {
    using machine = makeStowMachine(perlica)
    expect((await machine.run(stow.check))[0]).toMatchObject({ problem: "3 dotfiles are not linked" })
    await machine.run(stow.install)
    expect((await machine.run(stow.check))[0]?.status).toBe("passed")
  })

  test("links a program that is itself a link, like dot", async () => {
    using machine = makeStowMachine(perlica)
    machine.write("repo/dot/bin/dot", "#!/bin/sh\n")
    machine.write("repo/home/dot/.local/bin/keep", "")
    symlinkSync("../../../../dot/bin/dot", `${machine.info.repo}/home/dot/.local/bin/dot`)
    await machine.run(stow.install)
    expect(machine.read("home/.local/bin/dot")).toBe("#!/bin/sh\n")
    expect(readlinkSync(`${machine.info.home}/.local/bin/dot`)).toContain("repo/home/dot/.local/bin/dot")
  })
})
