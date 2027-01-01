import { describe, expect, test } from "bun:test"
import { makeTestMachine, mela, perlica, tsuzuri } from "../tests/test-machine.ts"
import type { TestHost } from "../tests/test-machine.ts"
import { componentRegistry } from "./component-registry.ts"
import { selectComponents } from "./component-selection.ts"

const select = async (host: TestHost, only = "", skip = "") => {
  using machine = makeTestMachine(host)
  const selection = await machine.run(selectComponents(componentRegistry, machine.info, { only, skip }))
  return { request: selection.request, names: selection.components.map((component) => component.name) }
}

const selectFailure = async (host: TestHost, only = "", skip = "") => {
  using machine = makeTestMachine(host)
  return machine.runFailure(selectComponents(componentRegistry, machine.info, { only, skip }))
}

describe("selectComponents", () => {
  test("picks each machine's own components", async () => {
    const onPerlica = (await select(perlica)).names
    const onTsuzuri = (await select(tsuzuri)).names
    expect(onPerlica).toContain("homebrew")
    expect(onPerlica).not.toContain("t3code")
    expect(onTsuzuri).toContain("t3code")
    expect(onTsuzuri).not.toContain("homebrew")
    expect((await select({ os: "debian", hostname: "another-vm", hasDesktop: false })).names).not.toContain("t3code")
  })

  test("Fedora gets the Linux tools, and only those its own packages lack", async () => {
    const onMela = (await select(mela)).names
    expect(onMela).toEqual(expect.arrayContaining(["bun", "uv", "hunk", "starship", "tailscale", "t3code"]))
    // Joining the docker group would give agents root without sudo's password.
    expect(onMela).not.toContain("docker")
    expect(onMela).not.toContain("gh")
    expect(onMela).not.toContain("neovim")
    expect(onMela).not.toContain("homebrew")
    expect((await select(tsuzuri)).names).not.toContain("starship")
  })

  test("apps are only for a Fedora with a desktop", async () => {
    const apps = [
      "1password", "helium", "grok-bot", "hex", "t3code-desktop", "discord", "spotify", "symbols-nerd-font", "dropbox",
      "yubico-authenticator", "steam"
    ]
    expect((await select(mela)).names).toEqual(expect.arrayContaining(apps))
    const headless = [{ os: "fedora", hostname: "a-vm", hasDesktop: false }, tsuzuri, perlica] as const
    for (const host of headless) {
      const { names } = await select(host)
      expect(names.filter((name) => apps.includes(name))).toEqual([])
    }
  })

  test("keeps run order and spacing-tolerant names for --only", async () => {
    expect(await select(perlica, " skills, stow,")).toEqual({ request: "named", names: ["stow", "skills"] })
  })

  test("--skip leaves components out without naming the others", async () => {
    const { names, request } = await select(perlica, "", "stow")
    expect(names).not.toContain("stow")
    expect(request).toBe("everything")
  })

  test("a typo fails instead of running everything", async () => {
    expect((await selectFailure(perlica, "skils"))._tag).toBe("UnknownComponent")
    expect((await selectFailure(perlica, "", "skils"))._tag).toBe("UnknownComponent")
  })

  test("--only with another machine's component fails", async () => {
    expect((await selectFailure(perlica, "t3code"))._tag).toBe("ComponentForAnotherMachine")
  })
})

test("component names are unique", () => {
  const names = componentRegistry.map((component) => component.name)
  expect(new Set(names).size).toBe(names.length)
})
