import type { Effect } from "effect"
import type { AptRepositoryRejected } from "./apt-repositories.ts"
import type { FileAccessFailed, HomeFiles, LinkBlockedByDirectory } from "./home-files.ts"
import type { Machine, MachineInfo, MachineOs } from "./machine.ts"
import type { MacosDefaults, MacosDefaultsFailed } from "./macos-defaults.ts"
import type { PackageManager } from "./package-manager.ts"
import type { CommandExitedNonZero, CommandNotStarted, Processes } from "./processes.ts"
import type { ReleaseUnreadable } from "./release-downloads.ts"
import type { DownloadFailed, InstallScriptChanged, InstallScriptFailed, RemoteDownloads } from "./remote-downloads.ts"
import type { SettingsUnreadable } from "./settings-files.ts"
import type { TerminalOutput } from "./terminal-output.ts"
import type { StowRejected } from "./components/stow.ts"
import type { ToolStillMissing } from "./tool-component.ts"

/** Machines a component runs on: every one, one operating system, Debian and Fedora, Fedora with a desktop, or some hosts. */
export type Target = "all" | MachineOs | "linux" | "fedora-desktop" | { readonly hosts: ReadonlyArray<string> }

/** What a failure does to the run: a required one stops it, an optional one is recorded. */
export type Requirement = "required" | "optional"

/** Services a component's steps may use. */
export type ComponentServices =
  | Machine
  | TerminalOutput
  | Processes
  | HomeFiles
  | RemoteDownloads
  | PackageManager
  | MacosDefaults

/** Known ways a component's install or update can fail. */
export type ComponentFailure =
  | AptRepositoryRejected
  | CommandExitedNonZero
  | CommandNotStarted
  | DownloadFailed
  | FileAccessFailed
  | InstallScriptChanged
  | InstallScriptFailed
  | LinkBlockedByDirectory
  | MacosDefaultsFailed
  | ReleaseUnreadable
  | SettingsUnreadable
  | StowRejected
  | ToolStillMissing

/** Result of an install or update that ran to the end. */
export type StepOutcome =
  | { readonly status: "complete" }
  /** The component works, but something still needs doing. */
  | { readonly status: "incomplete"; readonly problem: string; readonly nextStep: string }

/** One line of `dot doctor`. */
export type CheckResult =
  | { readonly status: "passed"; readonly label: string }
  /** Worth fixing, but does not fail the component. */
  | { readonly status: "attention"; readonly problem: string; readonly nextStep: string }
  | { readonly status: "failed"; readonly problem: string; readonly nextStep: string }

/** An install or update step. */
export type Step = Effect.Effect<StepOutcome, ComponentFailure, ComponentServices>

/**
 * Whether the user named this component with `--only`. Updates that interrupt running work wait
 * for that.
 */
export type UpdateRequest = "named" | "everything"

/** One thing dot installs, updates and checks. */
export interface Component<Name extends string = string> {
  /** Name used with `--only` and `--skip`. */
  readonly name: Name
  readonly title: string
  readonly target: Target
  readonly requirement: Requirement
  /** Installs the component. Must be safe to run again. */
  readonly install: Step
  /** Updates the component. Without it, `dot update` runs install. */
  readonly update?: (request: UpdateRequest) => Step
  /** Looks for problems and changes nothing. */
  readonly check: Effect.Effect<ReadonlyArray<CheckResult>, ComponentFailure, ComponentServices>
}

/** Outcome of a step with nothing left to do. */
export const complete: StepOutcome = { status: "complete" }

/** Returns the outcome of a step that worked but left something to do. */
export const incomplete = (problem: string, nextStep: string): StepOutcome => ({
  status: "incomplete",
  problem,
  nextStep
})

/** Returns a passed check when the condition holds, or the given problem when it does not. */
export const checkThat = (
  holds: boolean,
  label: string,
  otherwise: Exclude<CheckResult, { readonly status: "passed" }>
): CheckResult => holds ? { status: "passed", label } : otherwise

/** Returns a problem that needs attention but does not fail its component. */
export const attention = (problem: string, nextStep: string) => ({ status: "attention", problem, nextStep }) as const

/** Returns a problem that fails its component. */
export const failed = (problem: string, nextStep: string) => ({ status: "failed", problem, nextStep }) as const

/** Defines a component, keeping its exact name for the list of valid names. */
export const defineComponent = <const Name extends string>(component: Component<Name>): Component<Name> => component

/** Reports whether a component runs on this machine. */
export const runsOn = (target: Target, machine: MachineInfo): boolean => {
  if (typeof target !== "string") return target.hosts.includes(machine.hostname)
  if (target === "linux") return machine.os !== "darwin"
  if (target === "fedora-desktop") return machine.os === "fedora" && machine.hasDesktop
  return target === "all" || target === machine.os
}

/** Returns a target as text for tables and messages. */
export const formatTarget = (target: Target): string => typeof target === "string" ? target : target.hosts.join(", ")
