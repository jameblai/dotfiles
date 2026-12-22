import assert from "node:assert/strict";
import { test } from "node:test";
import { createBrowseDelivery, parseBrowseOpener } from "./deliver-url.ts";

const url = "https://example.org/team/project";

test("local macOS and Linux delivery pass the URL as one opener argument", async () => {
  for (const [platform, opener] of [["darwin", "open"], ["linux", "xdg-open"]] as const) {
    const deliver = createBrowseDelivery(parseBrowseOpener(platform, {}), async (command, args) => ({
      code: command === opener && args.length === 1 && args[0] === url ? 0 : 1, stdout: "",
    }), async () => assert.fail("should open"));
    assert.deepEqual(await deliver(url, "."), { kind: "opened" });
  }
});

test("SSH or mosh copies the URL even when a browser opener is available", async () => {
  for (const env of [{ SSH_CONNECTION: "present" }, { MOSH_CONNECTION: "present" }]) {
    const copied: string[] = [];
    const deliver = createBrowseDelivery(parseBrowseOpener("linux", env),
      async () => ({ code: 0, stdout: "" }), async text => { copied.push(text); });
    assert.equal((await deliver(url, ".")).kind, "copied");
    assert.deepEqual(copied, [url]);
  }
});

test("opener failure copies the URL; failed copies surface both reasons", async () => {
  const copied: string[] = [];
  const deliver = createBrowseDelivery("xdg-open", async () => ({ code: 1, stdout: "" }),
    async text => { copied.push(text); });
  assert.equal((await deliver(url, ".")).kind, "copied");
  assert.deepEqual(copied, [url]);

  const fail = createBrowseDelivery("xdg-open", async () => { throw new Error("missing"); },
    async () => { throw new Error("unavailable"); });
  const failed = await fail(url, ".");
  assert.equal(failed.kind, "copy-failed");
  assert.match(failed.fallback, /Browser opener failed: xdg-open; clipboard unavailable/);
});
