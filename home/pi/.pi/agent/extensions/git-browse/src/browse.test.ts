import assert from "node:assert/strict";
import { execFile, execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { parseBrowseArgs } from "./browse-args.ts";
import { resolveBrowseUrl } from "./browse.ts";
import type { RunBrowseProcess } from "./browse-process.ts";
import { createBrowseGit } from "./git.ts";

const forge = "https://github.com/team/project";

function fixture(t: TestContext) {
  const cwd = mkdtempSync(join(tmpdir(), "pi-gitbrowse-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const env = {
    PATH: process.env.PATH,
    GIT_CONFIG_NOSYSTEM: "1",
    GIT_CONFIG_GLOBAL: "/dev/null",
    GIT_AUTHOR_NAME: "Browse Test",
    GIT_AUTHOR_EMAIL: "test@example.org",
    GIT_COMMITTER_NAME: "Browse Test",
    GIT_COMMITTER_EMAIL: "test@example.org",
  };
  const git = (...args: string[]) => execFileSync("git", args, { cwd, env, encoding: "utf8" }).trimEnd();
  git("init", "-q", "-b", "main");
  mkdirSync(join(cwd, "src"));
  writeFileSync(join(cwd, "src", "a #file.txt"), "one\ntwo\nthree\n");
  writeFileSync(join(cwd, "README.md"), "readme\n");
  git("add", ".");
  git("commit", "-qm", "Initial commit");
  git("tag", "v1.0");
  git("tag", "main"); // A same-named tag must not change the current branch name.
  const initial = git("rev-parse", "HEAD");
  git("remote", "add", "origin", "git@github.com:team/project.git");
  git("update-ref", "refs/remotes/origin/main", initial);
  git("symbolic-ref", "refs/remotes/origin/HEAD", "refs/remotes/origin/main");

  const sshConfig = join(cwd, "ssh_config");
  writeFileSync(sshConfig, "Host work-alias\n  HostName github.com\n");
  const run: RunBrowseProcess = (command, args, options) => new Promise((resolve, reject) => {
    const argv = command === "ssh" ? ["-F", sshConfig, ...args] : args;
    execFile(command, argv, { env, cwd: options.cwd, timeout: options.timeout }, (error, stdout) => {
      if (!error) resolve({ code: 0, stdout });
      else if (typeof error.code === "number") resolve({ code: error.code, stdout });
      else reject(error);
    });
  });

  async function browse(input: string, directory = cwd, select: (remotes: readonly string[]) => Promise<string | undefined> = async () => {
    assert.fail("remote selection should not be needed");
  }) {
    const parsed = parseBrowseArgs(input);
    assert.ok("args" in parsed);
    return resolveBrowseUrl(createBrowseGit(run, directory), parsed.args, select);
  }
  return { cwd, git, initial, browse };
}

function assertUrl(result: Awaited<ReturnType<typeof resolveBrowseUrl>>, expected: string) {
  assert.equal(result.kind, "url", JSON.stringify(result));
  assert.equal(result.url, expected);
  return result.fallbacks;
}

test("real Git checkout resolves repo, branch, cwd-relative paths and commits", async t => {
  const { cwd, browse, initial } = fixture(t);
  assert.deepEqual(assertUrl(await browse(""), forge + "/tree/main"), []);
  assert.deepEqual(assertUrl(await browse("repo"), forge), []);
  assert.deepEqual(assertUrl(await browse("src"), forge + "/tree/main/src"), []);
  assert.deepEqual(assertUrl(await browse("a #file.txt:2-3", join(cwd, "src")),
    forge + "/blob/main/src/a%20%23file.txt#L2-L3"), []);
  assert.deepEqual(assertUrl(await browse("../README.md:1", join(cwd, "src")),
    forge + "/blob/main/README.md#L1"), []);
  assert.deepEqual(assertUrl(await browse("v1.0"), forge + "/commit/" + initial), []);
  assert.equal((await browse("src:2")).kind, "line-target-not-file");
  assert.equal((await browse("--help")).kind, "target-not-found");
});

test("unpublished branches and commits warn; detached HEAD links commits", async t => {
  const { cwd, git, initial, browse } = fixture(t);
  git("checkout", "-qb", "feature/unpublished");
  writeFileSync(join(cwd, "new.txt"), "new\n");
  git("add", "new.txt");
  git("commit", "-qm", "Unpushed");
  const unpushed = git("rev-parse", "HEAD");
  assert.match(assertUrl(await browse(""), forge).join(), /missing from cached refs/);
  const notes = assertUrl(await browse("new.txt"), forge + "/blob/main/new.txt");
  assert.equal(notes.length, 2);
  assert.match(notes.join(), /used default branch main.*page may 404/);
  assert.match(assertUrl(await browse("HEAD"), forge + "/commit/" + unpushed).join(), /page may 404/);
  assert.deepEqual(assertUrl(await browse("HEAD~1"), forge + "/commit/" + initial), []);

  git("checkout", "--detach", "-q", initial);
  assert.deepEqual(assertUrl(await browse(""), forge + "/commit/" + initial), []);
  assert.deepEqual(assertUrl(await browse("README.md"), forge + "/blob/" + initial + "/README.md"), []);

  git("symbolic-ref", "--delete", "refs/remotes/origin/HEAD");
  git("checkout", "-q", "feature/unpublished");
  assert.match(assertUrl(await browse("new.txt"), forge).join(), /No cached remote default branch/);
});

test("push remote, push default, and upstream outrank origin; SSH aliases use ssh -G", async t => {
  const { git, initial, browse } = fixture(t);
  git("remote", "add", "upstream", "https://github.com/upstream/repo.git");
  git("remote", "add", "publish", "git@work-alias:team/project.git");
  git("update-ref", "refs/remotes/upstream/trunk", initial);
  git("config", "branch.main.remote", "upstream");
  git("config", "branch.main.merge", "refs/heads/trunk");
  assertUrl(await browse(""), "https://github.com/upstream/repo/tree/trunk");
  git("config", "remote.pushDefault", "publish");
  assertUrl(await browse("repo"), forge);
  git("config", "branch.main.pushRemote", "upstream");
  assertUrl(await browse("repo"), "https://github.com/upstream/repo");
});

test("ambiguous remotes prompt, and cancellation does not produce a URL", async t => {
  const { cwd, git, browse } = fixture(t);
  git("remote", "rename", "origin", "one");
  git("remote", "add", "two", "https://git.example.org/org/repo");
  const chosen = await browse("main", cwd, async remotes => {
    assert.deepEqual(remotes, ["one", "two"]);
    return "two";
  });
  assert.match(assertUrl(chosen, "https://git.example.org/org/repo").join(), /Unknown forge/);
  assert.deepEqual(await browse("repo", cwd, async () => undefined), { kind: "cancelled" });
});

test("submodule gitlinks cannot produce file URLs or line links", async t => {
  const { cwd, git, initial, browse } = fixture(t);
  git("update-index", "--add", "--cacheinfo", `160000,${initial},vendor/lib`);
  git("commit", "-qm", "Add a gitlink");
  git("update-ref", "refs/remotes/origin/main", "HEAD");
  assert.equal((await browse("vendor/lib:1")).kind, "line-target-not-file");
  assert.equal((await browse("vendor/lib")).kind, "submodule-path");

  // The cached branch still has a gitlink even after the local path becomes a file.
  mkdirSync(join(cwd, "vendor"));
  writeFileSync(join(cwd, "vendor", "lib"), "local file\n");
  git("update-index", "--force-remove", "vendor/lib");
  git("add", "vendor/lib");
  assert.equal((await browse("vendor/lib:1")).kind, "line-target-not-file");
});

test("a missing Git executable returned as a failed Pi execution is classified as unavailable", async () => {
  const git = createBrowseGit(async () => ({ code: 1, stdout: "", stderr: "spawn git ENOENT" }), ".");
  const result = await git.scope();
  assert.ok("reason" in result);
  assert.equal(result.reason, "git-unavailable");
});

test("a Git process failure is not reported as an absent checkout or target", async () => {
  const git = createBrowseGit(async () => { throw new Error("private process details"); }, ".");
  const result = await resolveBrowseUrl(git, { kind: "repo" }, async () => undefined);
  assert.equal(result.kind, "git-read-failed");
  if (result.kind !== "git-read-failed") return;
  assert.equal(result.operation, "working tree");
  assert.equal(result.reason, "git-unavailable");
  assert.doesNotMatch(result.message, /private process details/);
});
