import { Flag } from "effect/cli"

/** Flags that choose which components a command runs. */
export const selectionFlags = {
  only: Flag.String("only").pipe(
    Flag.withDescription("Run only these components (comma-separated)"),
    Flag.withDefault("")
  ),
  skip: Flag.String("skip").pipe(
    Flag.withDescription("Leave out these components (comma-separated)"),
    Flag.withDefault("")
  )
}

/** Flag that prints the plan instead of running it. */
export const dryRunFlag = Flag.Boolean("dry-run").pipe(
  Flag.withDescription("Print the plan and change nothing"),
  Flag.withDefault(false)
)
