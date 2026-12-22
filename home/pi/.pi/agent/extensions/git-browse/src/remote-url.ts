/** Parsed forge base URL, or a dotless SSH host that needs local alias resolution. */
export type BrowseRemoteUrl =
  | { readonly kind: "web"; readonly url: URL }
  | { readonly kind: "ssh"; readonly host: string; readonly user: string; readonly path: string }
  | { readonly kind: "unsupported" };

/**
 * Parses a Git clone URL without retaining HTTP credentials or the clone-only .git suffix.
 *
 * @returns A web URL, an SSH host to resolve locally, or `unsupported` for a malformed or non-web remote.
 */
export function parseBrowseRemote(input: string): BrowseRemoteUrl {
  try {
    if (/^https?:\/\//i.test(input)) {
      const url = new URL(input);
      url.username = "";
      url.password = "";
      url.hash = "";
      url.search = "";
      url.pathname = repoPath(url.pathname);
      return url.pathname === "/" ? { kind: "unsupported" } : { kind: "web", url };
    }

    if (/^ssh:\/\//i.test(input)) {
      const url = new URL(input);
      return parseSshRemote(url.hostname, decodeURIComponent(url.username), url.pathname);
    }

    // Snacks accepts both SCP's colon separator and git@host/owner/repo.
    const ssh = /^(?:([\w.+-]+)@)?(\[[\da-f:]+\]|[\w.-]+):(.+)$/i.exec(input)
      ?? /^(git)@([\w.-]+)\/(.+)$/i.exec(input);
    const [, user = "", host, path] = ssh ?? [];
    if (host && path && !path.startsWith("//") && !path.startsWith(":")) {
      return parseSshRemote(host, user, path.split("/").map(encodeURIComponent).join("/"));
    }
  } catch {
    // Git also accepts local filesystem paths and transports without a forge URL.
  }
  return { kind: "unsupported" };
}

/**
 * Converts an SSH remote to HTTPS without carrying over SSH credentials or port.
 *
 * @returns The web URL, or undefined if the host or repo path cannot form a web URL.
 */
export function sshBrowseRemoteUrl(host: string, path: string): URL | undefined {
  if (!/^(?:[a-z\d][a-z\d.-]*|\[[\da-f:]+\])$/i.test(host)) return undefined;
  const pathname = repoPath(path);
  if (!pathname) return undefined;
  try {
    const azure = host.toLowerCase() === "ssh.dev.azure.com"
      ? /^v3\/([^/]+)\/([^/]+)\/([^/]+)$/.exec(pathname) : null;
    const url = new URL(azure ? "https://dev.azure.com" : `https://${host}`);
    url.pathname = azure ? `${azure[1]}/${azure[2]}/_git/${azure[3]}` : pathname;
    return url.pathname === "/" ? undefined : url;
  } catch {
    return undefined;
  }
}

function parseSshRemote(host: string, user: string, path: string): BrowseRemoteUrl {
  if (/^[a-z\d][\w-]*$/i.test(host) && repoPath(path)) return { kind: "ssh", host, user, path };
  const url = sshBrowseRemoteUrl(host, path);
  return url ? { kind: "web", url } : { kind: "unsupported" };
}

function repoPath(path: string): string {
  return path.replace(/^\/+|\/+$/g, "").replace(/\.git$/, "");
}
