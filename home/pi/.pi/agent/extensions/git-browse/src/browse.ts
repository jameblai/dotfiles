import type { BrowseArgs } from "./browse-args.ts";
import { BrowseReadError, type BrowseRemoteError, type BrowseRepo } from "./browse-repo.ts";
import { resolveBrowseTargetPath } from "./browse-target-path.ts";
import { formatBrowseUrl, type BrowseDestination } from "./browse-url.ts";

type BrowseOutcome =
  | {
      readonly kind: "url";
      readonly url: string;
      readonly fallbacks: readonly string[];
    }
  | { readonly kind: "no-remotes" | "target-not-found" | "line-target-not-file" | "submodule-path" | "cancelled" }
  | BrowseReadError
  | BrowseRemoteError;

/**
 * Resolves a repo, branch, tracked path, or commit using cached Git remote-tracking refs.
 *
 * @returns A URL with fallback notes, cancellation, or a tagged failure when Git
 * cannot read the repo, the remote has no web URL, or the target cannot be linked.
 */
export async function resolveBrowseUrl(
  git: BrowseRepo,
  args: BrowseArgs,
  selectRemote: (remotes: readonly string[]) => Promise<string | undefined>,
): Promise<BrowseOutcome> {
  const scope = await git.scope();
  if (scope instanceof BrowseReadError) return scope;

  const remotes = await git.remotes();
  if (remotes instanceof BrowseReadError) return remotes;

  const { names, pushRemote, pushDefault, current } = remotes;
  if (!names.length) return { kind: "no-remotes" };

  const preferred = [
    pushRemote,
    pushDefault,
    current?.upstream?.remote,
    "origin",
  ].find(name => name !== undefined && names.includes(name));

  const remote = preferred ?? (names.length === 1 ? names[0] : await selectRemote(names));
  if (!remote || !names.includes(remote)) return { kind: "cancelled" };

  const repo = await git.remoteUrl(remote);
  if (!(repo instanceof URL)) return repo;

  const finish = (
    destination: BrowseDestination,
    fallbacks: readonly string[] = [],
  ): BrowseOutcome => {
    const formatted = formatBrowseUrl(repo, destination);

    return {
      kind: "url",
      url: formatted.url,
      fallbacks: formatted.fallback ? [...fallbacks, formatted.fallback] : fallbacks,
    };
  };

  const openCommit = async (revision: string): Promise<BrowseOutcome> => {
    const sha = await git.commit(revision);
    if (sha instanceof BrowseReadError) return sha;
    if (!sha) return { kind: "target-not-found" };

    const known = await git.hasCommit(remote, sha);
    if (known instanceof BrowseReadError) return known;

    const fallbacks = known
      ? []
      : [`Commit is not reachable from cached refs for ${remote}; the page may 404`];


    return finish({ kind: "commit", name: sha }, fallbacks);
  };

  if (args.kind === "repo") return finish({ kind: "repo" });

  const remoteBranch = current?.upstream?.remote === remote
    ? current.upstream.branch
    : current?.name;

  if (args.kind === "current") {
    if (!remoteBranch) return openCommit("HEAD");

    const cached = await git.cachedBranch(remote, remoteBranch);
    if (cached instanceof BrowseReadError) return cached;
    if (cached) return finish({ kind: "branch", name: cached.name });

    return finish({ kind: "repo" }, [
      `Branch ${remoteBranch} is missing from cached refs for ${remote}; using the repo home`,
    ]);
  }

  const target = await resolveBrowseTargetPath(git, scope, args, {
    name: remote,
    branch: remoteBranch,
  });

  switch (target.kind) {
    case "destination":
      return finish(target.destination, target.fallbacks);
    case "not-tracked":
      return openCommit(args.value);
    default:
      return target;
  }
}
