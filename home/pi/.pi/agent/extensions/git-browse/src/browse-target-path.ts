import type { BrowseArgs } from "./browse-args.ts";
import { BrowseReadError, type BrowseRepo, type BrowseScope } from "./browse-repo.ts";
import type { BrowseDestination } from "./browse-url.ts";
import { resolveBrowsePath } from "./path-completions.ts";

type BrowsePathOutcome =
  | {
      readonly kind: "destination";
      readonly destination: BrowseDestination;
      readonly fallbacks: readonly string[];
    }
  | { readonly kind: "not-tracked" }
  | { readonly kind: "line-target-not-file" }
  | { readonly kind: "submodule-path" }
  | BrowseReadError;

/**
 * Resolves a tracked path against the selected remote's cached branch,
 * detached commit, or default branch.
 *
 * @returns A destination with fallback notes, `not-tracked` when revision lookup
 * can continue, `line-target-not-file` for invalid line-link targets,
 * `submodule-path` for a gitlink without a line range, or
 * `BrowseReadError` when Git cannot read the checkout.
 */
export async function resolveBrowseTargetPath(
  git: BrowseRepo,
  scope: BrowseScope,
  args: Extract<BrowseArgs, { kind: "target" }>,
  remote: { readonly name: string; readonly branch: string | undefined },
): Promise<BrowsePathOutcome> {
  const path = resolveBrowsePath(scope.root, scope.cwd, args.value);
  const { lines } = args;
  if (path === undefined) {
    return lines ? { kind: "line-target-not-file" } : { kind: "not-tracked" };
  }

  const tracked = path ? await git.trackedPathKind(scope.root, path) : "directory";
  if (tracked instanceof BrowseReadError) return tracked;
  if (tracked === "submodule") return { kind: lines ? "line-target-not-file" : "submodule-path" };
  const pathKind = tracked === "file" && args.value.endsWith("/") ? undefined : tracked;
  if (lines && pathKind !== "file") return { kind: "line-target-not-file" };
  if (!pathKind) return { kind: "not-tracked" };

  const fallbacks: string[] = [];
  const cached = remote.branch
    ? await git.cachedBranch(remote.name, remote.branch)
    : undefined;
  if (cached instanceof BrowseReadError) return cached;

  const head = remote.branch === undefined ? await git.commit("HEAD") : undefined;
  if (head instanceof BrowseReadError) return head;

  const cachedHead = head ? await git.hasCommit(remote.name, head) : false;
  if (cachedHead instanceof BrowseReadError) return cachedHead;

  let target: {
    readonly kind: "branch" | "commit";
    readonly name: string;
    readonly ref: string;
  };

  if (cached) {
    target = { kind: "branch", ...cached };
  } else if (head && cachedHead) {
    target = { kind: "commit", name: head, ref: head };
  } else {
    const missing = remote.branch ? `Branch ${remote.branch}` : "Detached HEAD";
    const defaultBranch = await git.defaultBranch(remote.name);
    if (defaultBranch instanceof BrowseReadError) return defaultBranch;

    if (!defaultBranch) {
      fallbacks.push(
        `${missing} is missing from cached refs for ${remote.name}`,
        "No cached remote default branch; using the repo home",
      );
      return { kind: "destination", destination: { kind: "repo" }, fallbacks };
    }

    fallbacks.push(
      `${missing} is missing from cached refs for ${remote.name}; used default branch ${defaultBranch.name}`,
    );
    target = { kind: "branch", ...defaultBranch };
  }

  if (!path) {
    return {
      kind: "destination",
      destination: { kind: target.kind, name: target.name },
      fallbacks,
    };
  }

  const remotePathKind = await git.pathKind(target.ref, path);
  if (remotePathKind instanceof BrowseReadError) return remotePathKind;
  if (remotePathKind === "submodule") return { kind: lines ? "line-target-not-file" : "submodule-path" };

  if (!remotePathKind) {
    fallbacks.push(`Path is missing from cached ${target.name}; the page may 404`);
  } else if (remotePathKind !== pathKind) {
    fallbacks.push(`Path is a ${remotePathKind} on cached ${target.name}; used its remote type`);

    if (lines && remotePathKind === "directory") {
      fallbacks.push("Dropped the line range because the remote path is a directory");
    }
  }

  const destination: BrowseDestination = (remotePathKind ?? pathKind) === "directory"
    ? { kind: "directory", ref: target, path }
    : { kind: "file", ref: target, path, ...(lines ? { lines } : {}) };
  return { kind: "destination", destination, fallbacks };
}
