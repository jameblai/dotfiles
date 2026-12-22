import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { createReadTool, DEFAULT_MAX_LINES } from "@earendil-works/pi-coding-agent";
import { cloakEnvFileValues, cloakMarker, cloakSecretSignatures, isEnvFilePath } from "./cloak.ts";
import { cloakToolResult } from "./cloak-tool-result.ts";

// Fake tokens are assembled at runtime so this file itself is never cloaked.
const fake = (...parts: string[]) => parts.join("");
const A36 = "a1B2c3D4e5F6g7H8i9J0k1L2m3N4o5P6q7R8";

test("masks known token shapes", () => {
  const cases: Array<[string, string]> = [
    [fake("sk-ant-", "api03-", "x".repeat(40)), "anthropic-key"],
    [fake("sk-", "proj-", "AbC123_-".repeat(5)), "openai-key"],
    [fake("sk-or-", "v1-", "ab12".repeat(16)), "openrouter-key"],
    [fake("gh", "p_", A36), "github-token"],
    [fake("github", "_pat_", "A".repeat(82)), "github-token"],
    [fake("xo", "xb-", "1234-5678-abcdef"), "slack-token"],
    [fake("sk", "_live_", "a".repeat(24)), "stripe-key"],
    [fake("AI", "za", "S".repeat(35)), "google-api-key"],
    [fake("np", "m_", A36), "npm-token"],
  ];
  for (const [token, label] of cases) {
    assert.equal(cloakSecretSignatures(`TOKEN="${token}"`), `TOKEN="${cloakMarker(label)}"`, label);
  }
});

test("leaves ordinary output alone", () => {
  const samples = [
    "commit 3f1c2a9e8b7d6c5f4e3d2c1b0a9f8e7d6c5b4a3f",
    "id: 550e8400-e29b-41d4-a716-446655440000",
    "sk-learn is a library; task-ask-me; disk-1",
    "const ghp = 'short'; ghp_tooShort",
    "sha512-" + "Zm9vYmFy".repeat(10),
    "-----BEGIN PUBLIC KEY-----\nMIIBIjANBg\n-----END PUBLIC KEY-----",
    "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.abc",
  ];
  for (const sample of samples) assert.equal(cloakSecretSignatures(sample), sample);
});

test("does not match inside longer identifiers", () => {
  const embedded = fake("x", "gh", "p_", A36);
  assert.equal(cloakSecretSignatures(embedded), embedded);
});

test("masks private key bodies, keeping the header lines", () => {
  const begin = fake("-----BEGIN ", "OPENSSH PRIVATE KEY-----");
  const end = fake("-----END ", "OPENSSH PRIVATE KEY-----");
  const text = `before\n${begin}\nAAAA\nBBBB\n${end}\nafter`;
  assert.equal(cloakSecretSignatures(text), `before\n${begin}\n${cloakMarker("private-key")}\n${end}\nafter`);

  const truncated = `${begin}\nAAAA\nBBBB`;
  assert.equal(cloakSecretSignatures(truncated), `${begin}\n${cloakMarker("private-key")}\n`);
});

test("recognises env files but not templates", () => {
  for (const path of [".env", "/repo/.env.local", "apps/web/.env.production", ".dev.vars", "~/x/.dev.vars.staging"]) {
    assert.equal(isEnvFilePath(path), true, path);
  }
  for (const path of [".env.example", ".env.sample", ".env.template", ".envrc", "env.ts", "src/.environment", "dotenv.md"]) {
    assert.equal(isEnvFilePath(path), false, path);
  }
});

test("masks complete multiline values, including escaped quotes and an incomplete read", () => {
  const marker = cloakMarker("env-value");
  assert.equal(
    cloakEnvFileValues('MULTILINE="first \\"quoted\\"\nsecond\nLOOKS_LIKE=third"\nNEXT=last'),
    `MULTILINE=${marker}\nNEXT=${marker}`,
  );
  assert.equal(cloakEnvFileValues("QUOTED='first\r\nsecond"), `QUOTED=${marker}`);
  assert.equal(cloakEnvFileValues("BACKTICK=`first\nsecond`\nKEEP="), `BACKTICK=${marker}\nKEEP=`);
});

test("masks structured secrets even when display text has no match", () => {
  const token = fake("gh", "p_", A36);
  const result = cloakToolResult({
    type: "tool_result", toolName: "structured-test", toolCallId: "test", input: {}, isError: false, details: undefined,
    content: [{ type: "text", text: "Done" }],
    structuredContent: { items: [{ token, ok: true }], count: 1 },
  });
  assert.deepEqual(result, { structuredContent: { items: [{ token: cloakMarker("github-token"), ok: true }], count: 1 } });
});

test("masks Pi dotenv reads in display, structured output, and truncation metadata", async t => {
  const cwd = mkdtempSync(join(tmpdir(), "pi-cloak-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  writeFileSync(join(cwd, ".env"), 'KEY="fixture-first\nfixture-continuation"\n' + "# filler\n".repeat(DEFAULT_MAX_LINES));
  const read = createReadTool(cwd);
  const readWithCloak = async (input: { path: string; offset?: number }) => {
    const result = await read.execute("test", input);
    return { ...result, ...cloakToolResult({
      ...result, type: "tool_result", toolName: "read", toolCallId: "test", input, isError: false,
    }) };
  };

  const full = await readWithCloak({ path: ".env" });
  assert.match(JSON.stringify(full.content), /cloaked:env-value/);
  assert.match(JSON.stringify(full.structuredContent), /cloaked:env-value/);
  assert.doesNotMatch(JSON.stringify(full), /fixture-first|fixture-continuation/);
  const ranged = await readWithCloak({ path: ".env", offset: 2 });
  assert.match(JSON.stringify(ranged), /start at line 1/);
  assert.doesNotMatch(JSON.stringify(ranged), /fixture-continuation/);
});

test("masks env values but keeps keys, comments and blanks", () => {
  const text = ["# db", "DB_PASSWORD=hunter2", "export PORT = 3000", "EMPTY=", "", "  NAME='x y'"].join("\n");
  const m = cloakMarker("env-value");
  assert.equal(
    cloakEnvFileValues(text),
    ["# db", `DB_PASSWORD=${m}`, `export PORT = ${m}`, "EMPTY=", "", `  NAME=${m}`].join("\n"),
  );
});
