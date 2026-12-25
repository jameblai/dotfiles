import { Effect, Option } from "effect"
import { attention, checkThat, complete, defineComponent, incomplete } from "../component.ts"
import type { CheckResult, ComponentFailure, ComponentServices } from "../component.ts"
import { HomeFiles } from "../home-files.ts"
import { Machine } from "../machine.ts"
import { Processes } from "../processes.ts"
import { editTextSettings, readJsonSettings, SettingsUnreadable } from "../settings-files.ts"
import { TerminalOutput } from "../terminal-output.ts"

/**
 * Address of Executor's MCP server. Pi and Antigravity have it in their own MCP configs, which are
 * dotfiles.
 */
export const executorMcpUrl = "https://executor.tail1251eb.ts.net/mcp"

const runAgain = "dot init --only executor-mcp"

/** Whether an agent has Executor, has another server under its name, or has neither. */
type ExecutorEntry = "current" | "different" | "missing"

const propertyOf = (value: unknown, key: string): unknown =>
  typeof value === "object" && value !== null ? Reflect.get(value, key) : undefined

const executorEntryIn = (servers: unknown): ExecutorEntry => {
  const entry = propertyOf(servers, "executor")
  if (entry === undefined) return "missing"
  return propertyOf(entry, "url") === executorMcpUrl ? "current" : "different"
}

interface ExecutorAgent {
  readonly title: string
  readonly program: string
  /** Settings file with the agent's MCP servers, under the home directory. */
  readonly settingsFile: string
  readonly readEntry: Effect.Effect<ExecutorEntry, ComponentFailure, ComponentServices>
  /** Adds the missing entry. Must not sign in, because that waits for a browser. */
  readonly addEntry: Effect.Effect<void, ComponentFailure, ComponentServices>
}

const claudeSettingsFile = ".claude.json"

const claudeAgent: ExecutorAgent = {
  title: "Claude Code",
  program: "claude",
  settingsFile: claudeSettingsFile,
  readEntry: Effect.gen(function*() {
    const machine = yield* Machine
    const settings = yield* readJsonSettings(`${machine.home}/${claudeSettingsFile}`)
    return executorEntryIn(settings["mcpServers"])
  }),
  // A running Claude Code writes this file too, so let its own command edit it.
  addEntry: Effect.flatMap(Processes, (processes) =>
    processes.run("claude", ["mcp", "add", "--scope", "user", "--transport", "http", "executor", executorMcpUrl]))
}

const codexSettingsFile = ".codex/config.toml"

const codexAgent: ExecutorAgent = {
  title: "Codex",
  program: "codex",
  settingsFile: codexSettingsFile,
  readEntry: Effect.gen(function*() {
    const machine = yield* Machine
    const files = yield* HomeFiles
    const path = `${machine.home}/${codexSettingsFile}`
    const config = Option.getOrElse(yield* files.readText(path), () => "")
    const settings = yield* Effect.try({
      try: () => Bun.TOML.parse(config),
      catch: () =>
        new SettingsUnreadable({
          path,
          message: `Could not read ${path} because it is not valid TOML, so dot left it alone. ` +
            "Fix the file, then run dot again."
        })
    })
    return executorEntryIn(propertyOf(settings, "mcp_servers"))
  }),
  // `codex mcp add` also starts a sign-in, and waits for the browser until it is done.
  addEntry: Effect.gen(function*() {
    const machine = yield* Machine
    yield* editTextSettings(`${machine.home}/${codexSettingsFile}`, withCodexExecutor, 0o600)
  })
}

/** Returns Codex's `config.toml` with Executor's MCP server added at the end. It must not have one yet. */
export const withCodexExecutor = (config: string): string =>
  `${config.trim() === "" ? "" : `${config.trimEnd()}\n\n`}[mcp_servers.executor]\nurl = "${executorMcpUrl}"\n`

const installedAgents = Effect.flatMap(Processes, (processes) =>
  Effect.filter([claudeAgent, codexAgent], (agent) => processes.isInstalled(agent.program)))

const differentEntryProblem = (agent: ExecutorAgent) => ({
  problem: `${agent.title} has a different MCP server named executor`,
  nextStep: `Remove it from ~/${agent.settingsFile}, then run: ${runAgain}`
})

/**
 * Executor's MCP server in Claude Code and Codex, which keep other state in the same files, so those
 * cannot be dotfiles. Signing in is manual.
 */
export const executorMcp = defineComponent({
  name: "executor-mcp",
  title: "Executor for Claude Code and Codex",
  target: "all",
  requirement: "optional",
  install: Effect.gen(function*() {
    const output = yield* TerminalOutput
    const different: Array<ExecutorAgent> = []
    for (const agent of yield* installedAgents) {
      const entry = yield* agent.readEntry
      if (entry === "different") different.push(agent)
      if (entry !== "missing") continue
      yield* agent.addEntry
      yield* output.info(`Sign in to Executor with: ${agent.program} mcp login executor`)
    }
    if (different.length === 0) return complete
    const problems = different.map(differentEntryProblem)
    return incomplete(
      problems.map(({ problem }) => problem).join(". "),
      problems.map(({ nextStep }) => nextStep).join("\n")
    )
  }),
  check: Effect.gen(function*() {
    const results: Array<CheckResult> = []
    for (const agent of yield* installedAgents) {
      const entry = yield* agent.readEntry
      const { problem, nextStep } = differentEntryProblem(agent)
      results.push(checkThat(
        entry === "current",
        `${agent.title} has Executor's MCP server`,
        entry === "different"
          ? attention(problem, nextStep)
          : attention(`${agent.title} does not have Executor's MCP server`, `Run: ${runAgain}`)
      ))
    }
    return results
  })
})
