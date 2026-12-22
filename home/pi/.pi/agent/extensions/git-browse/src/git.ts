import { resolve } from "node:path";
import { runBrowseProcess, type RunBrowseProcess } from "./browse-process.ts";
import { BrowseReadError, type BrowseReadOperation, type BrowseRepo } from "./browse-repo.ts";
import { parseBrowseRemote, sshBrowseRemoteUrl } from "./remote-url.ts";

const remoteRef = (remote: string, branch = "") => `refs/remotes/${remote}/${branch}`;
const headsPrefix = "refs/heads/";

/** Creates read-only Git queries scoped to Pi's working directory. */
export function createBrowseGit(run: RunBrowseProcess, cwd: string): BrowseRepo {
  async function query(
    operation: BrowseReadOperation, args: string[], directory = cwd, absentCode?: number,
  ): Promise<string | BrowseReadError | undefined> {
    const result = await runBrowseProcess(run, "git", args, directory);
    if (result.kind === "unavailable") return new BrowseReadError(operation, "git-unavailable");
    if (result.kind === "exited") {
      if (result.code === 0) return result.stdout;
      if (result.code === absentCode) return undefined;
      if (operation === "working tree" && result.code === 128) {
        return new BrowseReadError(operation, "not-a-working-tree");
      }
    }
    return new BrowseReadError(operation, "query-failed");
  }

  async function line(operation: BrowseReadOperation, args: string[], absentCode?: number) {
    const value = await query(operation, args, cwd, absentCode);
    return typeof value === "string" ? value.replace(/\r?\n$/, "") : value;
  }

  async function cachedBranch(remote: string, name: string) {
    const ref = remoteRef(remote, name);
    const found = await line("cached branch", ["show-ref", "--verify", "--quiet", "--", ref], 1);
    return typeof found === "string" ? { name, ref } : found;
  }

  async function config(key: string) {
    return line("remotes", ["config", "--get", key], 1);
  }

  return {
    async scope() {
      const root = await line("working tree", ["rev-parse", "--show-toplevel"]);
      if (root instanceof BrowseReadError) return root;
      if (!root) return new BrowseReadError("working tree", "not-a-working-tree");
      const prefix = await line("working tree", ["rev-parse", "--show-prefix"]);
      if (prefix instanceof BrowseReadError) return prefix;
      return { root, cwd: resolve(root, prefix ?? ".") };
    },
    async remotes() {
      const [names, head, pushDefault] = await Promise.all([
        line("remotes", ["remote"]), line("remotes", ["symbolic-ref", "--quiet", "HEAD"], 1),
        config("remote.pushDefault"),
      ]);
      if (names instanceof BrowseReadError) return names;
      if (head instanceof BrowseReadError) return head;
      if (pushDefault instanceof BrowseReadError) return pushDefault;
      const remotes = names ? names.split("\n") : [];
      if (!head?.startsWith(headsPrefix) || !remotes.length) {
        return { names: remotes, pushDefault, pushRemote: undefined, current: undefined };
      }
      const name = head.slice(headsPrefix.length);
      const [pushRemote, remote, merge] = await Promise.all([
        config(`branch.${name}.pushRemote`), config(`branch.${name}.remote`), config(`branch.${name}.merge`),
      ]);
      if (pushRemote instanceof BrowseReadError) return pushRemote;
      if (remote instanceof BrowseReadError) return remote;
      if (merge instanceof BrowseReadError) return merge;
      const upstream = remote ? { remote, branch: merge?.startsWith(headsPrefix) ? merge.slice(headsPrefix.length) : name } : undefined;
      return { names: remotes, pushDefault, pushRemote, current: { name, ...(upstream ? { upstream } : {}) } };
    },
    async remoteUrl(remote) {
      // Browse the fetch URL: its cached refs are the ones we can check locally.
      const raw = await line("remote URL", ["remote", "get-url", "--", remote]);
      if (raw instanceof BrowseReadError) return raw;
      const parsed = parseBrowseRemote(raw ?? "");
      if (parsed.kind === "web") return parsed.url;
      if (parsed.kind === "unsupported") return { kind: "unsupported-remote", remote };
      const { host, user, path } = parsed;
      const args = ["-G", ...(user ? ["-l", user] : []), "--", host];
      const outcome = await runBrowseProcess(run, "ssh", args, cwd);
      const hostname = outcome.kind === "exited" && outcome.code === 0
        ? /^hostname (\S+)$/m.exec(outcome.stdout)?.[1] : undefined;
      return (hostname && sshBrowseRemoteUrl(hostname, path)) || { kind: "ssh-alias-failed", remote, host };
    },
    cachedBranch,
    async defaultBranch(remote) {
      const head = await line("cached default branch", ["symbolic-ref", "--quiet", remoteRef(remote, "HEAD")], 1);
      if (head instanceof BrowseReadError) return head;
      const prefix = remoteRef(remote);
      if (head?.startsWith(prefix) && head.length > prefix.length) return cachedBranch(remote, head.slice(prefix.length));
      return undefined;
    },
    commit(revision) {
      return line("commit", ["rev-parse", "--verify", "--quiet", "--end-of-options", `${revision}^{commit}`], 1);
    },
    async hasCommit(remote, sha) {
      const refs = await line("commit reachability", ["for-each-ref", `--contains=${sha}`, "--format=%(refname)", "--", remoteRef(remote)]);
      return refs instanceof BrowseReadError ? refs : Boolean(refs);
    },
    async trackedPaths(root) {
      const paths = await query("tracked paths", ["ls-files", "-z"], root);
      return paths instanceof BrowseReadError ? paths : paths?.split("\0").filter(Boolean) ?? [];
    },
    async trackedPathKind(root, path) {
      const entries = await query("tracked paths", ["--literal-pathspecs", "ls-files", "--stage", "-z", "--", path], root);
      if (entries instanceof BrowseReadError) return entries;
      let foundFile = false;
      let foundChild = false;
      for (const entry of entries?.split("\0") ?? []) {
        const tab = entry.indexOf("\t");
        if (tab < 0) continue;
        const name = entry.slice(tab + 1);
        if (name === path) {
          if (entry.startsWith("160000 ")) return "submodule";
          foundFile = true;
        } else if (name.startsWith(path + "/")) {
          foundChild = true;
        }
      }
      return foundFile ? "file" : foundChild ? "directory" : undefined;
    },
    async pathKind(ref, path) {
      const tree = await query("cached tree", ["--literal-pathspecs", "ls-tree", "-z", "--full-tree", ref, "--", path]);
      if (tree instanceof BrowseReadError) return tree;
      const type = /^\d+ (\S+) /.exec(tree ?? "")?.[1];
      if (type === "tree") return "directory";
      if (type === "commit") return "submodule";
      if (type === "blob") return "file";
      return undefined;
    },
  };
}
