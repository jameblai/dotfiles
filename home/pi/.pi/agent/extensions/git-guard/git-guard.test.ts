import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { createBashTool, discoverAndLoadExtensions } from "@earendil-works/pi-coding-agent";
import { findGitHookBypass, type GitHookBypass } from "./git-hook-bypass.ts";

test("finds options that skip hooks", () => {
  const cases: ReadonlyArray<readonly [string, GitHookBypass]> = [
    ["git commit --no-verify -m x", "--no-verify"],
    ["git push origin main --no-verify", "--no-verify"],
    ["cd repo && FOO=1 git -C sub commit -m 'a b' --no-verify", "--no-verify"],
    ["git commit \\\n  -m x \\\n  --no-verify", "--no-verify"],
    ["git push 2>&1 --no-verify | tail", "--no-verify"],
    ["# don't stop\ngit commit --no-verify # it's fine", "--no-verify"],
    ["if true; then /usr/bin/git merge --no-verify x; fi", "--no-verify"],
    ["git commit -F - <<'EOF'\nit's a message\nEOF\ngit push --no-verify", "--no-verify"],
    ["git commit -F - --no-verify <<EOF\nmessage\nEOF", "--no-verify"],
    ["git commit -F - <<EOF --no-verify\nmessage\nEOF", "--no-verify"],
    ["git commit -n -m x", "-n"],
    ["git commit -anm x", "-n"],
    ["git -c core.hooksPath=/dev/null commit -m x", "core.hooksPath"],
  ];
  for (const [script, bypass] of cases) assert.equal(findGitHookBypass(script), bypass, script);
});

test("allows commands that only mention a bypass or use -n for something else", () => {
  const scripts = [
    "git commit -m 'Block --no-verify'",
    "git commit -m --no-verify",
    "git commit -mnew",
    "git commit -am 'x' && head -n 5 file",
    "git commit -uno -m x",
    "git commit -m x -- -n",
    "git commit -F - <<'END-OF-TEXT'\ngit commit --no-verify\nEND-OF-TEXT",
    "git commit -m \"$(cat <<'EOF'\nDon't allow \"git push\" --no-verify\nEOF\n)\"",
    "git push -n",
    "git log -n 5",
    "git grep -e --no-verify",
    "echo git commit --no-verify",
    "git config core.hooksPath .githooks",
  ];
  for (const script of scripts) assert.equal(findGitHookBypass(script), undefined, script);
});

test("loads in pi, blocks hook bypasses, and lets git finish without an editor", async (t) => {
  const cwd = mkdtempSync(join(tmpdir(), "pi-git-guard-"));
  const previousEditor = process.env["GIT_EDITOR"];
  t.after(() => {
    rmSync(cwd, { recursive: true, force: true });
    if (previousEditor === undefined) delete process.env["GIT_EDITOR"];
    else process.env["GIT_EDITOR"] = previousEditor;
  });

  // An editor that fails, so the amend below succeeds only if the extension replaces it.
  process.env["GIT_EDITOR"] = "false";
  const { extensions, errors } = await discoverAndLoadExtensions([import.meta.dirname], cwd, cwd);
  assert.deepEqual(errors, []);
  const handler = extensions[0]?.handlers.get("tool_call")?.[0];
  assert.ok(handler);
  const callBash = (command: string) =>
    handler({ type: "tool_call", toolName: "bash", toolCallId: "test", input: { command } }, {} as never);
  assert.match(JSON.stringify(await callBash("git commit --no-verify")), /"block":true.*--no-verify skips/);
  assert.equal(await callBash("git commit"), undefined);

  const git = "git -c user.name=Test -c user.email=test@example.com -c commit.gpgSign=false";
  const amend = await createBashTool(cwd).execute("test", {
    command: `git init -q && ${git} commit -q --allow-empty -m kept && ${git} commit -q --amend --allow-empty && echo amended`,
    timeout: 10,
  });
  assert.match(JSON.stringify(amend.content), /amended/);
});
