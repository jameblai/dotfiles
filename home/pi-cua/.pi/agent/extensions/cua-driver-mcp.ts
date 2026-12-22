import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

/** Registers Cua Driver for native GUI automation on macOS, alongside browse. */
export default function registerCuaDriverMcp(pi: ExtensionAPI) {
  pi.registerMcpServer("computer", {
    command: "~/.local/bin/cua-driver",
    args: ["mcp"],
    description: "Drive native macOS apps and browser chrome; use browse for web pages.",
  });
}
