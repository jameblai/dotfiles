/** Success or tagged failure from a worktree operation. */
export type Result<T, E extends Error> =
  | { readonly _tag: "ok"; readonly value: T }
  | { readonly _tag: "err"; readonly error: E };

/** Wraps a successful worktree operation result. */
export function ok<T>(value: T): Result<T, never> {
  return { _tag: "ok", value };
}

/** Wraps a tagged worktree operation failure. */
export function err<E extends Error>(error: E): Result<never, E> {
  return { _tag: "err", error };
}

/**
 * Signals a defect if an exhaustive worktree case split missed a variant.
 *
 * @throws {Error} If called with an unhandled worktree variant.
 */
export function casesHandled(unexpectedCase: never): never {
  throw new Error(`Unhandled case: ${JSON.stringify(unexpectedCase)}`);
}

/** Cleanliness or availability of a listed checkout. */
export type WorktreeState =
  | { readonly _tag: "clean" }
  | { readonly _tag: "dirty"; readonly changes: number }
  | { readonly _tag: "missing" }
  | { readonly _tag: "unavailable" };

/** Checked-out branch or detached commit of a worktree. */
export type WorktreeCheckout =
  | { readonly _tag: "branch"; readonly branch: string }
  | { readonly _tag: "detached"; readonly head: string };

/** Checkout and status of a registered Git worktree. */
export type Worktree = {
  readonly dir: string;
  readonly path: string;
  readonly checkout: WorktreeCheckout;
  readonly state: WorktreeState;
  readonly isCurrent: boolean;
  readonly isLocked: boolean;
};

/** Creation result, including a separate outcome for the optional setup script. */
export type CreatedWorktree = {
  readonly path: string;
  readonly branch: string;
  readonly created: boolean;
  readonly behind: number | null;
  readonly setup: "none" | "ok" | "failed";
};

/** Branch cleanup result after worktree removal. */
export type BranchOutcome =
  | { readonly _tag: "kept" }
  | { readonly _tag: "deleted"; readonly branch: string }
  | { readonly _tag: "retained"; readonly branch: string };

/** Removed checkout and the separately reported branch cleanup result. */
export type RemovedWorktree = {
  readonly path: string;
  readonly branch: BranchOutcome;
};

/** Whether removal should also attempt non-forced branch deletion. */
export type BranchCleanup = "keep-branch" | "delete-merged-branch";

/** Formats the checked-out branch or abbreviated detached commit for the worktree UI. */
export function describeCheckout(checkout: WorktreeCheckout): string {
  switch (checkout._tag) {
    case "branch":
      return checkout.branch;
    case "detached":
      return `(detached ${checkout.head.slice(0, 7)})`;
    default:
      return casesHandled(checkout);
  }
}

/** Formats checkout status for the worktree list. */
export function describeState(state: WorktreeState): string {
  switch (state._tag) {
    case "clean":
      return "clean";
    case "dirty":
      return `dirty (${state.changes})`;
    case "missing":
      return "missing";
    case "unavailable":
      return "status unavailable";
    default:
      return casesHandled(state);
  }
}
