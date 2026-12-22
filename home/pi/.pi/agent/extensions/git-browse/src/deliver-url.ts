import { runBrowseProcess, type RunBrowseProcess } from "./browse-process.ts";

type BrowseOpener = "open" | "xdg-open" | "remote-terminal" | "unsupported-platform";

type BrowseDelivery =
  | { readonly kind: "opened" }
  | { readonly kind: "copied"; readonly fallback: string }
  | { readonly kind: "copy-failed"; readonly fallback: string };

/** Parses process configuration into a browser opener or clipboard-only mode. */
export function parseBrowseOpener(platform: NodeJS.Platform, env: NodeJS.ProcessEnv): BrowseOpener {
  if (env.SSH_CONNECTION || env.SSH_CLIENT || env.MOSH_CONNECTION || env.PI_CLIPBOARD_OSC52 === "1") {
    return "remote-terminal";
  }
  return platform === "darwin" ? "open" : platform === "linux" ? "xdg-open" : "unsupported-platform";
}

/**
 * Opens locally or uses Pi's clipboard, which emits OSC 52 for remote terminals.
 *
 * @returns Whether the URL opened or copied, or `copy-failed` when neither delivery route succeeded.
 */
export function createBrowseDelivery(
  opener: BrowseOpener, run: RunBrowseProcess, copy: (url: string) => Promise<void>,
): (url: string, cwd: string) => Promise<BrowseDelivery> {
  return async (url, cwd) => {
    let reason: string;
    if (opener === "remote-terminal") {
      reason = "Remote terminal; skipped the browser opener";
    } else if (opener === "unsupported-platform") {
      reason = "No browser opener for this platform";
    } else {
      const result = await runBrowseProcess(run, opener, [url], cwd);
      if (result.kind === "exited" && result.code === 0) return { kind: "opened" };
      reason = `Browser opener failed: ${opener}`;
    }

    try {
      await copy(url);
      return { kind: "copied", fallback: reason };
    } catch {
      return { kind: "copy-failed", fallback: `${reason}; clipboard unavailable. Copy the URL from this notification.` };
    }
  };
}
