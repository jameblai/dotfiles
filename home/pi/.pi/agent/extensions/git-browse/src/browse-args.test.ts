import assert from "node:assert/strict";
import { test } from "node:test";
import { parseBrowseArgs } from "./browse-args.ts";
import { completeBrowsePaths, resolveBrowsePath } from "./path-completions.ts";

test("parse literal spaces, line ranges, and revision expressions", () => {
  assert.deepEqual(parseBrowseArgs(""), { args: { kind: "current" } });
  assert.deepEqual(parseBrowseArgs("repo"), { args: { kind: "repo" } });
  assert.deepEqual(parseBrowseArgs("my dir/my file.ts:4-7"), {
    args: { kind: "target", value: "my dir/my file.ts", lines: { start: 4, end: 7 } },
  });
  assert.deepEqual(parseBrowseArgs("HEAD~2"), { args: { kind: "target", value: "HEAD~2" } });
  for (const input of ["x:0", "x:20-10", "x:9007199254740992"]) {
    assert.deepEqual(parseBrowseArgs(input), { error: "invalid-lines" });
  }
});

test("complete one segment at a time, relative to the session directory", () => {
  const paths = ["README.md", "repo", "src/a space.txt", "src/sub/file.ts", "src/sub/two.ts"];
  assert.deepEqual(completeBrowsePaths("/checkout", "/checkout", "", paths).map(item => item.value),
    ["repo", "README.md", "./repo", "src/"]);
  assert.deepEqual(completeBrowsePaths("/checkout", "/checkout", "src/s", paths),
    [{ value: "src/sub/", label: "sub/" }]);
  assert.deepEqual(completeBrowsePaths("/checkout", "/checkout/src", "./a", paths),
    [{ value: "./a space.txt", label: "a space.txt" }]);
  assert.deepEqual(completeBrowsePaths("/checkout", "/checkout/src", "../RE", paths),
    [{ value: "../README.md", label: "README.md" }]);
  assert.equal(resolveBrowsePath("/checkout", "/checkout/src", "../../outside"), undefined);
});
