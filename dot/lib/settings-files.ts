import { Effect, Option, Schema } from "effect"
import { HomeFiles } from "./home-files.ts"

/** Failure to edit an app's settings because its file is not a JSON object. */
export class SettingsUnreadable extends Schema.TaggedError<SettingsUnreadable>()("SettingsUnreadable", {
  path: Schema.String,
  message: Schema.String
}) {}

/** Settings an app and dot both write. Dot changes only its own keys. */
export const JsonSettings = Schema.Record(Schema.String, Schema.Unknown)

/** Decoded form of {@link JsonSettings}. */
export type JsonSettings = typeof JsonSettings.Type

const decodeJsonSettings = Schema.decodeUnknownEffect(Schema.fromJsonString(JsonSettings))

/** Reads an app's JSON settings. A missing or empty file has no settings. */
export const readJsonSettings = Effect.fnUntraced(function*(path: string) {
  const files = yield* HomeFiles
  const text = Option.getOrElse(yield* files.readText(path), () => "")
  if (text.trim() === "") return {} satisfies JsonSettings
  return yield* decodeJsonSettings(text).pipe(
    Effect.mapError(() =>
      new SettingsUnreadable({
        path,
        message: `Could not edit ${path} because it is not a JSON object, so dot left it alone. ` +
          "Fix or delete the file, then run dot again."
      })
    )
  )
})

/**
 * Edits an app's JSON settings, and writes the file only when the edit changes something.
 *
 * @returns Whether the file changed, or fails with `SettingsUnreadable` or `FileAccessFailed`.
 */
export const editJsonSettings = Effect.fnUntraced(function*(
  path: string,
  edit: (settings: JsonSettings) => JsonSettings
) {
  const files = yield* HomeFiles
  const before = yield* readJsonSettings(path)
  const after = edit(before)
  if (Bun.deepEquals(before, after)) return "unchanged" as const
  yield* files.replaceText(path, `${JSON.stringify(after, null, 2)}\n`, { newFileMode: 0o600 })
  return "changed" as const
})

/**
 * Edits a text settings file, and writes it only when the edit changes something.
 *
 * @returns Whether the file changed, or fails with `FileAccessFailed`.
 */
export const editTextSettings = Effect.fnUntraced(function*(
  path: string,
  edit: (text: string) => string,
  newFileMode: number
) {
  const files = yield* HomeFiles
  const before = yield* files.readText(path)
  const after = edit(Option.getOrElse(before, () => ""))
  if (Option.isSome(before) && before.value === after) return "unchanged" as const
  yield* files.replaceText(path, after, { newFileMode })
  return "changed" as const
})
