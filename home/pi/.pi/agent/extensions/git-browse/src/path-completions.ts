import { isAbsolute, relative, resolve, sep } from "node:path";

/** Resolves a cwd-relative path or returns undefined when it escapes the repository. */
export function resolveBrowsePath(root: string, cwd: string, path: string): string | undefined {
  if (isAbsolute(path) || path.includes("\0")) return undefined;
  const repoPath = relative(root, resolve(cwd, path));
  if (isAbsolute(repoPath) || repoPath === ".." || repoPath.startsWith(`..${sep}`)) return undefined;
  return repoPath.split(sep).join("/");
}

/** Completes only the next path segment, retaining the user's cwd-relative prefix. */
export function completeBrowsePaths(
  root: string,
  cwd: string,
  input: string,
  trackedPaths: readonly string[],
): { readonly value: string; readonly label: string }[] {
  const slash = input.lastIndexOf("/") + 1;
  const directory = input.slice(0, slash);
  const query = input.slice(slash);
  const parent = resolveBrowsePath(root, cwd, directory || ".");
  const candidates = new Map<string, string>();
  if (!directory && "repo".startsWith(query)) candidates.set("repo", "repo (repo home)");
  if (parent === undefined || /[\x00-\x1f\x7f]/.test(query)) return [];
  const prefix = parent ? parent + "/" : "";
  for (const path of trackedPaths) {
    if (!path.startsWith(prefix) || /[\x00-\x1f\x7f]/.test(path)) continue;
    const rest = path.slice(prefix.length);
    if (!rest.startsWith(query)) continue;
    const nextSlash = rest.indexOf("/");
    const label = nextSlash < 0 ? rest : rest.slice(0, nextSlash + 1);
    const value = directory + (label === "repo" && !directory ? "./" : "") + label;
    candidates.set(value, label);
  }
  return Array.from(candidates, ([value, label]) => ({ value, label })).slice(0, 100);
}
