import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { homedir } from "node:os";
import { join } from "node:path";
import { createMplRenderTool } from "./mpl-render-tool.ts";

/** Registers mpl_render, which draws matplotlib charts in Catppuccin from codemode scripts. */
export default function mplExtension(pi: ExtensionAPI): void {
  pi.registerTool(createMplRenderTool(join(homedir(), ".pi", "agent", "charts"), () => new Date()));
}
