import { copyToClipboard, type ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { parseBrowseArgs } from "./browse-args.ts";
import { resolveBrowseUrl } from "./browse.ts";
import { BrowseReadError } from "./browse-repo.ts";
import { createBrowseDelivery, parseBrowseOpener } from "./deliver-url.ts";
import { createBrowseGit } from "./git.ts";
import { completeBrowsePaths } from "./path-completions.ts";

function describeBrowseFailure(result: Exclude<Awaited<ReturnType<typeof resolveBrowseUrl>>, { kind: "url" }>): string {
  switch (result.kind) {
    case "git-read-failed":
      switch (result.reason) {
        case "not-a-working-tree": return "Git could not read a working tree. Run Pi from a Git checkout.";
        case "git-unavailable": return "Git could not start. Check that git is on your PATH.";
        case "query-failed": return `Git could not read the ${result.operation}. Check the checkout with git status.`;
      }
    case "no-remotes": return "This repo has no Git remotes. Add a forge remote with git remote add.";
    case "target-not-found": return "No tracked path or Git commit matches the argument. Check the path or revision and try again.";
    case "line-target-not-file": return "Line links require a tracked file. Use a tracked file path followed by :10-20.";
    case "submodule-path": return "This path is a Git submodule, not a file or directory in this repository. Run Git browse from the submodule checkout.";
    case "unsupported-remote": return `Remote ${result.remote} has no supported web or SSH URL. Check it with git remote get-url.`;
    case "ssh-alias-failed": return `SSH alias ${result.host} could not be resolved. Check its HostName with ssh -G ${result.host}.`;
    case "cancelled": return "Remote selection was cancelled.";
  }
}

/** Registers /gitbrowse and completes tracked paths from Pi's current session directory. */
export default function registerGitBrowse(pi: ExtensionAPI): void {
  const deliver = createBrowseDelivery(parseBrowseOpener(process.platform, process.env), pi.exec, copyToClipboard);
  let completionCwd: string | undefined;
  pi.on("session_start", (_event, ctx) => { completionCwd = ctx.cwd; });

  pi.registerCommand("gitbrowse", {
    description: "Open a Git branch, repo, path[:line-range], or commit on its forge",
    getArgumentCompletions: async prefix => {
      if (!completionCwd) return null;
      const git = createBrowseGit(pi.exec, completionCwd);
      const scope = await git.scope();
      if (scope instanceof BrowseReadError) return null;
      const paths = await git.trackedPaths(scope.root);
      if (paths instanceof BrowseReadError) return null;
      const suggestions = completeBrowsePaths(scope.root, scope.cwd, prefix, paths);
      return suggestions.length ? suggestions : null;
    },
    handler: async (input, ctx) => {
      const parsed = parseBrowseArgs(input);
      if ("error" in parsed) {
        ctx.ui.notify("Git browse: invalid line range. Use a positive line number or an ascending range (path:10-20).", "warning");
        return;
      }
      const result = await resolveBrowseUrl(createBrowseGit(pi.exec, ctx.cwd), parsed.args, async remotes => {
        if (!ctx.hasUI) {
          ctx.ui.notify("Git browse: multiple remotes; set remote.pushDefault or a branch upstream", "warning");
          return undefined;
        }
        return ctx.ui.select("Which remote should Git browse open?", [...remotes]);
      });
      if (result.kind === "cancelled") return;
      if (result.kind !== "url") {
        ctx.ui.notify(`Git browse: ${describeBrowseFailure(result)}`, "warning");
        return;
      }

      const delivery = await deliver(result.url, ctx.cwd);
      const action = delivery.kind === "opened" ? "Opened" : delivery.kind === "copied" ? "Copied" : "URL";
      const notes = [...result.fallbacks, ...("fallback" in delivery && delivery.fallback ? [delivery.fallback] : [])];
      ctx.ui.notify(`Git browse: ${action} ${result.url}${notes.length ? "\n" + notes.join("\n") : ""}`,
        delivery.kind === "copy-failed" || result.fallbacks.length ? "warning" : "info");
    },
  });
}
