import { describe, expect, test } from "bun:test"
import { Command } from "effect/cli"
import { makeTestMachine, express, perlica, tsuzuri } from "../tests/test-machine.ts"
import { packageCommand } from "./package.ts"

const runPackage = Command.runWith(packageCommand, { version: "test", renderErrors: false })

const makeBrewMachine = () => {
  const machine = makeTestMachine(perlica)
  machine.write("repo/packages/Brewfile", "brew \"jq\"\n\ncask \"figma\"\n")
  return machine
}

describe("dot package", () => {
  test("add installs, then lists the package", async () => {
    using machine = makeBrewMachine()
    await machine.run(runPackage(["add", "iina", "--cask"]))
    expect(machine.calls()).toEqual(["brew install --cask iina"])
    expect(machine.read("repo/packages/Brewfile")).toBe("brew \"jq\"\n\ncask \"figma\"\ncask \"iina\"\n")
  })

  test("a failed install or uninstall leaves the list alone", async () => {
    using machine = makeBrewMachine()
    const before = machine.read("repo/packages/Brewfile")
    machine.program("brew", "case \"$1\" in list) exit 0 ;; *) exit 1 ;; esac")
    await machine.runFailure(runPackage(["add", "ripgrep"]))
    await machine.runFailure(runPackage(["remove", "jq"]))
    expect(machine.read("repo/packages/Brewfile")).toBe(before)
  })

  test("remove uninstalls, then takes the package off the list", async () => {
    using machine = makeBrewMachine()
    await machine.run(runPackage(["remove", "figma"]))
    expect(machine.calls()).toEqual(["brew list --cask figma", "brew uninstall --cask figma"])
    expect(machine.read("repo/packages/Brewfile")).toBe("brew \"jq\"\n\n")
  })

  test("rejects names that are options or would break the list", async () => {
    using machine = makeBrewMachine()
    expect(await machine.runFailure(runPackage(["add", "a\"b"]))).toMatchObject({ _tag: "PackageNameInvalid" })
    expect(await machine.runFailure(runPackage(["remove", "nope"]))).toMatchObject({ _tag: "PackageNotListed" })
    expect(machine.calls()).toEqual([])
  })

  test("on Debian it uses apt and debian.txt, and refuses casks", async () => {
    using machine = makeTestMachine(tsuzuri)
    machine.write("repo/packages/debian.txt", "# why\ngit\n")
    await machine.run(runPackage(["add", "htop"]))
    expect(machine.read("repo/packages/debian.txt")).toBe("# why\ngit\nhtop\n")
    expect(await machine.runFailure(runPackage(["add", "iina", "--cask"]))).toMatchObject({
      _tag: "PackageKindUnsupported"
    })
  })

  test("on Fedora it uses dnf and fedora.txt", async () => {
    using machine = makeTestMachine(express)
    machine.write("repo/packages/fedora.txt", "# why\ngit\n")
    await machine.run(runPackage(["add", "htop"]))
    expect(machine.calls()).toEqual(["sudo dnf install -y htop", "dnf install -y htop"])
    expect(machine.read("repo/packages/fedora.txt")).toBe("# why\ngit\nhtop\n")
  })

  test("on Fedora, remove uninstalls the package that provides the listed name", async () => {
    using machine = makeTestMachine(express)
    machine.write("repo/packages/fedora.txt", "git\npandoc\n")
    machine.program("rpm", "[ \"$3\" = --queryformat ] && echo pandoc-cli; exit 0")
    await machine.run(runPackage(["remove", "pandoc"]))
    expect(machine.calls().filter((call) => call.startsWith("dnf"))).toEqual(["dnf remove pandoc-cli"])
    expect(machine.read("repo/packages/fedora.txt")).toBe("git\n")
  })
})
