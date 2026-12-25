import { describe, expect, test } from "bun:test"
import { makeTestMachine, tsuzuri } from "../../tests/test-machine.ts"
import { executorMcp, executorMcpUrl, withCodexExecutor } from "./executor-mcp.ts"

const addToClaude = `claude mcp add --scope user --transport http executor ${executorMcpUrl}`
const claudeWith = (url: string) => JSON.stringify({ mcpServers: { executor: { type: "http", url } } })

const makeAgentsMachine = () => {
  const machine = makeTestMachine(tsuzuri)
  machine.program("claude", `printf '%s' '${claudeWith(executorMcpUrl)}' > "$TEST_ROOT/home/.claude.json"`)
  machine.program("codex")
  return machine
}

describe("executor-mcp", () => {
  test("adds Executor to both agents once, and keeps Codex's other settings", async () => {
    using machine = makeAgentsMachine()
    const config = "# mine\nmodel = \"gpt\"\n\n[mcp_servers.other]\nurl = \"https://example.com\"\n"
    machine.write("home/.codex/config.toml", config)
    expect((await machine.run(executorMcp.check)).map(({ status }) => status)).toEqual(["attention", "attention"])
    await machine.run(executorMcp.install)
    await machine.run(executorMcp.install)
    // Never `codex mcp add`, which waits for a browser sign-in.
    expect(machine.calls()).toEqual([addToClaude])
    expect(machine.read("home/.codex/config.toml")).toBe(
      `${config}\n[mcp_servers.executor]\nurl = "${executorMcpUrl}"\n`
    )
    expect((await machine.run(executorMcp.check)).map(({ status }) => status)).toEqual(["passed", "passed"])
  })

  test("leaves a different server named executor alone, and reports it", async () => {
    using machine = makeAgentsMachine()
    const config = "[mcp_servers.executor]\ncommand = \"executor\"\n"
    machine.write("home/.codex/config.toml", config)
    machine.write("home/.claude.json", claudeWith("https://example.com/mcp"))
    expect(await machine.run(executorMcp.install)).toMatchObject({ status: "incomplete" })
    expect(machine.read("home/.codex/config.toml")).toBe(config)
    expect(machine.calls()).toEqual([])
    expect((await machine.run(executorMcp.check)).map(({ status }) => status)).toEqual(["attention", "attention"])
  })

  test("does nothing for agents that are not installed", async () => {
    using machine = makeTestMachine(tsuzuri)
    expect(await machine.run(executorMcp.install)).toEqual({ status: "complete" })
    expect(machine.exists("home/.codex/config.toml")).toBe(false)
    expect(await machine.run(executorMcp.check)).toEqual([])
  })

  test("does not touch a Codex config it cannot read", async () => {
    using machine = makeTestMachine(tsuzuri)
    machine.program("codex")
    machine.write("home/.codex/config.toml", "[broken\n")
    expect((await machine.runFailure(executorMcp.install))._tag).toBe("SettingsUnreadable")
    expect(machine.read("home/.codex/config.toml")).toBe("[broken\n")
  })
})

test("withCodexExecutor starts an empty config with only the server", () => {
  expect(withCodexExecutor("")).toBe(`[mcp_servers.executor]\nurl = "${executorMcpUrl}"\n`)
})
