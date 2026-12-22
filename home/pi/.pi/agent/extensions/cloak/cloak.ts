import { basename } from "node:path";

// Built from parts so this source file never contains a literal marker that
// the write guard would refuse to write back.
/** Prefix of a placeholder that must not be written back over a secret. */
export const CLOAK_MARKER_PREFIX = "[" + "cloaked:";

/** Creates a placeholder that identifies the kind of secret removed. */
export function cloakMarker(label: string): string {
  return `${CLOAK_MARKER_PREFIX}${label}]`;
}

interface SecretSignature {
  readonly label: string;
  readonly regex: RegExp;
}

// Only token shapes with a distinctive prefix or structure, so ordinary
// output (hashes, UUIDs, base64 fixtures) is never masked.
const NOT_AFTER_WORD = "(?<![A-Za-z0-9_-])";
const NOT_BEFORE_WORD = "(?![A-Za-z0-9_-])";

const SECRET_SIGNATURES: ReadonlyArray<SecretSignature> = [
  { label: "anthropic-key", regex: tokenRegex("sk-ant-[a-z]+\\d{2}-[A-Za-z0-9_-]{20,}") },
  { label: "openrouter-key", regex: tokenRegex("sk-or-v1-[a-f0-9]{64}") },
  { label: "openai-key", regex: tokenRegex("sk-(?:proj|svcacct|admin)-[A-Za-z0-9_-]{20,}") },
  { label: "openai-key", regex: tokenRegex("sk-[A-Za-z0-9]{20}T3BlbkFJ[A-Za-z0-9]{20}") },
  { label: "github-token", regex: tokenRegex("gh[pousr]_[A-Za-z0-9]{36,}") },
  { label: "github-token", regex: tokenRegex("github_pat_[A-Za-z0-9_]{50,}") },
  { label: "gitlab-token", regex: tokenRegex("glpat-[A-Za-z0-9_-]{20,}") },
  { label: "slack-token", regex: tokenRegex("xox[abprs]-[A-Za-z0-9-]{10,}") },
  { label: "stripe-key", regex: tokenRegex("(?:sk|rk)_live_[A-Za-z0-9]{24,}") },
  { label: "google-api-key", regex: tokenRegex("AIza[0-9A-Za-z_-]{35}") },
  { label: "npm-token", regex: tokenRegex("npm_[A-Za-z0-9]{36}") },
];

function tokenRegex(body: string): RegExp {
  return new RegExp(`${NOT_AFTER_WORD}${body}${NOT_BEFORE_WORD}`, "g");
}

// Keeps the BEGIN/END lines so the agent can see a key is present. A block cut
// off by a read limit is masked to the end of the text.
const PRIVATE_KEY_BLOCK =
  /(-----BEGIN ([A-Z0-9 ]*)PRIVATE KEY-----)[\s\S]*?(?:(-----END \2PRIVATE KEY-----)|$)/g;

/** Masks known token signatures and private key bodies in text. */
export function cloakSecretSignatures(text: string): string {
  let result = text.replace(PRIVATE_KEY_BLOCK, (_match, begin: string, _kind: string, end?: string) =>
    `${begin}\n${cloakMarker("private-key")}\n${end ?? ""}`,
  );
  for (const signature of SECRET_SIGNATURES) {
    result = result.replace(signature.regex, cloakMarker(signature.label));
  }
  return result;
}

const ENV_TEMPLATE_SUFFIXES = /\.(?:example|sample|template|dist|defaults)$/i;

/** Checks whether a path names a dotenv or dev.vars file, excluding templates. */
export function isEnvFilePath(path: string): boolean {
  const name = basename(path.trim());
  if (ENV_TEMPLATE_SUFFIXES.test(name)) return false;
  return /^\.env(?:\..+)?$/.test(name) || /^\.dev\.vars(?:\..+)?$/.test(name);
}

// Quoted values can contain newlines. If a read ends before the closing quote,
// mask to the end of the result rather than treating continuations as plain text.
const ENV_ASSIGNMENT =
  /^(\uFEFF?[ \t]*(?:\d+[:|][ \t]?)?[ \t]*(?:export[ \t]+)?[A-Za-z_][A-Za-z0-9_.-]*[ \t]*=[ \t]*)(?:"(?:\\[\s\S]|[^"\\])*(?:"[^\r\n]*|\\?(?![\s\S]))|'(?:\\[\s\S]|[^'\\])*(?:'[^\r\n]*|\\?(?![\s\S]))|`(?:\\[\s\S]|[^`\\])*(?:`[^\r\n]*|\\?(?![\s\S]))|[^\s"'`][^\r\n]*)/gm;

/** Masks dotenv assignments, including multiline values cut off by a read limit. */
export function cloakEnvFileValues(text: string): string {
  return text.replace(ENV_ASSIGNMENT, (_match, assignment: string) => `${assignment}${cloakMarker("env-value")}`);
}
