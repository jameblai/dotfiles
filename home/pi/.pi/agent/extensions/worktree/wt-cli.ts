import type { ExecResult, ExtensionAPI } from "@earendil-works/pi-coding-agent";
import {
  type BranchCleanup,
  type BranchOutcome,
  type CreatedWorktree,
  err,
  ok,
  type RemovedWorktree,
  type Result,
  type Worktree,
  type WorktreeCheckout,
  type WorktreeState,
} from "./worktree.ts";

type WtSubcommand = "path" | "ls" | "new" | "rm" | "fetch";

const worktreeRecovery: Record<WtSubcommand, string> = {
  path: "Check that Pi is running from a .bare root or one of its worktrees.",
  ls: "Inspect the worktree registrations with git worktree list.",
  new: "Check git worktree list and the target folder before retrying.",
  rm: "Check git worktree list and the branch before retrying.",
  fetch: "Check that origin is configured and reachable.",
};

type WtCommandFailureReason = "process-failed" | "exited" | "target-current" | "target-locked" | "target-dirty";

const worktreeCommandReasons: Record<Exclude<WtCommandFailureReason, "exited">, string> = {
  "process-failed": "Pi could not run the worktree CLI. Check that the wt script and its dependencies are installed.",
  "target-current": "The target is the current checkout. Run removal from another worktree or the .bare root.",
  "target-locked": "The target is locked. Unlock it with git worktree unlock before removing it.",
  "target-dirty": "The target has uncommitted changes. Commit, stash, or discard them before removing it.",
};

/** Worktree command failure with a safe reason and exit status, never raw stderr. */
export class WtCommandFailed extends Error {
  /** Stable tag for a worktree command failure. */
  readonly _tag = "WtCommandFailed" as const;
  /** CLI operation that did not complete successfully. */
  readonly subcommand: WtSubcommand;
  /** Classified reason that can be shown without exposing subprocess output. */
  readonly reason: WtCommandFailureReason;
  /** Exit status, or null when Pi could not obtain one. */
  readonly exitCode: number | null;

  constructor(subcommand: WtSubcommand, reason: WtCommandFailureReason, exitCode: number | null) {
    super(`Worktree command failed (wt ${subcommand}). ${reason === "exited"
      ? `The command exited with status ${exitCode}. ${worktreeRecovery[subcommand]}`
      : worktreeCommandReasons[reason]}`);
    this.subcommand = subcommand;
    this.reason = reason;
    this.exitCode = exitCode;
  }
}

/** Failed decoding of a worktree command response. */
export class WtOutputInvalid extends Error {
  /** Stable tag for an invalid worktree response. */
  readonly _tag = "WtOutputInvalid" as const;
  /** CLI operation that returned invalid output. */
  readonly subcommand: WtSubcommand;
  /** Safe description of the response contract violation. */
  readonly reason: string;

  constructor(subcommand: WtSubcommand, reason: string) {
    super(`Unexpected output from wt ${subcommand}: ${reason}. ${worktreeRecovery[subcommand]}`);
    this.subcommand = subcommand;
    this.reason = reason;
  }
}

/** Expected failures from worktree commands that return structured output. */
export type WtError = WtCommandFailed | WtOutputInvalid;

function classifyWtCommandFailure(subcommand: WtSubcommand, result: ExecResult): WtCommandFailed {
  let reason: WtCommandFailureReason = "exited";
  if (result.code === 1 && /^spawn .+ (?:ENOENT|EACCES)$/.test(result.stderr)) {
    reason = "process-failed";
  } else if (subcommand === "rm") {
    if (/^wt: you are inside .*; run wt rm from another worktree$/m.test(result.stderr)) reason = "target-current";
    else if (/^wt: .* is locked; unlock it with 'git worktree unlock' first$/m.test(result.stderr)) reason = "target-locked";
    else if (/^wt: .* has \d+ uncommitted change\(s\); commit, stash, or discard them first$/m.test(result.stderr)) reason = "target-dirty";
  }
  return new WtCommandFailed(subcommand, reason, result.code);
}

/** Branch and optional folder or starting revision for worktree creation. */
export type CreateWorktreeInput = {
  readonly branch: string;
  readonly dir?: string;
  readonly base?: string;
};

/** Process adapter for the worktree CLI; raw subprocess diagnostics stay inside the adapter. */
export class WtCli {
  private readonly process: Pick<ExtensionAPI, "exec">;
  private readonly wtPath: string;

  constructor(process: Pick<ExtensionAPI, "exec">, wtPath: string) {
    this.process = process;
    this.wtPath = wtPath;
  }

  /** Gets the bare root, or returns a command failure when it cannot be located. */
  async root(cwd: string): Promise<Result<string, WtCommandFailed>> {
    const result = await this.run("path", ["path"], cwd);
    return result._tag === "err" ? result : ok(result.value.stdout.trim());
  }

  /** Lists worktrees, or returns a command or output failure when the list cannot be read. */
  async list(cwd: string): Promise<Result<ReadonlyArray<Worktree>, WtError>> {
    const result = await this.run("ls", ["ls", "--json"], cwd);
    if (result._tag === "err") return result;
    return parseJson("ls", result.value.stdout, parseWorktreeList);
  }

