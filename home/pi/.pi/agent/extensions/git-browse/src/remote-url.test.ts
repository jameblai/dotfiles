import assert from "node:assert/strict";
import { test } from "node:test";
import { parseBrowseRemote, sshBrowseRemoteUrl } from "./remote-url.ts";

const cases = [
  ["HTTPS clone suffix", "https://github.com/team/project.git", "https://github.com/team/project"],
  ["HTTP clone suffix", "http://forge.example.org/team/project.git", "http://forge.example.org/team/project"],
  ["HTTP credentials and query", "https://user:token@github.com/team/project.git?token=hidden#fragment", "https://github.com/team/project"],
  ["SCP with .git", "git@github.com:team/project.git", "https://github.com/team/project"],
  ["SCP without .git", "git@github.com:team/project", "https://github.com/team/project"],
  ["SCP absolute path", "git@github.com:/team/project.git", "https://github.com/team/project"],
  ["SSH slash shorthand", "git@github.com/team/project.git", "https://github.com/team/project"],
  ["SSH organization account", "org-123@github.com:team/project.git", "https://github.com/team/project"],
  ["SSH scheme with git user", "ssh://git@github.com/team/project.git", "https://github.com/team/project"],
  ["SSH scheme with custom port", "ssh://git@gitlab.example.org:2222/team/nested/project.git", "https://gitlab.example.org/team/nested/project"],
  ["SSH scheme without user or port", "ssh://forge.example.org/team/project.git", "https://forge.example.org/team/project"],
  ["SSH scheme without user, with port", "ssh://forge.example.org:2222/team/project.git", "https://forge.example.org/team/project"],
  ["Azure DevOps SCP", "git@ssh.dev.azure.com:v3/org/project/repo", "https://dev.azure.com/org/project/_git/repo"],
  ["Azure DevOps SSH scheme", "ssh://git@ssh.dev.azure.com:22/v3/org/project/repo.git", "https://dev.azure.com/org/project/_git/repo"],
  ["explicit HTTPS web port", "https://forge.example.org:4000/team/project.git/", "https://forge.example.org:4000/team/project"],
] as const;

for (const [pattern, clone, expected] of cases) {
  test(`normalizes ${pattern}`, () => {
    const parsed = parseBrowseRemote(clone);
    assert.equal(parsed.kind, "web");
    assert.equal(parsed.url.href, expected);
  });
}

test("dotless SSH aliases preserve lookup inputs and use the resolved hostname", () => {
  const parsed = parseBrowseRemote("git@github-work:team/project.git");
  assert.deepEqual(parsed, { kind: "ssh", host: "github-work", user: "git", path: "team/project.git" });
  assert.equal(sshBrowseRemoteUrl("github.com", parsed.path)?.href, "https://github.com/team/project");
  assert.equal(sshBrowseRemoteUrl("github.com/other", parsed.path), undefined);
});

test("local paths, remote helpers, and non-web protocols do not become browser links", () => {
  for (const input of ["/tmp/repo", "file:///tmp/repo", "custom::command", "javascript://example.com/"]) {
    assert.deepEqual(parseBrowseRemote(input), { kind: "unsupported" });
  }
});
