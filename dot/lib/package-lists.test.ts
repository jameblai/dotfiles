import { describe, expect, test } from "bun:test"
import { Option } from "effect"
import { readFileSync } from "node:fs"
import { addPackage, findPackage, parsePackageList, removePackage } from "./package-lists.ts"

const repo = `${import.meta.dir}/../..`
const brewfile = readFileSync(`${repo}/packages/Brewfile`, "utf8")
const debianList = readFileSync(`${repo}/packages/debian.txt`, "utf8")

const added = (before: string, after: string) => {
  const beforeLines = before.split("\n")
  return after.split("\n").flatMap((line, index, lines) =>
    beforeLines.includes(line) ? [] : [[lines[index - 1], line, lines[index + 1]]]
  )
}

describe("Brewfile", () => {
  test("adds an entry in order among its own kind, and changes no other line", () => {
    const formula = addPackage("brewfile", brewfile, { kind: "formula", name: "jless" })
    expect(added(brewfile, formula)).toEqual([["brew \"imagemagick\"", "brew \"jless\"", "brew \"jq\""]])
    // anomalyco/tap/hex is sorted as hex.
    const cask = addPackage("brewfile", brewfile, { kind: "cask", name: "iina" })
    expect(added(brewfile, cask)).toEqual([["cask \"anomalyco/tap/hex\"", "cask \"iina\"", "cask \"jellyfin-media-player\""]])
  })

  test("adds after the last entry of its kind, not at the end of the file", () => {
    const text = addPackage("brewfile", brewfile, { kind: "formula", name: "zzz" })
    expect(added(brewfile, text)).toEqual([["brew \"zoxide\"", "brew \"zzz\"", ""]])
  })

  test("removing what was added gives the same file back", () => {
    const entry = { kind: "cask", name: "iina" } as const
    expect(removePackage("brewfile", addPackage("brewfile", brewfile, entry), entry)).toBe(brewfile)
  })

  test("finds a tapped package by its short name, and reads App Store apps", () => {
    const entries = parsePackageList("brewfile", brewfile)
    expect(Option.getOrThrow(findPackage(entries, "hex")).name).toBe("anomalyco/tap/hex")
    expect(Option.getOrThrow(findPackage(entries, "Xcode"))).toEqual({ kind: "app", name: "Xcode", id: "497799835" })
  })
})

describe("debian.txt", () => {
  test("adds in order and keeps the comments", () => {
    const entry = { kind: "plain", name: "htop" } as const
    const text = addPackage("plain", debianList, entry)
    expect(added(debianList, text)).toEqual([["git", "htop", "imagemagick"]])
    expect(removePackage("plain", text, entry)).toBe(debianList)
  })
})

describe("fedora.txt", () => {
  test("is in order", () => {
    const names = parsePackageList("plain", readFileSync(`${repo}/packages/fedora.txt`, "utf8")).map((entry) => entry.name)
    expect(names).toEqual(names.toSorted((a, b) => a.toLowerCase().localeCompare(b.toLowerCase())))
  })
})