  /** Creates a worktree, or returns a command or output failure; setup failure is partial success. */
  async create(cwd: string, input: CreateWorktreeInput): Promise<Result<CreatedWorktree, WtError>> {
    const args = [
      "new",
      input.branch,
      "--json",
      ...(input.dir === undefined ? [] : ["--dir", input.dir]),
      ...(input.base === undefined ? [] : ["--base", input.base]),
    ];
    const exec = await this.exec("new", args, cwd);
    if (exec._tag === "err") return exec;
    // wt exits nonzero after printing JSON when only the setup step failed.
    const parsed = parseJson("new", exec.value.stdout, parseCreatedWorktree);
    if (exec.value.code !== 0 && (parsed._tag === "err" || parsed.value.setup !== "failed")) {
      return err(classifyWtCommandFailure("new", exec.value));
    }
    return parsed;
  }

  /** Removes a worktree, or returns a command or output failure; branch retention is reported separately. */
  async remove(cwd: string, dir: string, cleanup: BranchCleanup): Promise<Result<RemovedWorktree, WtError>> {
    const args = ["rm", dir, "--json", ...(cleanup === "delete-merged-branch" ? ["--delete-branch"] : [])];
    const result = await this.run("rm", args, cwd);
    if (result._tag === "err") return result;
    return parseJson("rm", result.value.stdout, parseRemovedWorktree);
  }

  /** Fetches origin, or returns a command failure. */
  async fetch(cwd: string): Promise<Result<void, WtCommandFailed>> {
    const result = await this.run("fetch", ["fetch"], cwd);
    return result._tag === "err" ? result : ok(undefined);
  }

  private async run(subcommand: WtSubcommand, args: ReadonlyArray<string>, cwd: string): Promise<Result<ExecResult, WtCommandFailed>> {
    const result = await this.exec(subcommand, args, cwd);
    if (result._tag === "err") return result;
    if (result.value.code !== 0) {
      return err(classifyWtCommandFailure(subcommand, result.value));
    }
    return result;
  }

  private async exec(subcommand: WtSubcommand, args: ReadonlyArray<string>, cwd: string): Promise<Result<ExecResult, WtCommandFailed>> {
    try {
      return ok(await this.process.exec(this.wtPath, [...args], { cwd }));
    } catch {
      return err(new WtCommandFailed(subcommand, "process-failed", null));
    }
  }
}

type Parser<T> = (value: unknown) => T | string;

function parseJson<T>(subcommand: WtSubcommand, stdout: string, parse: Parser<T>): Result<T, WtOutputInvalid> {
  let value: unknown;
  try {
    value = JSON.parse(stdout);
  } catch {
    return err(new WtOutputInvalid(subcommand, "not JSON"));
  }
  const parsed = parse(value);
  return typeof parsed === "string" ? err(new WtOutputInvalid(subcommand, parsed)) : ok(parsed);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parseWorktreeList(value: unknown): ReadonlyArray<Worktree> | string {
  if (!Array.isArray(value)) return "expected an array";
  const worktrees: Array<Worktree> = [];
  for (const item of value) {
    const worktree = parseWorktree(item);
    if (typeof worktree === "string") return worktree;
    worktrees.push(worktree);
  }
  return worktrees;
}

function parseWorktree(value: unknown): Worktree | string {
  if (!isRecord(value)) return "expected a worktree object";
  const { dir, path, branch, head, status, changes, current, locked } = value;
  if (typeof dir !== "string" || typeof path !== "string" || typeof head !== "string") {
    return "worktree is missing dir, path, or head";
  }
  if (typeof current !== "boolean" || typeof locked !== "boolean") {
    return "worktree is missing current or locked";
  }
  const checkout: WorktreeCheckout =
    typeof branch === "string" ? { _tag: "branch", branch } : { _tag: "detached", head };
  const state = parseState(status, changes);
  if (typeof state === "string") return state;
  return { dir, path, checkout, state, isCurrent: current, isLocked: locked };
}

function parseState(status: unknown, changes: unknown): WorktreeState | string {
  switch (status) {
    case "clean":
      return { _tag: "clean" };
    case "dirty":
      return typeof changes === "number" ? { _tag: "dirty", changes } : "dirty without a change count";
    case "missing":
      return { _tag: "missing" };
    case "unavailable":
      return { _tag: "unavailable" };
    default:
      return "unknown worktree status";
  }
}

function parseCreatedWorktree(value: unknown): CreatedWorktree | string {
  if (!isRecord(value)) return "expected an object";
  const { path, branch, created, behind, setup } = value;
  if (typeof path !== "string" || typeof branch !== "string" || typeof created !== "boolean") {
    return "missing path, branch, or created";
  }
  if (behind !== null && typeof behind !== "number") return "behind must be a number or null";
  if (setup !== "none" && setup !== "ok" && setup !== "failed") return "unknown setup result";
  return { path, branch, created, behind, setup };
}

function parseRemovedWorktree(value: unknown): RemovedWorktree | string {
  if (!isRecord(value)) return "expected an object";
  const { removed, branch, branchResult } = value;
  if (typeof removed !== "string") return "missing removed";
  let outcome: BranchOutcome;
  if (branchResult === "kept") {
    outcome = { _tag: "kept" };
  } else if (typeof branch !== "string") {
    return "missing branch for branch cleanup result";
  } else if (branchResult === "deleted") {
    outcome = { _tag: "deleted", branch };
  } else if (branchResult === "retained") {
    outcome = { _tag: "retained", branch };
  } else {
    return "unknown branch cleanup result";
  }
  return { path: removed, branch: outcome };
}
