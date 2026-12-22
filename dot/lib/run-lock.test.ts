import { describe, expect, test } from "bun:test"
import { Effect, Option } from "effect"
import { makeTestMachine, perlica } from "../tests/test-machine.ts"
import { Machine } from "./machine.ts"
import { holdRunLock } from "./run-lock.ts"

const lockPath = "home/.local/state/dot/run.lock"

describe("holdRunLock", () => {
  test("holds the lock for the scope, then releases it", async () => {
    using machine = makeTestMachine(perlica)
    await machine.run(Effect.scoped(Effect.gen(function*() {
      yield* holdRunLock
      expect(machine.read(lockPath)).toBe(`${process.pid}\n`)
    })))
    expect(machine.exists(lockPath)).toBe(false)
  })

  test("refuses while a running process has it, and leaves that lock alone", async () => {
    using machine = makeTestMachine(perlica)
    machine.write(lockPath, `${process.ppid}\n`)
    const error = await machine.runFailure(Effect.scoped(holdRunLock))
    expect(error._tag).toBe("RunLockHeld")
    expect(machine.read(lockPath)).toBe(`${process.ppid}\n`)
  })

  test("replaces a lock whose process is gone", async () => {
    using machine = makeTestMachine(perlica)
    const gone = Bun.spawnSync(["true"]).pid
    machine.write(lockPath, `${gone}\n`)
    await machine.run(Effect.scoped(holdRunLock))
    expect(machine.exists(lockPath)).toBe(false)
  })

  test("a dot restarted by the holder runs under the holder's lock, and does not release it", async () => {
    using machine = makeTestMachine(perlica)
    machine.write(lockPath, `${process.ppid}\n`)
    const restarted = { ...machine.info, restartedBy: Option.some(process.ppid) }
    await machine.run(Effect.scoped(holdRunLock).pipe(Effect.provideService(Machine, restarted)))
    expect(machine.exists(lockPath)).toBe(true)
  })

  test("a leftover restart variable does not get past someone else's lock", async () => {
    using machine = makeTestMachine(perlica)
    // Process 1 runs and is named by both, but did not start this process.
    machine.write(lockPath, "1\n")
    const stale = { ...machine.info, restartedBy: Option.some(1) }
    const error = await machine.runFailure(
      Effect.scoped(holdRunLock).pipe(Effect.provideService(Machine, stale))
    )
    expect(error._tag).toBe("RunLockHeld")
  })
})
