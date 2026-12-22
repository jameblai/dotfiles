import type { ExtensionCommandContext, Theme } from "@earendil-works/pi-coding-agent";
import { matchesKey, truncateToWidth, visibleWidth } from "@earendil-works/pi-tui";
import { casesHandled, describeCheckout, describeState, type Worktree, type WorktreeState } from "./worktree.ts";

/** Action selected from the interactive worktree list. */
export type WorktreeScreenAction =
  | { readonly _tag: "close" }
  | { readonly _tag: "refresh" }
  | { readonly _tag: "fetch" }
  | { readonly _tag: "create" }
  | { readonly _tag: "remove"; readonly worktree: Worktree };

/** Shows registered worktrees and resolves to the next selected action. */
export function showWorktreeScreen(
  ctx: ExtensionCommandContext,
  rootName: string,
  worktrees: ReadonlyArray<Worktree>,
): Promise<WorktreeScreenAction> {
  const initial = Math.max(0, worktrees.findIndex((worktree) => worktree.isCurrent));

  return ctx.ui.custom<WorktreeScreenAction>(
    (tui, theme, keybindings, done) => {
      let selected = initial;
      let cache: { readonly width: number; readonly lines: Array<string> } | undefined;

      const invalidate = () => {
        cache = undefined;
      };

      return {
        render(width: number): Array<string> {
          if (cache?.width === width) return cache.lines;
          const lines = renderScreen(theme, rootName, worktrees, selected, width);
          cache = { width, lines };
          return lines;
        },
        handleInput(data: string): void {
          const current = worktrees[selected];
          if (keybindings.matches(data, "tui.select.cancel") || matchesKey(data, "q")) {
            done({ _tag: "close" });
          } else if (keybindings.matches(data, "tui.select.up") || matchesKey(data, "k")) {
            if (worktrees.length > 0) selected = (selected - 1 + worktrees.length) % worktrees.length;
          } else if (keybindings.matches(data, "tui.select.down") || matchesKey(data, "j")) {
            if (worktrees.length > 0) selected = (selected + 1) % worktrees.length;
          } else if (matchesKey(data, "n")) {
            done({ _tag: "create" });
          } else if ((matchesKey(data, "d") || matchesKey(data, "x")) && current !== undefined) {
            done({ _tag: "remove", worktree: current });
          } else if (matchesKey(data, "f")) {
            done({ _tag: "fetch" });
          } else if (matchesKey(data, "r")) {
            done({ _tag: "refresh" });
          } else {
            return;
          }
          invalidate();
          tui.requestRender();
        },
        invalidate,
      };
    },
    { blocked: { kind: "question", message: "Worktree manager" } },
  );
}

function renderScreen(
  theme: Theme,
  rootName: string,
  worktrees: ReadonlyArray<Worktree>,
  selected: number,
  width: number,
): Array<string> {
  const lines = [theme.fg("accent", theme.bold(`Worktrees · ${rootName}`)), ""];

  if (worktrees.length === 0) {
    lines.push(theme.fg("muted", "  No worktrees. Press n to create one."));
  } else {
    const dirWidth = Math.max(...worktrees.map((worktree) => visibleWidth(worktree.dir)));
    const branchWidth = Math.max(...worktrees.map((worktree) => visibleWidth(describeCheckout(worktree.checkout))));
    worktrees.forEach((worktree, index) => {
      const cursor = index === selected ? theme.fg("accent", "› ") : "  ";
      const dir = pad(worktree.dir, dirWidth);
      const branch = pad(describeCheckout(worktree.checkout), branchWidth);
      const flags = [worktree.isCurrent ? "current" : "", worktree.isLocked ? "locked" : ""].filter(Boolean).join(", ");
      const row = [
        index === selected ? theme.bold(dir) : dir,
        theme.fg("muted", branch),
        theme.fg(stateColor(worktree.state), describeState(worktree.state)),
        flags === "" ? "" : theme.fg("accent", flags),
      ].join("  ");
      lines.push(cursor + row);
    });
  }

  lines.push("", theme.fg("dim", "↑↓/jk move · n new · d remove · f fetch · r refresh · esc close"));
  return lines.map((line) => truncateToWidth(line, width));
}

function pad(text: string, width: number): string {
  return text + " ".repeat(Math.max(0, width - visibleWidth(text)));
}

function stateColor(state: WorktreeState): "success" | "warning" | "error" | "muted" {
  switch (state._tag) {
    case "clean":
      return "success";
    case "dirty":
      return "warning";
    case "missing":
      return "error";
    case "unavailable":
      return "muted";
    default:
      return casesHandled(state);
  }
}
