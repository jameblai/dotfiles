import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { basename, isAbsolute, resolve, sep } from "node:path";
import { saveMarkdownFile } from "./save-markdown-file.ts";

/** Registers /save-md to export the last assistant message on the active branch. */
export default function saveMarkdownExtension(pi: ExtensionAPI): void {
  pi.registerCommand("save-md", {
    description: "Save the last assistant message as Markdown: /save-md <relative path>",
    handler: async (args, ctx) => {
      const filename = args.trim();
      const name = basename(filename);
      if (!filename || isAbsolute(filename) || filename.endsWith(sep) || name === "." || name === "..") {
        ctx.ui.notify("Save Markdown: a relative file path is required. Use /save-md notes (.md is optional).", "warning");
        return;
      }

      const assistantMessage = ctx.sessionManager.getBranch()
        .map((entry) => entry.type === "message" ? entry.message : undefined)
        .findLast((message) => message?.role === "assistant");
      if (!assistantMessage) {
        ctx.ui.notify("Save Markdown: no assistant message on the active branch. Get an assistant reply first.", "warning");
        return;
      }

      const markdown = assistantMessage.content
        .filter((block) => block.type === "text")
        .map((block) => block.text)
        .join("\n\n");
      if (!markdown.trim()) {
        ctx.ui.notify("Save Markdown: the last assistant message has no text. Get a reply with text first.", "warning");
        return;
      }

      const path = resolve(ctx.cwd, filename.toLowerCase().endsWith(".md") ? filename : `${filename}.md`);
      const outcome = await saveMarkdownFile(path, markdown);
      switch (outcome._tag) {
        case "file-exists":
          ctx.ui.notify(`Save Markdown: ${path} already exists. Choose a different filename.`, "error");
          return;
        case "parent-unavailable":
          ctx.ui.notify(`Save Markdown: the parent directory for ${path} is unavailable. Choose a path in an existing directory.`, "error");
          return;
        case "permission-denied":
          ctx.ui.notify(`Save Markdown: permission denied for ${path}. Choose a writable destination.`, "error");
          return;
        case "write-failed":
          ctx.ui.notify(`Save Markdown: could not complete the write to ${path}. Check for a partial file before retrying.`, "error");
          return;
        case "saved":
          pi.sendMessage({
            customType: "save-md",
            content: `Saved the last assistant message to ${path}`,
            display: true,
          }, { deliverAs: "nextTurn" });
          ctx.ui.notify(`Saved Markdown: ${path}`, "info");
      }
    },
  });
}
