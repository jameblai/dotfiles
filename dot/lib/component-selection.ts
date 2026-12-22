import { Effect, Schema } from "effect"
import { formatTarget, runsOn } from "./component.ts"
import type { Component, UpdateRequest } from "./component.ts"
import type { MachineInfo } from "./machine.ts"

/** Failure to run because `--only` or `--skip` names a component that does not exist. */
export class UnknownComponent extends Schema.TaggedError<UnknownComponent>()("UnknownComponent", {
  name: Schema.String,
  message: Schema.String
}) {}

/** Failure to run because `--only` names a component for another machine. */
export class ComponentForAnotherMachine
  extends Schema.TaggedError<ComponentForAnotherMachine>()("ComponentForAnotherMachine", {
    name: Schema.String,
    message: Schema.String
  })
{}

/** Comma-separated component names from the command line. Empty means the flag was not given. */
export interface SelectionFlags {
  readonly only: string
  readonly skip: string
}

/** Components to run on this machine, in run order. */
export interface Selection {
  readonly components: ReadonlyArray<Component>
  readonly request: UpdateRequest
}

const parseNames = Effect.fnUntraced(function*(
  flag: "--only" | "--skip",
  list: string,
  registry: ReadonlyArray<Component>
) {
  const names = list.split(",").map((name) => name.trim()).filter((name) => name !== "")
  const unknown = names.find((name) => !registry.some((component) => component.name === name))
  if (unknown !== undefined) {
    return yield* new UnknownComponent({
      name: unknown,
      message: `There is no component named "${unknown}" (from ${flag}). Run "dot components" to see the names.`
    })
  }
  return new Set(names)
})

/**
 * Selects the components to run on this machine, in registry order.
 *
 * @returns The selection, or fails with `UnknownComponent` for a name that does not exist, or
 * `ComponentForAnotherMachine` when `--only` names one that does not run here.
 */
export const selectComponents = Effect.fnUntraced(function*(
  registry: ReadonlyArray<Component>,
  machine: MachineInfo,
  flags: SelectionFlags
) {
  const only = yield* parseNames("--only", flags.only, registry)
  const skip = yield* parseNames("--skip", flags.skip, registry)
  const elsewhere = registry.find((component) => only.has(component.name) && !runsOn(component.target, machine))
  if (elsewhere !== undefined) {
    return yield* new ComponentForAnotherMachine({
      name: elsewhere.name,
      message: `The component ${elsewhere.name} only runs on ${formatTarget(elsewhere.target)}, not on ` +
        `${machine.hostname}. Leave it out of --only.`
    })
  }
  const selection: Selection = {
    components: registry.filter((component) =>
      runsOn(component.target, machine) &&
      (only.size === 0 || only.has(component.name)) &&
      !skip.has(component.name)
    ),
    request: only.size === 0 ? "everything" : "named"
  }
  return selection
})
