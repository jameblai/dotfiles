import { isToolCallEventType, type ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { findGitHookBypass } from "./git-hook-bypass.ts";

/**
 * Registers guards for the git commands an agent runs: git never waits on an editor, and git
 * hooks can't be skipped.
 *
 * **Gotchas**
 *
 * Catches habits, not a determined agent: scripts, aliases and `bash -c` strings are not inspected.
 * Commands the user runs with `!` can still skip hooks.
 */
export default function gitGuardExtension(pi: ExtensionAPI): void {
  // Commands inherit pi's environment, so this also covers scripts that call git. `true` accepts
  // the prepared message or rebase plan unchanged. GIT_SEQUENCE_EDITOR stays unset because it would
  // override an agent's own `git -c sequence.editor=...`.
  process.env["GIT_EDITOR"] = "true";

  pi.on("tool_call", (event) => {
    if (!isToolCallEventType("bash", event)) return undefined;
    const bypass = findGitHookBypass(event.input.command);
    if (bypass === undefined) return undefined;
    return {
      block: true,
      reason:
        `Git command blocked because ${bypass} skips this repository's hooks. Run it without ` +
        `${bypass} and fix what the hook reports, or ask the user if the hook itself is broken.`,
    };
  });
}
