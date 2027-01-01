import { describe, expect, test } from "bun:test"
import { makeTestMachine, mela } from "../../tests/test-machine.ts"
import { helium, onePassword, symbolsNerdFont, yubicoAuthenticator } from "./desktop-apps.ts"

// dnf puts a program on PATH for each package it installs.
const makeDesktop = () => {
  const machine = makeTestMachine(mela)
  // macOS's install has no -D.
  machine.program("install", "shift 3; mkdir -p \"$(dirname \"$2\")\"; cp \"$1\" \"$2\"")
  machine.program(
    "dnf",
    `for p in "$@"; do case "$p" in -*|install) ;; *) p="\${p%-bin}"
  printf '#!/bin/sh\\n' > "$TEST_ROOT/bin/$p"; chmod +x "$TEST_ROOT/bin/$p" ;; esac; done`
  )
  return machine
}

describe("desktop apps", () => {
  test("Helium comes from its COPR repository, once", async () => {
    using machine = makeDesktop()
    await machine.run(helium.install)
    await machine.run(helium.install)
    expect(machine.read("etc/yum.repos.d/_copr:copr.fedorainfracloud.org:imput:helium.repo")).toContain("gpgcheck=1")
    expect(machine.calls().filter((call) => call.startsWith("dnf"))).toEqual(["dnf install -y helium-bin"])
  })

  test("1Password allows Helium once, and keeps the other browsers", async () => {
    using machine = makeDesktop()
    machine.write("etc/1password/custom_allowed_browsers", "librewolf")
    await machine.run(onePassword.install)
    await machine.run(onePassword.install)
    expect(machine.read("etc/1password/custom_allowed_browsers")).toBe("librewolf\nhelium\n")
  })

  test("the font from Terra counts once its file is there", async () => {
    using machine = makeDesktop()
    expect((await machine.runFailure(symbolsNerdFont.install))._tag).toBe("ToolStillMissing")
    expect(machine.read("etc/yum.repos.d/terra.repo")).toContain("gpgcheck=1")
    // Below the default of 99, or Terra's 1Password replaces the one from 1Password.
    expect(machine.read("etc/yum.repos.d/terra.repo")).toContain("priority=100")
    machine.write("usr/share/fonts/nerd-fonts/NerdFontsSymbolsOnly/SymbolsNerdFont-Regular.ttf", "")
    expect(await machine.run(symbolsNerdFont.install)).toEqual({ status: "complete" })
  })

  test("Yubico Authenticator updates only for a new release, and a failed update keeps the old one", async () => {
    using machine = makeDesktop()
    const root = machine.info.systemRoot
    const release = (tag: string) => {
      const name = `yubico-authenticator-${tag}-linux-x64`
      const url = `https://github.com/Yubico/yubioath-flutter/releases/download/${tag}/${name}.tar.gz`
      machine.write(`archive/${name}/authenticator`, tag)
      machine.write(`archive/${name}/desktop_integration.sh`, `echo "integrate ${tag} $*" >> '${root}/calls.log'\n`)
      machine.serve(url, "")
      const served = `${root}/web/${url.replaceAll(/[^A-Za-z0-9]/gu, "_")}`
      expect(Bun.spawnSync(["tar", "-czf", served, "-C", `${root}/archive`, name]).exitCode).toBe(0)
    }
    const latest = (tag: string) =>
      machine.serve("https://api.github.com/repos/Yubico/yubioath-flutter/releases/latest", `{"tag_name":"${tag}"}`)
    const update = yubicoAuthenticator.update?.("everything") ?? yubicoAuthenticator.install
    const installed = "home/.local/share/yubico-authenticator/authenticator"

    latest("7.5.2")
    release("7.5.2")
    await machine.run(yubicoAuthenticator.install)
    await machine.run(update)
    expect(machine.calls()).toEqual(["integrate 7.5.2 --install"])

    latest("7.6.0")
    expect(await machine.run(update)).toMatchObject({ status: "incomplete" })
    expect(machine.read(installed)).toBe("7.5.2")
    release("7.6.0")
    expect(await machine.run(update)).toEqual({ status: "complete" })
    expect(machine.read(installed)).toBe("7.6.0")
  })
})
