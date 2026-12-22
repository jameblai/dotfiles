/** Git working-tree coordinates for resolving paths relative to the Pi session. */
export type BrowseScope = { readonly root: string; readonly cwd: string };

/** Remote selection inputs in Git push and upstream precedence order. */
export type BrowseRemotes = {
  readonly names: readonly string[];
  readonly pushRemote: string | undefined;
  readonly pushDefault: string | undefined;
  readonly current: { readonly name: string; readonly upstream?: { readonly remote: string; readonly branch: string } } | undefined;
};

/** A named branch on a remote and the local ref used to inspect its tree. */
export type CachedBrowseBranch = { readonly name: string; readonly ref: string };

/** Git operations whose failure the browse command can report without printing process output. */
export type BrowseReadOperation = "working tree" | "remotes" | "remote URL" | "cached branch"
  | "cached default branch" | "commit" | "commit reachability" | "tracked paths" | "cached tree";

/** A failed Git query, distinct from a successful lookup that finds no match. */
export class BrowseReadError extends Error {
  /** Stable tag for Git lookup failures. */
  readonly kind = "git-read-failed" as const;

  /** Repository information the query tried to read. */
  readonly operation: BrowseReadOperation;
  /** Safe failure classification without command arguments or stderr. */
  readonly reason: "git-unavailable" | "not-a-working-tree" | "query-failed";

  constructor(operation: BrowseReadOperation, reason: BrowseReadError["reason"]) {
    super(`Git read failed: ${operation} (${reason})`);
    this.operation = operation;
    this.reason = reason;
  }
}

/** Failures converting a remote into a web URL, without retaining its clone URL. */
export type BrowseRemoteError =
  | { readonly kind: "unsupported-remote"; readonly remote: string }
  | { readonly kind: "ssh-alias-failed"; readonly remote: string; readonly host: string };

/** Kind of entry recorded in the Git index or a commit tree. */
export type BrowsePathKind = "directory" | "file" | "submodule";

type BrowseRead<T> = Promise<T | BrowseReadError>;

/** Read-only repository port; undefined means an ordinary lookup miss, not a failed process. */
export interface BrowseRepo {
  scope(): BrowseRead<BrowseScope>;
  remotes(): BrowseRead<BrowseRemotes>;
  remoteUrl(remote: string): BrowseRead<URL | BrowseRemoteError>;
  cachedBranch(remote: string, branch: string): BrowseRead<CachedBrowseBranch | undefined>;
  defaultBranch(remote: string): BrowseRead<CachedBrowseBranch | undefined>;
  commit(revision: string): BrowseRead<string | undefined>;
  hasCommit(remote: string, sha: string): BrowseRead<boolean>;
  trackedPaths(root: string): BrowseRead<readonly string[]>;
  trackedPathKind(root: string, path: string): BrowseRead<BrowsePathKind | undefined>;
  pathKind(ref: string, path: string): BrowseRead<BrowsePathKind | undefined>;
}
