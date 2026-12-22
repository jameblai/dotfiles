import assert from "node:assert/strict";
import { test } from "node:test";
import { formatBrowseUrl } from "./browse-url.ts";

for (const [host, branch, file, directory, commit] of [
  ["github.com", "/tree/topic/api", "/blob/topic/api/src/a%20%23%25.ts#L10-L20", "/tree/topic/api/src", "/commit/abc"],
  ["gitlab.example.net", "/-/tree/topic/api", "/-/blob/topic/api/src/a%20%23%25.ts#L10-20", "/-/tree/topic/api/src", "/-/commit/abc"],
  ["bitbucket.org", "/src/topic/api", "/src/topic/api/src/a%20%23%25.ts#lines-10:20", "/src/topic/api/src", "/commits/abc"],
  ["git.sr.ht", "/tree/topic/api", "/tree/topic/api/item/src/a%20%23%25.ts#L10", "/tree/topic/api/item/src", "/commit/abc"],
  ["codeberg.org", "/src/branch/topic/api", "/src/branch/topic/api/src/a%20%23%25.ts#L10-L20", "/src/branch/topic/api/src", "/commit/abc"],
  ["git.blair.nz", "/src/branch/topic/api", "/src/branch/topic/api/src/a%20%23%25.ts#L10-L20", "/src/branch/topic/api/src", "/commit/abc"],
  ["gitea.example.net", "/src/branch/topic/api", "/src/branch/topic/api/src/a%20%23%25.ts#L10-L20", "/src/branch/topic/api/src", "/commit/abc"],
  ["forgejo.example.net", "/src/branch/topic/api", "/src/branch/topic/api/src/a%20%23%25.ts#L10-L20", "/src/branch/topic/api/src", "/commit/abc"],
] as const) {
  test(`renders ${host} branch, file, directory, and commit routes`, () => {
    const base = `https://${host}/owner/repo`;
    const repo = new URL(base);
    const ref = { kind: "branch", name: "topic/api" } as const;
    assert.equal(formatBrowseUrl(repo, ref).url, base + branch);
    const linkedFile = formatBrowseUrl(repo, { kind: "file", ref, path: "src/a #%.ts", lines: { start: 10, end: 20 } });
    assert.equal(linkedFile.url, base + file);
    assert.equal(Boolean(linkedFile.fallback), host === "git.sr.ht");
    assert.equal(formatBrowseUrl(repo, { kind: "directory", ref, path: "src" }).url, base + directory);
    assert.equal(formatBrowseUrl(repo, { kind: "commit", name: "abc" }).url, base + commit);
  });
}

test("unknown hosts drop details; explicit repo links never warn", () => {
  const repo = new URL("https://git.example.net/owner/repo");
  assert.deepEqual(formatBrowseUrl(repo, { kind: "repo" }), { url: repo.href });
  const branch = formatBrowseUrl(repo, { kind: "branch", name: "main" });
  assert.equal(branch.url, repo.href);
  assert.match(branch.fallback ?? "", /Unknown forge/);
});
