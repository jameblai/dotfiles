import { writeFile } from "node:fs/promises";

type SaveMarkdownFileOutcome =
  | { readonly _tag: "saved" }
  | { readonly _tag: "file-exists" }
  | { readonly _tag: "parent-unavailable" }
  | { readonly _tag: "permission-denied" }
  | { readonly _tag: "write-failed" };

/**
 * Creates a new Markdown file without replacing an existing file or symlink.
 *
 * @returns A saved outcome, or a tagged failure for an existing destination,
 * an unavailable parent directory, denied access, or another write failure.
 */
export async function saveMarkdownFile(path: string, markdown: string): Promise<SaveMarkdownFileOutcome> {
  try {
    // Exclusive creation avoids a check-then-write race.
    await writeFile(path, markdown, { encoding: "utf8", flag: "wx" });
    return { _tag: "saved" };
  } catch (error) {
    const code = error instanceof Error && "code" in error ? error.code : undefined;
    switch (code) {
      case "EEXIST":
        return { _tag: "file-exists" };
      case "ENOENT":
      case "ENOTDIR":
        return { _tag: "parent-unavailable" };
      case "EACCES":
      case "EPERM":
      case "EROFS":
        return { _tag: "permission-denied" };
      default:
        return { _tag: "write-failed" };
    }
  }
}
