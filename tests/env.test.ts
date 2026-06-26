import test from "node:test";
import assert from "node:assert/strict";

import { ConfigurationError } from "../src/core/errors";
import { loadConfig, parseEnvFile } from "../src/config/env";

test("loads defaults without requiring external services", () => {
  const config = loadConfig({
    env: {},
    loadEnvFile: false
  });

  assert.equal(config.nodeEnv, "development");
  assert.equal(config.port, 3000);
  assert.equal(config.modelProvider, "anthropic");
  assert.equal(config.databaseUrl, undefined);
  assert.equal(config.anthropicApiKey, undefined);
  assert.equal(config.anthropicModel, "claude-sonnet-4-6");
  assert.equal(config.anthropicStructuredModel, "claude-sonnet-4-6");
  assert.equal(config.anthropicMaxTokens, 1200);
  assert.equal(config.openaiApiKey, undefined);
  assert.equal(config.openaiModel, "gpt-5");
  assert.equal(config.geminiApiKey, undefined);
});

test("validates only explicitly requested services", () => {
  assert.throws(
    () =>
      loadConfig({
        env: {},
        loadEnvFile: false,
        requireServices: ["anthropic"]
      }),
    ConfigurationError
  );
});

test("parses env file style content", () => {
  const parsed = parseEnvFile(`
    # comment
    NODE_ENV=test
    PORT=4100
    GEMINI_MODEL="gemini-example"
  `);

  assert.deepEqual(parsed, {
    NODE_ENV: "test",
    PORT: "4100",
    GEMINI_MODEL: "gemini-example"
  });
});
