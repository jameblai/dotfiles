/** A positive, inclusive file line range. */
export type BrowseLines = { readonly start: number; readonly end: number };

/** A branch, repo home, or a target that can be a path or a Git revision. */
export type BrowseArgs =
  | { readonly kind: "current" }
  | { readonly kind: "repo" }
  | { readonly kind: "target"; readonly value: string; readonly lines?: BrowseLines };

/**
 * Parses the entire command argument; spaces inside paths do not require quoting.
 *
 * @returns Parsed arguments, or `invalid-lines` if the range is not positive and ascending.
 */
export function parseBrowseArgs(input: string): { args: BrowseArgs } | { error: "invalid-lines" } {
  const value = input.trim();
  if (!value) return { args: { kind: "current" } };
  if (value === "repo") return { args: { kind: "repo" } };

  const [, path, first, last = first] = /^(.+?):(\d+)(?:-(\d+))?$/.exec(value) ?? [];
  if (!path) return { args: { kind: "target", value } };
  const start = Number(first);
  const end = Number(last);
  if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start < 1 || end < start) {
    return { error: "invalid-lines" };
  }
  return { args: { kind: "target", value: path, lines: { start, end } } };
}
