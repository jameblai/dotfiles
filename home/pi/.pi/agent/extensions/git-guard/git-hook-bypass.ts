/** Option that makes a git command skip the repository's hooks. */
export type GitHookBypass = "--no-verify" | "-n" | "core.hooksPath";

const HEREDOC = /<<-?[ \t]*(['"]?)([\w.-]+)\1([^\n]*)\n(?:[\s\S]*?\n)?[ \t]*\2(?![^\n)])/g;
const LINE_CONTINUATION = /\\\n/g;

// A comment, a word (quotes and redirections such as 2>&1 included), or a run of separators.
const SHELL_TOKEN =
  /#[^\n]*|(?:[<>]&|&>|[^\s;&|()`"'\\]|\\[\s\S]|"(?:\\[\s\S]|[^"\\])*"|'[^']*')+|[\n;&|()`]+/g;
const SHELL_SEPARATOR = /^[\n;&|()`]/;
const SHELL_QUOTING = /\\([\s\S])|"((?:\\[\s\S]|[^"\\])*)"|'([^']*)'/g;

const ENV_ASSIGNMENT = /^[A-Za-z_]\w*=/;
const COMMAND_PREFIXES: ReadonlySet<string> = new Set([
  "!", "{", "command", "do", "elif", "else", "env", "exec", "if", "sudo", "then", "time", "until", "while",
]);

const GIT_OPTIONS_WITH_VALUE: ReadonlySet<string> = new Set([
  "-C", "-c", "--config-env", "--git-dir", "--namespace", "--work-tree",
]);
const HOOKS_PATH_CONFIG = /^core\.hookspath(?:=|$)/i;
const SUBCOMMANDS_WITH_NO_VERIFY: ReadonlySet<string> = new Set(["am", "commit", "merge", "pull", "push", "rebase"]);

// Short `git commit` flags up to the first that takes a value: the rest of the word is that value,
// or the next word is when nothing follows.
const COMMIT_SHORT_FLAGS = /^-([^-mFCctuS]*)([mFCct]$)?/;

function unquoteShellWord(word: string): string {
  return word.replace(SHELL_QUOTING, (_match, escaped?: string, double?: string, single?: string) =>
    escaped ?? double ?? single ?? "");
}

function parseSimpleCommands(script: string): ReadonlyArray<ReadonlyArray<string>> {
  const commands: Array<Array<string>> = [[]];
  // Heredoc bodies are usually messages or file contents, not commands.
  const source = script.replace(HEREDOC, "$3").replace(LINE_CONTINUATION, " ");
  for (const [token] of source.matchAll(SHELL_TOKEN)) {
    if (token.startsWith("#")) continue;
    if (SHELL_SEPARATOR.test(token) && !token.startsWith("&>")) commands.push([]);
    else commands.at(-1)?.push(unquoteShellWord(token));
  }
  return commands;
}

function findNoVerify(subcommand: string, args: ReadonlyArray<string>): GitHookBypass | undefined {
  if (!SUBCOMMANDS_WITH_NO_VERIFY.has(subcommand)) return undefined;
  for (let index = 0; index < args.length; index++) {
    const arg = args[index] ?? "";
    if (arg === "--") return undefined;
    if (arg === "--no-verify") return "--no-verify";
    // Elsewhere -n means something else, such as --dry-run for push.
    if (subcommand !== "commit") continue;
    const [, flags = "", valueFlag] = COMMIT_SHORT_FLAGS.exec(arg) ?? [];
    if (flags.includes("n")) return "-n";
    if (valueFlag !== undefined || arg === "--message") index++;
  }
  return undefined;
}

function findBypassInCommand(words: ReadonlyArray<string>): GitHookBypass | undefined {
  const start = words.findIndex((word) => !ENV_ASSIGNMENT.test(word) && !COMMAND_PREFIXES.has(word));
  const program = words[start];
  if (program !== "git" && !program?.endsWith("/git")) return undefined;

  let index = start + 1;
  for (; words[index]?.startsWith("-"); index++) {
    const option = words[index] ?? "";
    if (!GIT_OPTIONS_WITH_VALUE.has(option)) continue;
    index++;
    if (option === "-c" && HOOKS_PATH_CONFIG.test(words[index] ?? "")) return "core.hooksPath";
  }
  return findNoVerify(words[index] ?? "", words.slice(index + 1));
}

/**
 * Finds the first option in a shell script that makes git skip hooks.
 *
 * **Details**
 *
 * Reads options, not text, so a commit message or search that mentions `--no-verify` is not a bypass.
 *
 * **Gotchas**
 *
 * Approximates shell syntax. Nested scripts such as `bash -c "..."`, substitutions inside double
 * quotes, and heredoc bodies are not inspected.
 */
export function findGitHookBypass(script: string): GitHookBypass | undefined {
  for (const words of parseSimpleCommands(script)) {
    const bypass = findBypassInCommand(words);
    if (bypass !== undefined) return bypass;
  }
  return undefined;
}
