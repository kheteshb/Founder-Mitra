import test from "node:test";
import assert from "node:assert/strict";

import { ConfigurationError } from "../src/core/errors";
import { createDatabasePool, getDatabaseStatus } from "../src/db";

test("database status reports whether a URL is configured", () => {
  assert.deepEqual(getDatabaseStatus(), { configured: false });
  assert.deepEqual(getDatabaseStatus("postgres://user:pass@localhost:5432/sama"), { configured: true });
});

test("database pool creation requires a database URL", () => {
  assert.throws(() => createDatabasePool(), ConfigurationError);
});
