import { Console, Context, Effect, Layer, Option } from "effect"

/** Service that prints dot's own progress lines, next to the output of the tools it runs. */
export class TerminalOutput extends Context.Service<TerminalOutput, {
  readonly header: (text: string) => Effect.Effect<void>
  readonly success: (text: string) => Effect.Effect<void>
  readonly info: (text: string) => Effect.Effect<void>
  readonly warning: (text: string) => Effect.Effect<void>
  readonly failure: (text: string) => Effect.Effect<void>
  /** Prints text without a marker, for tables. */
  readonly plain: (text: string) => Effect.Effect<void>
  /** Asks a question and waits for a line. Returns none when nobody is at a terminal to answer. */
  readonly ask: (question: string) => Effect.Effect<Option.Option<string>>
}>()("dot/TerminalOutput") {}

// A child reads the line, because Bun cannot read standard input again after closing it, and an
// open one would take input away from sudo and the installers.
const askOnTerminal = (question: string) =>
  Effect.promise(async (signal) => {
    if (!process.stdin.isTTY || !process.stdout.isTTY) return Option.none<string>()
    process.stdout.write(`${question} `)
    const reader = Bun.spawn(["/bin/sh", "-c", "IFS= read -r line && printf %s \"$line\""], {
      stdin: "inherit",
      stdout: "pipe",
      signal
    })
    const answer = await new Response(reader.stdout).text()
    // Ctrl-D ends the input without a line.
    return (await reader.exited) === 0 ? Option.some(answer.trim()) : Option.none<string>()
  })

/** How to color terminal output. */
export type ColorMode = "color" | "plain"

/** Layer that prints to the terminal, with or without color. */
export const layerTerminalOutput = (mode: ColorMode) => {
  const paint = (code: number, text: string) => mode === "color" ? `\u001b[${code}m${text}\u001b[0m` : text
  return Layer.succeed(
    TerminalOutput,
    TerminalOutput.of({
      header: (text) => Console.log(`\n${paint(34, "==>")} ${paint(1, text)}`),
      success: (text) => Console.log(`${paint(32, "✓")} ${text}`),
      info: (text) => Console.log(`${paint(36, "·")} ${text}`),
      warning: (text) => Console.log(`${paint(33, "⚠")} ${text}`),
      failure: (text) => Console.log(`${paint(31, "✗")} ${text}`),
      plain: (text) => Console.log(text),
      ask: askOnTerminal
    })
  )
}
