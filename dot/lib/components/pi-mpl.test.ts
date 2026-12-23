import { expect, test } from "bun:test"
import { makeTestMachine, tsuzuri } from "../../tests/test-machine.ts"
import { piMpl } from "./pi-mpl.ts"

const extension = "repo/home/pi/.pi/agent/extensions/mpl"

test("installs the chart packages again only when the lockfile changes", async () => {
  using machine = makeTestMachine(tsuzuri)
  machine.program("npm", "rm -rf node_modules && mkdir node_modules")
  machine.write(`${extension}/package-lock.json`, "1")
  expect((await machine.run(piMpl.check))[0]?.status).toBe("attention")
  await machine.run(piMpl.install)
  await machine.run(piMpl.install)
  expect(machine.calls()).toHaveLength(1)
  expect((await machine.run(piMpl.check))[0]?.status).toBe("passed")

  machine.write(`${extension}/package-lock.json`, "2")
  await machine.run(piMpl.install)
  expect(machine.calls()).toHaveLength(2)
})

test("a failed install runs again next time", async () => {
  using machine = makeTestMachine(tsuzuri)
  machine.program("npm", "rm -rf node_modules; exit 1")
  machine.write(`${extension}/package-lock.json`, "1")
  expect((await machine.runFailure(piMpl.install))._tag).toBe("CommandExitedNonZero")
  expect((await machine.run(piMpl.check))[0]?.status).toBe("attention")
})
