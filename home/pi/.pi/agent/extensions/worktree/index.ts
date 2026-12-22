import { homedir } from "node:os";
import { basename, join } from "node:path";
import type { ExtensionAPI, ExtensionCommandContext } from "@earendil-works/pi-coding-agent";
import { showWorktreeScreen } from "./worktree-screen.ts";
import { type CreateWorktreeInput, WtCli } from "./wt-cli.ts";
import { type BranchCleanup, type BranchOutcome, casesHandled, describeCheckout, type Worktree } from "./worktree.ts";

const STATUS_KEY = "worktree";

/** Registers the interactive worktree manager command. */
export default function worktreeExtension(pi: ExtensionAPI): void {
  const wt = new WtCli(pi, join(homedir(), ".agents", "skills", "worktrees", "scripts", "wt"));

  pi.registerCommand("worktree", {
    description: "List, create, fetch, and remove Git worktrees in a .bare root",
    handler: async (_args, ctx) => {
      if (ctx.mode !== "tui") {
        ctx.ui.notify("/worktree needs pi's interactive mode; use the wt CLI instead", "error");
        return;
      }
      await runManager(ctx, wt);
    },
  });
}

async function runManager(ctx: ExtensionCommandContext, wt: WtCli): Promise<void> {
  const root = await wt.root(ctx.cwd);
  if (root._tag === "err") {
    ctx.ui.notify(root.error.message, "error");
    return;
  }
  const rootName = basename(root.value);

  while (true) {
    const worktrees = await wt.list(ctx.cwd);
    if (worktrees._tag === "err") {
      ctx.ui.notify(worktrees.error.message, "error");
      return;
    }

    const action = await showWorktreeScreen(ctx, rootName, worktrees.value);
    switch (action._tag) {
      case "close":
        return;
      case "refresh":
        break;
      case "fetch":
        await withStatus(ctx, "fetching", async () => {
          const result = await wt.fetch(ctx.cwd);
          if (result._tag === "err") ctx.ui.notify(result.error.message, "error");
          else ctx.ui.notify(`Fetched origin for ${rootName}`, "info");
        });
        break;
      case "create":
        await createWorktree(ctx, wt, root.value);
        break;
      case "remove":
        await removeWorktree(ctx, wt, action.worktree);
        break;
      default:
        casesHandled(action);
    }
  }
}

async function createWorktree(ctx: ExtensionCommandContext, wt: WtCli, root: string): Promise<void> {
  const branch = (await ctx.ui.input("New worktree: branch", "feat/topic"))?.trim();
  if (!branch) return;
  const dir = await ctx.ui.input("Folder", "blank: branch with / turned into -");
  if (dir === undefined) return;
  const base = await ctx.ui.input("Base for a new branch", "blank: origin/HEAD");
  if (base === undefined) return;

  const input: CreateWorktreeInput = {
    branch,
    ...(dir.trim() === "" ? {} : { dir: dir.trim() }),
    ...(base.trim() === "" ? {} : { base: base.trim() }),
  };

  await withStatus(ctx, "creating", async () => {
    const result = await wt.create(ctx.cwd, input);
    if (result._tag === "err") {
      ctx.ui.notify(result.error.message, "error");
      return;
    }
    const created = result.value;
    const lines = [`${created.created ? "Created" : "Already exists:"} ${created.path}`];
    if (created.behind !== null && created.behind > 0) {
      lines.push(`${created.branch} is ${created.behind} commit(s) behind its remote`);
    }
    if (created.setup === "failed") {
      lines.push(`Worktree setup failed; the checkout was kept. Inspect ${join(root, ".worktree", "setup")} and rerun it with ${created.path} as the working directory.`);
    }
    ctx.ui.notify(lines.join("\n"), created.setup === "failed" ? "warning" : "info");
  });
}

async function removeWorktree(ctx: ExtensionCommandContext, wt: WtCli, worktree: Worktree): Promise<void> {
  const keepOnly = "Remove worktree, keep branch";
  const deleteMerged = "Remove worktree and branch if merged";
  const choices = worktree.checkout._tag === "branch" ? [deleteMerged, keepOnly, "Cancel"] : [keepOnly, "Cancel"];
  const choice = await ctx.ui.select(`Remove ${worktree.dir} (${describeCheckout(worktree.checkout)})?`, choices);
  let cleanup: BranchCleanup;
  if (choice === keepOnly) cleanup = "keep-branch";
  else if (choice === deleteMerged) cleanup = "delete-merged-branch";
  else return;

  await withStatus(ctx, "removing", async () => {
    const result = await wt.remove(ctx.cwd, worktree.dir, cleanup);
    if (result._tag === "err") {
      ctx.ui.notify(result.error.message, "error");
      return;
    }
    const branch = describeBranchOutcome(result.value.branch);
    ctx.ui.notify(`Removed ${result.value.path}${branch.text}`, branch.level);
  });
}

function describeBranchOutcome(outcome: BranchOutcome): { readonly text: string; readonly level: "info" | "warning" } {
  switch (outcome._tag) {
    case "kept":
      return { text: "", level: "info" };
    case "deleted":
      return { text: `\nDeleted branch ${outcome.branch}`, level: "info" };
    case "retained":
      return { text: `\nGit could not delete branch ${outcome.branch}. Check the branch before deleting it manually.`, level: "warning" };
    default:
      return casesHandled(outcome);
  }
}

async function withStatus(ctx: ExtensionCommandContext, label: string, work: () => Promise<void>): Promise<void> {
  ctx.ui.setStatus(STATUS_KEY, ctx.ui.theme.fg("accent", `worktree: ${label}…`));
  try {
    await work();
  } finally {
    ctx.ui.setStatus(STATUS_KEY, undefined);
  }
}
