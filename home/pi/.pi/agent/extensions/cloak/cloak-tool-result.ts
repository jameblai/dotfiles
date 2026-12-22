import { isReadToolResult, type ToolResultEvent, type ToolResultEventResult } from "@earendil-works/pi-coding-agent";
import { cloakEnvFileValues, cloakSecretSignatures, isEnvFilePath } from "./cloak.ts";

type ToolResultJson = Exclude<ToolResultEvent["structuredContent"], undefined>;

function cloakStructuredToolResult(value: ToolResultJson, cloakText: (text: string) => string): ToolResultJson {
  if (typeof value === "string") return cloakText(value);
  if (value === null || typeof value !== "object") return value;
  if (Array.isArray(value)) {
    const masked = value.map(item => cloakStructuredToolResult(item, cloakText));
    return masked.some((item, index) => item !== value[index]) ? masked : value;
  }
  let changed = false;
  const entries = Object.entries(value).map(([key, item]) => {
    const maskedKey = cloakSecretSignatures(key);
    const maskedItem = cloakStructuredToolResult(item, cloakText);
    changed ||= maskedKey !== key || maskedItem !== item;
    return [maskedKey, maskedItem] as const;
  });
  return changed ? Object.fromEntries(entries) : value;
}

/** Masks both display text and machine-readable output before Pi delivers a tool result. */
export function cloakToolResult(event: ToolResultEvent): ToolResultEventResult | undefined {
  const read = isReadToolResult(event) ? event.input : undefined;
  const isEnvFile = typeof read?.path === "string" && isEnvFilePath(read.path);
  if (isEnvFile && typeof read.offset === "number" && read.offset > 1) {
    // The output may start inside a quoted value whose opening line was omitted.
    const text = "Cloak withheld this partial dotenv read. To view redacted values, start at line 1.";
    return { content: [{ type: "text", text }], structuredContent: text, details: null, isError: true };
  }

  const cloakText = (text: string) => cloakSecretSignatures(isEnvFile ? cloakEnvFileValues(text) : text);
  let changed = false;
  const content = event.content.map(part => {
    if (part.type !== "text") return part;
    const text = cloakText(part.text);
    if (text === part.text) return part;
    changed = true;
    return { ...part, text };
  });
  const structuredContent = event.structuredContent === undefined
    ? undefined : cloakStructuredToolResult(event.structuredContent, cloakText);
  if (!changed && structuredContent === event.structuredContent) return undefined;

  return {
    ...(changed ? { content } : {}),
    ...(structuredContent === undefined ? {} : { structuredContent }),
    // Renderer metadata can contain a second copy of the unmasked output.
    ...(event.details === undefined ? {} : { details: null }),
  };
}
