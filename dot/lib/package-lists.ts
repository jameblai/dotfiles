import { Option } from "effect"

/** One package in the Brewfile, debian.txt or fedora.txt. */
export type PackageEntry =
  | { readonly kind: "tap" | "formula" | "cask" | "plain"; readonly name: string }
  /** Mac App Store app. */
  | { readonly kind: "app"; readonly name: string; readonly id: string }

/** How a package list is written. */
export type PackageListFormat = "brewfile" | "plain"

const brewfileKinds = { tap: "tap", brew: "formula", cask: "cask" } as const
const brewfileWords = { tap: "tap", formula: "brew", cask: "cask" } as const

const parseBrewfileLine = (line: string): Option.Option<PackageEntry> => {
  const simple = /^\s*(tap|brew|cask)\s+"([^"]+)"/u.exec(line)
  const word = simple?.[1]
  const name = simple?.[2]
  if ((word === "tap" || word === "brew" || word === "cask") && name !== undefined) {
    return Option.some({ kind: brewfileKinds[word], name })
  }
  const app = /^\s*mas\s+"([^"]+)",\s*id:\s*(\d+)/u.exec(line)
  return app?.[1] !== undefined && app[2] !== undefined
    ? Option.some({ kind: "app", name: app[1], id: app[2] })
    : Option.none()
}

const parsePlainLine = (line: string): Option.Option<PackageEntry> => {
  const name = line.replace(/#.*/u, "").trim()
  return name === "" ? Option.none() : Option.some({ kind: "plain", name })
}

const parseLine = (format: PackageListFormat, line: string) =>
  format === "brewfile" ? parseBrewfileLine(line) : parsePlainLine(line)

const formatLine = (entry: PackageEntry): string => {
  switch (entry.kind) {
    case "plain":
      return entry.name
    case "app":
      return `mas "${entry.name}", id: ${entry.id}`
    case "tap":
    case "formula":
    case "cask":
      return `${brewfileWords[entry.kind]} "${entry.name}"`
  }
}

// Entries are sorted without their tap: "anomalyco/tap/hex" is under h.
const sortKey = (name: string) => (name.split("/").at(-1) ?? name).toLowerCase()

/** Parses the packages in a list, in the order they are written. */
export const parsePackageList = (format: PackageListFormat, text: string): ReadonlyArray<PackageEntry> =>
  text.split("\n").flatMap((line) => Option.toArray(parseLine(format, line)))

/** Returns the entry with a name, with or without its tap. */
export const findPackage = (entries: ReadonlyArray<PackageEntry>, name: string): Option.Option<PackageEntry> =>
  Option.fromNullishOr(
    entries.find((entry) => entry.name === name) ?? entries.find((entry) => sortKey(entry.name) === name.toLowerCase())
  )

/**
 * Returns a list's text with an entry added in alphabetical order among entries of its kind.
 *
 * **Details**
 *
 * Every other line, comments included, stays as it is.
 */
export const addPackage = (format: PackageListFormat, text: string, entry: PackageEntry): string => {
  const lines = text.replace(/\n+$/u, "").split("\n")
  const sameKind = lines.flatMap((line, index) => {
    const parsed = parseLine(format, line)
    return Option.isSome(parsed) && parsed.value.kind === entry.kind ? [{ index, name: parsed.value.name }] : []
  })
  const next = sameKind.find(({ name }) => sortKey(name) > sortKey(entry.name))
  const last = sameKind.at(-1)
  const added = formatLine(entry)
  if (next !== undefined) return `${lines.toSpliced(next.index, 0, added).join("\n")}\n`
  if (last !== undefined) return `${lines.toSpliced(last.index + 1, 0, added).join("\n")}\n`
  return `${[...lines, ...(format === "brewfile" ? [""] : []), added].join("\n")}\n`
}

/** Returns a list's text without an entry. */
export const removePackage = (format: PackageListFormat, text: string, entry: PackageEntry): string =>
  text.split("\n").filter((line) => {
    const parsed = parseLine(format, line)
    return Option.isNone(parsed) || parsed.value.kind !== entry.kind || parsed.value.name !== entry.name
  }).join("\n")
