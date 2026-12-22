import { Cause, Clock, Effect, Exit, Schema } from "effect"
import type { CheckResult, Component, ComponentFailure, ComponentServices, Step, StepOutcome } from "./component.ts"
import type { Selection } from "./component-selection.ts"
import { TerminalOutput } from "./terminal-output.ts"

/** Failure of a run because a required component failed. */
export class RequiredComponentFailed extends Schema.TaggedError<RequiredComponentFailed>()("RequiredComponentFailed", {
  names: Schema.Array(Schema.String),
  message: Schema.String
}) {}

/** Part of a component that `dot init` or `dot update` runs. */
export type Phase = "init" | "update"

type SummaryEntry =
  & { readonly component: Component; readonly seconds: number }
  & (
    | { readonly status: "ok" }
    | { readonly status: "attention"; readonly problem: string; readonly nextStep: string }
    | { readonly status: "failed"; readonly problem: string; readonly nextStep: string }
  )

const stepFor = (component: Component, phase: Phase, selection: Selection): Step =>
  phase === "update" && component.update !== undefined ? component.update(selection.request) : component.install

const describeCause = (cause: Cause.Cause<ComponentFailure>): string => {
  const error = Cause.squash(cause)
  return error instanceof Error ? error.message : String(error)
}

// An unexpected crash in one component must not take the others down with it, so
// this records defects like failures. Ctrl-C still stops the whole run.
const settle = <A>(effect: Effect.Effect<A, ComponentFailure, ComponentServices>) =>
  Effect.gen(function*() {
    const startedAt = yield* Clock.currentTimeMillis
    const exit = yield* Effect.exit(effect)
    if (Exit.isFailure(exit) && Cause.hasInterrupts(exit.cause)) return yield* Effect.interrupt
    const finishedAt = yield* Clock.currentTimeMillis
    return { exit, seconds: Math.round((finishedAt - startedAt) / 1000) }
  })

const printHeading = Effect.fnUntraced(function*(component: Component, index: number, total: number) {
  const output = yield* TerminalOutput
  yield* output.header(`[${index + 1}/${total}] ${component.title} (${component.name})`)
})

const printSummary = Effect.fnUntraced(function*(title: string, entries: ReadonlyArray<SummaryEntry>) {
  const output = yield* TerminalOutput
  yield* output.header(title)
  const width = Math.max(0, ...entries.map((entry) => entry.component.name.length))
  for (const entry of entries) {
    const line = `${entry.component.name.padEnd(width)}  ${`${entry.seconds}s`.padStart(5)}`
    if (entry.status === "ok") {
      yield* output.success(line)
      continue
    }
    const print = entry.status === "failed" ? output.failure : output.warning
    yield* print(`${line}  ${entry.problem}`)
    yield* output.plain(`${" ".repeat(width + 11)}${entry.nextStep}`)
  }
})

const requiredFailures = (entries: ReadonlyArray<SummaryEntry>) =>
  entries.filter((entry) => entry.status === "failed" && entry.component.requirement === "required")
    .map((entry) => entry.component.name)

const summarizeOutcome = (
  component: Component,
  phase: Phase,
  exit: Exit.Exit<StepOutcome, ComponentFailure>,
  seconds: number
): SummaryEntry => {
  if (Exit.isFailure(exit)) {
    return {
      component,
      seconds,
      status: "failed",
      problem: describeCause(exit.cause),
      nextStep: `Retry with: dot ${phase} --only ${component.name}`
    }
  }
  return exit.value.status === "complete"
    ? { component, seconds, status: "ok" }
    : { component, seconds, status: "attention", problem: exit.value.problem, nextStep: exit.value.nextStep }
}

/**
 * Prints the components a run would go through, and runs none of them.
 */
export const printPlan = Effect.fnUntraced(function*(phase: Phase, selection: Selection) {
  const output = yield* TerminalOutput
  const width = Math.max(0, ...selection.components.map((component) => component.name.length))
  yield* output.header(`Plan for dot ${phase} (nothing changes)`)
  for (const component of selection.components) {
    const step = phase === "update" && component.update !== undefined ? "update " : "install"
    yield* output.info(`${step}  ${component.name.padEnd(width)}  ${component.title}`)
  }
})

/**
 * Runs the install or update step of each selected component, then prints a summary.
 *
 * **Details**
 *
 * A failed required component stops the run, because later ones build on it. A failed optional one
 * is recorded and the run continues.
 *
 * @returns Nothing, or fails with `RequiredComponentFailed` after the summary is printed.
 */
export const runSteps = Effect.fnUntraced(function*(phase: Phase, selection: Selection) {
  const output = yield* TerminalOutput
  const entries: Array<SummaryEntry> = []
  for (const [index, component] of selection.components.entries()) {
    yield* printHeading(component, index, selection.components.length)
    const { exit, seconds } = yield* settle(stepFor(component, phase, selection))
    const entry = summarizeOutcome(component, phase, exit, seconds)
    entries.push(entry)
    if (entry.status === "ok") {
      yield* output.success(`${component.title}: done`)
    } else if (entry.status === "attention") {
      yield* output.warning(entry.problem)
    } else {
      yield* output.failure(entry.problem)
      if (component.requirement === "required") break
    }
  }
  yield* printSummary(`Summary (${phase})`, entries)
  const notRun = selection.components.length - entries.length
  const failed = requiredFailures(entries)
  if (failed.length === 0) return
  return yield* new RequiredComponentFailed({
    names: failed,
    message: `dot ${phase} stopped because the required component ${failed.join(", ")} failed` +
      `${notRun === 0 ? "" : ` (components not run: ${notRun})`}. Fix it, then run dot ${phase} again.`
  })
})

const summarizeChecks = (
  component: Component,
  exit: Exit.Exit<ReadonlyArray<CheckResult>, ComponentFailure>,
  seconds: number
): SummaryEntry => {
  if (Exit.isFailure(exit)) {
    return {
      component,
      seconds,
      status: "failed",
      problem: describeCause(exit.cause),
      nextStep: `Check again with: dot doctor --only ${component.name}`
    }
  }
  const worst = exit.value.find((result) => result.status === "failed") ??
    exit.value.find((result) => result.status === "attention")
  return worst === undefined
    ? { component, seconds, status: "ok" }
    : { component, seconds, status: worst.status, problem: worst.problem, nextStep: worst.nextStep }
}

/**
 * Runs every selected component's check, then prints a summary.
 *
 * @returns Nothing, or fails with `RequiredComponentFailed` when a required component has a failed check.
 */
export const runChecks = Effect.fnUntraced(function*(selection: Selection) {
  const output = yield* TerminalOutput
  const entries: Array<SummaryEntry> = []
  for (const [index, component] of selection.components.entries()) {
    yield* printHeading(component, index, selection.components.length)
    const { exit, seconds } = yield* settle(component.check)
    for (const result of Exit.isSuccess(exit) ? exit.value : []) {
      if (result.status === "passed") yield* output.success(result.label)
      else {
        const print = result.status === "failed" ? output.failure : output.warning
        yield* print(`${result.problem}. ${result.nextStep}`)
      }
    }
    if (Exit.isFailure(exit)) yield* output.failure(describeCause(exit.cause))
    entries.push(summarizeChecks(component, exit, seconds))
  }
  yield* printSummary("Summary (doctor)", entries)
  const failed = requiredFailures(entries)
  if (failed.length === 0) return
  return yield* new RequiredComponentFailed({
    names: failed,
    message: `dot doctor found problems in required components: ${failed.join(", ")}. Follow the steps above.`
  })
})
