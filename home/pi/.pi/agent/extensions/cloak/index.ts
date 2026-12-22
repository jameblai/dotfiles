import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { cloakToolResult } from "./cloak-tool-result.ts";
import { CLOAK_MARKER_PREFIX } from "./cloak.ts";

/** Registers best-effort secret masking for tool output, not a security boundary. */
export default function cloakExtension(pi: ExtensionAPI): void {
  pi.on("tool_result", cloakToolResult);

  // Writing a marker back to disk would replace the real secret with it.
  pi.on("tool_call", async (event) => {
    if (!JSON.stringify(event.input ?? {}).includes(CLOAK_MARKER_PREFIX)) return undefined;
    return {
      block: true,
      reason:
        `Blocked: the input contains a ${CLOAK_MARKER_PREFIX}…] marker. That text is a placeholder ` +
        "the cloak extension put in place of a secret; the real value is still on disk. Edit around " +
        "the secret without quoting the marker, or ask the user to change the value.",
    };
  });
}
