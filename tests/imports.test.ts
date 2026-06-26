import test from "node:test";
import assert from "node:assert/strict";

import { createApp } from "../src/app";
import { SERVICE_NAME } from "../src/core/types";
import { getDatabaseStatus } from "../src/db";
import { contextModuleName } from "../src/modules/context";
import { conversationsModuleName } from "../src/modules/conversations";
import { memoryModuleName } from "../src/modules/memory";
import { mentorModuleName } from "../src/modules/mentor";
import { modelsModuleName } from "../src/modules/models";
import { personaModuleName } from "../src/modules/persona";
import { proactiveModuleName } from "../src/modules/proactive";
import { sourcesModuleName } from "../src/modules/sources";

test("project foundation imports cleanly", () => {
  assert.equal(SERVICE_NAME, "sama-mentor");
  assert.equal(typeof createApp, "function");
  assert.deepEqual(getDatabaseStatus(), { configured: false });
  assert.deepEqual(
    [
      contextModuleName,
      conversationsModuleName,
      memoryModuleName,
      mentorModuleName,
      modelsModuleName,
      personaModuleName,
      proactiveModuleName,
      sourcesModuleName
    ],
    ["context", "conversations", "memory", "mentor", "models", "persona", "proactive", "sources"]
  );
});
