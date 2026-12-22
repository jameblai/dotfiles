/** Process runner accepting arguments without shell expansion. */
export type RunBrowseProcess = (
  command: string,
  args: string[],
  options: { cwd: string; timeout: number },
) => Promise<{ code: number; stdout: string; stderr?: string; killed?: boolean }>;

type ProcessOutcome = { readonly kind: "exited"; readonly code: number; readonly stdout: string }
  | { readonly kind: "interrupted" | "unavailable" };

/**
 * Runs a browse process without exposing stderr or raw startup exceptions.
 *
 * @returns The exit result, `interrupted` on timeout or cancellation, or `unavailable` if the process cannot start.
 */
export async function runBrowseProcess(
  run: RunBrowseProcess, command: string, args: string[], cwd: string,
): Promise<ProcessOutcome> {
  try {
    const result = await run(command, args, { cwd, timeout: 5_000 });
    if (result.killed) return { kind: "interrupted" };
    // Pi resolves an ENOENT spawn error with exit code 1 instead of rejecting.
    if (result.code === 1 && result.stdout === "" && result.stderr === `spawn ${command} ENOENT`) {
      return { kind: "unavailable" };
    }
    return { kind: "exited", code: result.code, stdout: result.stdout };
  } catch {
    return { kind: "unavailable" };
  }
}
