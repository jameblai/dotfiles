import { Context, Effect, Layer, Option, Schema, Stream } from "effect"
import { ChildProcess, ChildProcessSpawner } from "effect/process"
import { Machine } from "./machine.ts"

/** Failure to run a command because its program is missing or would not start. */
export class CommandNotStarted extends Schema.TaggedError<CommandNotStarted>()("CommandNotStarted", {
  program: Schema.String,
  reason: Schema.Literals(["ProgramMissing", "StartRejected"]),
  message: Schema.String
}) {}

/** Failure of a command that ran and exited with a non-zero code. */
export class CommandExitedNonZero extends Schema.TaggedError<CommandExitedNonZero>()("CommandExitedNonZero", {
  command: Schema.String,
  exitCode: Schema.Number,
  message: Schema.String
}) {}

/** Settings for one command, on top of dot's own environment. */
export interface CommandOptions {
  readonly env?: Readonly<Record<string, string>>
  readonly cwd?: string
  /**
   * What the command reads from standard input: the terminal, nothing, or this text.
   */
  readonly stdin?: "terminal" | "nothing" | { readonly text: string }
}

/** Output of a command that ran to the end, whatever its exit code. */
export interface CapturedCommand {
  readonly exitCode: number
  readonly stdout: string
  readonly stderr: string
}

/** Service that finds and runs programs on this machine. */
export class Processes extends Context.Service<Processes, {
  /** Returns the absolute path of a program on dot's PATH. */
  readonly findProgram: (program: string) => Effect.Effect<Option.Option<string>>
  readonly isInstalled: (program: string) => Effect.Effect<boolean>
  /** Runs a command with its output on the terminal, and fails unless it exits with 0. */
  readonly run: (
    program: string,
    args: ReadonlyArray<string>,
    options?: CommandOptions
  ) => Effect.Effect<void, CommandNotStarted | CommandExitedNonZero>
  /** Runs a command quietly and returns its output and exit code. */
  readonly capture: (
    program: string,
    args: ReadonlyArray<string>,
    options?: CommandOptions
  ) => Effect.Effect<CapturedCommand, CommandNotStarted>
}>()("dot/Processes") {}

const formatCommand = (program: string, args: ReadonlyArray<string>) => [program, ...args].join(" ")

/** Layer that runs real processes with the machine's tool PATH. */
export const layerProcesses = Layer.effect(
  Processes,
  Effect.gen(function*() {
    const machine = yield* Machine
    const spawner = yield* ChildProcessSpawner.ChildProcessSpawner

    const findProgram = (program: string) =>
      Effect.sync(() => Option.fromNullishOr(Bun.which(program, { PATH: machine.path })))

    const resolveProgram = Effect.fnUntraced(function*(program: string) {
      const found = yield* findProgram(program)
      if (Option.isSome(found)) return found.value
      return yield* new CommandNotStarted({
        program,
        reason: "ProgramMissing",
        message: `The program ${program} is not installed. Install it, then run dot again.`
      })
    })

    const toStartRejected = (program: string) => (error: { readonly message: string }) =>
      new CommandNotStarted({
        program,
        reason: "StartRejected",
        message: `The program ${program} could not start (${error.message}). Check that it works, then run dot again.`
      })

    const processOptions = (options: CommandOptions) => ({
      // A detached child gets its own session, without a terminal: sudo and ssh
      // could not ask for a password, and Ctrl-C would not reach it.
      detached: false,
      env: { ...options.env, PATH: machine.path },
      extendEnv: true,
      ...(options.cwd === undefined ? {} : { cwd: options.cwd })
    })

    const stdinOf = (stdin: NonNullable<CommandOptions["stdin"]>) =>
      stdin === "terminal"
        ? "inherit" as const
        : stdin === "nothing"
        ? "ignore" as const
        : Stream.encodeText(Stream.make(stdin.text))

    return Processes.of({
      findProgram,
      isInstalled: (program) => Effect.map(findProgram(program), Option.isSome),
      run: Effect.fnUntraced(function*(program, args, options = {}) {
        const file = yield* resolveProgram(program)
        const exitCode = yield* spawner.exitCode(
          ChildProcess.make(file, args, {
            ...processOptions(options),
            stdin: stdinOf(options.stdin ?? "terminal"),
            stdout: "inherit",
            stderr: "inherit"
          })
        ).pipe(Effect.mapError(toStartRejected(program)))
        if (exitCode === 0) return
        const command = formatCommand(program, args)
        return yield* new CommandExitedNonZero({
          command,
          exitCode,
          message: `The command "${command}" stopped with exit code ${exitCode}. Fix the problem it printed, then run dot again.`
        })
      }),
      capture: Effect.fnUntraced(function*(program, args, options = {}) {
        const file = yield* resolveProgram(program)
        return yield* Effect.scoped(Effect.gen(function*() {
          const child = yield* spawner.spawn(
            ChildProcess.make(file, args, {
              ...processOptions(options),
              stdin: stdinOf(options.stdin ?? "nothing"),
              stdout: "pipe",
              stderr: "pipe"
            })
          )
          const [stdout, stderr, exitCode] = yield* Effect.all([
            Stream.mkString(Stream.decodeText(child.stdout)),
            Stream.mkString(Stream.decodeText(child.stderr)),
            child.exitCode
          ], { concurrency: "unbounded" })
          return { exitCode, stdout, stderr }
        })).pipe(Effect.mapError(toStartRejected(program)))
      })
    })
  })
)
