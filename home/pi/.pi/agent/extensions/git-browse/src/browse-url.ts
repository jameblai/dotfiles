import type { BrowseLines } from "./browse-args.ts";

type BrowseRef = { readonly kind: "branch" | "commit"; readonly name: string };

/** A forge route, with file lines only accepted for file destinations. */
export type BrowseDestination =
  | { readonly kind: "repo" }
  | BrowseRef
  | { readonly kind: "directory"; readonly ref: BrowseRef; readonly path: string }
  | { readonly kind: "file"; readonly ref: BrowseRef; readonly path: string; readonly lines?: BrowseLines };

type ForgeRoutes = {
  readonly host: RegExp;
  readonly commit: (sha: string) => string;
  readonly tree: (ref: BrowseRef) => string;
  readonly path: (ref: BrowseRef, path: string, kind: "file" | "directory") => string;
  readonly lines: (range: BrowseLines) => string;
  readonly rangeFallback?: string;
};

const githubLines = ({ start, end }: BrowseLines) => start === end ? `#L${start}` : `#L${start}-L${end}`;
const bitbucketTree = (ref: BrowseRef) => `/src/${ref.name}`;
const giteaTree = (ref: BrowseRef) => `/src/${ref.kind}/${ref.name}`;

const FORGES: readonly ForgeRoutes[] = [
  {
    host: /(^|\.)github\.com$/,
    commit: sha => `/commit/${sha}`,
    tree: ref => `/tree/${ref.name}`,
    path: (ref, path, kind) => `/${kind === "file" ? "blob" : "tree"}/${ref.name}/${path}`,
    lines: githubLines,
  },
  {
    host: /(^|[.-])gitlab([.-]|$)/,
    commit: sha => `/-/commit/${sha}`,
    tree: ref => `/-/tree/${ref.name}`,
    path: (ref, path, kind) => `/-/${kind === "file" ? "blob" : "tree"}/${ref.name}/${path}`,
    lines: ({ start, end }) => start === end ? `#L${start}` : `#L${start}-${end}`,
  },
  {
    host: /(^|\.)bitbucket\.org$/,
    commit: sha => `/commits/${sha}`,
    tree: bitbucketTree,
    path: (ref, path) => `${bitbucketTree(ref)}/${path}`,
    lines: ({ start, end }) => start === end ? `#lines-${start}` : `#lines-${start}:${end}`,
  },
  {
    host: /^git\.sr\.ht$/,
    commit: sha => `/commit/${sha}`,
    tree: ref => `/tree/${ref.name}`,
    path: (ref, path) => `/tree/${ref.name}/item/${path}`,
    lines: ({ start }) => `#L${start}`,
    rangeFallback: "SourceHut only links the first line of the range",
  },
  {
    host: /^(?:git\.blair\.nz|codeberg\.org)$|(^|[.-])(?:gitea|forgejo)([.-]|$)/,
    commit: sha => `/commit/${sha}`,
    tree: giteaTree,
    path: (ref, path) => `${giteaTree(ref)}/${path}`,
    lines: ({ start, end }) => start === end ? `#L${start}` : `#L${start}-L${end}`,
  },
];

function encodeBrowsePath(path: string): string {
  return path.split("/").map(encodeURIComponent).join("/");
}

/** Renders a forge URL with a note when an unknown forge or unsupported line range loses detail. */
export function formatBrowseUrl(repo: URL, destination: BrowseDestination): {
  readonly url: string;
  readonly fallback?: string;
} {
  const base = repo.href.replace(/\/$/, "");
  if (destination.kind === "repo") return { url: base };
  const forge = FORGES.find(entry => entry.host.test(repo.hostname));
  if (!forge) return { url: base, fallback: `Unknown forge ${repo.hostname}; opened the repo home` };

  if ("ref" in destination) {
    const ref = { ...destination.ref, name: encodeBrowsePath(destination.ref.name) };
    const suffix = forge.path(ref, encodeBrowsePath(destination.path), destination.kind);
    const lines = destination.kind === "file" && destination.lines;
    const fallback = lines && lines.start !== lines.end ? forge.rangeFallback : undefined;
    return {
      url: base + suffix + (lines ? forge.lines(lines) : ""),
      ...(fallback ? { fallback } : {}),
    };
  }
  return {
    url: base + (destination.kind === "commit"
      ? forge.commit(destination.name)
      : forge.tree({ ...destination, name: encodeBrowsePath(destination.name) })),
  };
}
