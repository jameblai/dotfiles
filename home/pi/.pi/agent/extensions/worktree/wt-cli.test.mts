import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { fileURLToPath } from "node:url";
import { WtCli } from "./wt-cli.ts";

const wtPath = fileURLToPath(new URL("../../../../../../agents/skills/worktrees/scripts/wt", import.meta.url));

function worktreeFixture(t: TestContext) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "pi-worktree-")));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const env = {
    PATH: process.env.PATH,
    HOME: root,
    GIT_CONFIG_NOSYSTEM: "1",
    GIT_CONFIG_GLOBAL: "/dev/null",
    GIT_AUTHOR_NAME: "Worktree Test",
    GIT_AUTHOR_EMAIL: "test@example.org",
    GIT_COMMITTER_NAME: "Worktree Test",
    GIT_COMMITTER_EMAIL: "test@example.org",
  };
  const git = (args: string[], input?: string) => {
    const result = spawnSync("git", args, { cwd: root, env, input, encoding: "utf8" });
    assert.equal(result.status, 0, result.stderr);
    return result.stdout.trim();
  };
  git(["init", "--quiet", "--bare", "-b", "main", ".bare"]);
  writeFileSync(join(root, ".git"), "gitdir: ./.bare\n");
  const tree = git(["mktree"], "");
  git(["update-ref", "refs/heads/main", git(["commit-tree", tree, "-m", "Initial commit"])]);

  const wt = new WtCli({ exec: async (command, args, options) => {
    const result = spawnSync(command, args, { cwd: options?.cwd, env, encoding: "utf8" });
    if (result.error) throw result.error;
    return { stdout: result.stdout, stderr: result.stderr, code: result.status ?? 1, killed: false, truncated: false };
  } }, wtPath);
  return { root, git, wt };
}

test("reports a failed root setup separately from worktree creation", async t => {
  const { root, wt } = worktreeFixture(t);
  mkdirSync(join(root, ".worktree"));
  writeFileSync(join(root, ".worktree", "setup"), '#!/bin/sh\ntouch "$WT_PATH/setup-ran"\nexit 1\n', { mode: 0o700 });

  const result = await wt.create(root, { branch: "topic" });
  assert.deepEqual(result, {
    _tag: "ok", value: { path: join(root, "topic"), branch: "topic", created: true, behind: null, setup: "failed" },
  });
  assert.equal(realpathSync(join(root, "topic", "setup-ran")), join(root, "topic", "setup-ran"));
});

test("reports an already-merged branch retained by a ref lock without exposing Git diagnostics", async t => {
  const { root, git, wt } = worktreeFixture(t);
  assert.equal((await wt.create(root, { branch: "topic" }))._tag, "ok");
  assert.equal(git(["rev-parse", "main"]), git(["rev-parse", "topic"]));
  writeFileSync(join(root, ".bare", "refs", "heads", "topic.lock"), "");

  assert.deepEqual(await wt.remove(root, "topic", "delete-merged-branch"), {
    _tag: "ok", value: { path: join(root, "topic"), branch: { _tag: "retained", branch: "topic" } },
  });
  assert.doesNotMatch(git(["worktree", "list"]), /topic/);
  assert.equal(git(["rev-parse", "main"]), git(["rev-parse", "topic"]));
});

test("a failing Git fetch keeps subprocess output out of the worktree error", async t => {
  const { root, git, wt } = worktreeFixture(t);
  const privatePath = join(root, "nonexistent-fixture-remote.git");
  git(["remote", "add", "origin", privatePath]);

  const result = await wt.fetch(root);
  assert.equal(result._tag, "err");
  assert.match(result.error.message, /Check that origin is configured and reachable/);
  assert.doesNotMatch(result.error.message, /nonexistent-fixture-remote/);
  assert.doesNotMatch(JSON.stringify(result.error), /nonexistent-fixture-remote/);
});
