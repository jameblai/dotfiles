import { describe, expect, test } from "bun:test"
import { Effect } from "effect"
import { makeTestMachine, perlica } from "../tests/test-machine.ts"
import { attention, checkThat, complete, defineComponent, failed, incomplete } from "./component.ts"
import type { Component, StepOutcome, UpdateRequest } from "./component.ts"
import { printPlan, runChecks, runSteps } from "./component-runner.ts"
import { CommandExitedNonZero } from "./processes.ts"
import { TerminalOutput } from "./terminal-output.ts"

const note = (text: string) => Effect.flatMap(TerminalOutput, (output) => output.plain(text))

const broken = new CommandExitedNonZero({ command: "false", exitCode: 1, message: "The command broke." })

const makeStub = (name: string, options: Partial<Component> = {}) =>
  defineComponent({
    name,
    title: name,
    target: "all",
    requirement: "optional",
    install: Effect.as(note(`install ${name}`), complete),
    check: Effect.succeed([]),
    ...options
  })

const everything = (...components: ReadonlyArray<Component>) => ({ components, request: "everything" as const })
const steps = (lines: ReadonlyArray<string>) => lines.filter((line) => /^(install|update) /u.test(line))

describe("runSteps", () => {
  test("a failed optional component does not stop the run or fail it", async () => {
    using machine = makeTestMachine(perlica)
    await machine.run(runSteps(
      "init",
      everything(makeStub("first"), makeStub("second", { install: Effect.fail(broken) }), makeStub("third"))
    ))
    expect(steps(machine.printed())).toEqual(["install first", "install third"])
    expect(machine.printed().at(-2)).toContain("Retry with: dot init --only second")
  })

  test("a failed required component stops the run and names what did not run", async () => {
    using machine = makeTestMachine(perlica)
    const error = await machine.runFailure(runSteps(
      "init",
      everything(makeStub("first", { requirement: "required", install: Effect.fail(broken) }), makeStub("second"))
    ))
    expect(error.names).toEqual(["first"])
    expect(error.message).toContain("components not run: 1")
    expect(steps(machine.printed())).toEqual([])
  })

  test("a crash in one component is recorded like a failure", async () => {
    using machine = makeTestMachine(perlica)
    await machine.run(runSteps(
      "init",
      everything(makeStub("first", { install: Effect.die(new Error("a bug")) }), makeStub("second"))
    ))
    expect(steps(machine.printed())).toEqual(["install second"])
    expect(machine.printed()).toContain("✗ a bug")
  })

  test("an incomplete required component is a warning, not a failure", async () => {
    using machine = makeTestMachine(perlica)
    await machine.run(runSteps(
      "update",
      everything(
        makeStub("first", { requirement: "required", install: Effect.succeed(incomplete("2 missing", "Retry")) }),
        makeStub("second")
      )
    ))
    expect(steps(machine.printed())).toEqual(["install second"])
    expect(machine.printed()).toContain("⚠ 2 missing")
  })

  test("update runs the update step, tells it what was asked, and falls back to install", async () => {
    using machine = makeTestMachine(perlica)
    const updatable = makeStub("first", {
      update: (request: UpdateRequest) => Effect.as(note(`update first ${request}`), complete as StepOutcome)
    })
    await machine.run(runSteps("update", { components: [updatable, makeStub("second")], request: "named" }))
    expect(steps(machine.printed())).toEqual(["update first named", "install second"])
  })
})

test("printPlan runs nothing", async () => {
  using machine = makeTestMachine(perlica)
  await machine.run(printPlan("init", everything(makeStub("first"))))
  expect(steps(machine.printed())).toEqual([])
  expect(machine.printed()).toContain("· install  first  first")
})

describe("runChecks", () => {
  const passing = Effect.succeed([checkThat(true, "all good", failed("bad", "fix it"))])
  const failing = Effect.succeed([checkThat(false, "all good", failed("bad", "fix it"))])

  test("runs every check and fails when a required one failed", async () => {
    using machine = makeTestMachine(perlica)
    const error = await machine.runFailure(runChecks(
      everything(makeStub("first", { requirement: "required", check: failing }), makeStub("second", { check: passing }))
    ))
    expect(error.names).toEqual(["first"])
    expect(machine.printed()).toContain("✓ all good")
  })

  test("passes when only optional checks failed, or a required one needs attention", async () => {
    using machine = makeTestMachine(perlica)
    await machine.run(runChecks(everything(
      makeStub("first", { check: failing }),
      makeStub("second", { requirement: "required", check: Effect.succeed([attention("old", "update it")]) })
    )))
    expect(machine.printed()).toContain("⚠ old. update it")
  })
})
