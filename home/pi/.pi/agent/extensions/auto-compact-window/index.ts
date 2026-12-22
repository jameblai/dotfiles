import type { ContextUsage, ExtensionAPI } from "@earendil-works/pi-coding-agent";

/**
 * Context size at which large-window models compact, matching Claude Code's
 * `auto` window for 1M models. Models with a window at or below this size keep
 * pi's built-in threshold.
 */
const AUTO_COMPACT_WINDOW_TOKENS = 400_000;

/**
 * Whether the settled session should compact now. Pure so the policy is
 * separate from pi's lifecycle.
 */
function isOverAutoCompactWindow(usage: ContextUsage | undefined): boolean {
  if (usage === undefined || usage.tokens === null) return false;
  return usage.contextWindow > AUTO_COMPACT_WINDOW_TOKENS && usage.tokens > AUTO_COMPACT_WINDOW_TOKENS;
}

/**
 * Compacts sessions on large-window models once context passes
 * AUTO_COMPACT_WINDOW_TOKENS, for every provider and model.
 *
 * Runs only when pi has settled: `ctx.compact()` aborts any active run, so
 * calling it mid-run would cut off the agent. Within one long run, pi's
 * built-in threshold (context window minus `compaction.reserveTokens`) still
 * applies.
 */
export default function autoCompactWindowExtension(pi: ExtensionAPI): void {
  let compacting = false;

  pi.on("agent_settled", (event, ctx) => {
    if (event.aborted || compacting) return;
    if (pi.getSettings().compaction?.enabled === false) return;
    if (!isOverAutoCompactWindow(ctx.getContextUsage())) return;

    compacting = true;
    ctx.compact({
      onComplete: () => {
        compacting = false;
      },
      onError: (error) => {
        compacting = false;
        ctx.ui.notify(`Auto-compact window: compaction failed: ${error.message}`, "error");
      },
    });
  });
}
