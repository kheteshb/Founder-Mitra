import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { join } from "node:path";

import {
  parseMemoryCliArgs,
  runMemoryExtractionCli,
  validateMemoryCliOptions
} from "../src/modules/memory";

const fixturePath = join(process.cwd(), "tests", "fixtures", "conversation-sample.json");

test("memory CLI rejects missing args", () => {
  const options = parseMemoryCliArgs([]);
  const errors = validateMemoryCliOptions(options);

  assert.match(errors.join(" "), /--conversation-id or --file is required/);
});

test("memory CLI dry-run works from fixture file", async () => {
  const output = await runMemoryExtractionCli(["--file=fixture.json", "--dry-run"], {
    readFile: async () => readFile(fixturePath, "utf8"),
    service: {
      processConversationForMemory: async (input) => ({
        candidatesCount: input.messages.length,
        createdCount: 2,
        updatedCount: 0,
        ignoredCount: 1,
        needsReviewCount: 1,
        createdMemoryIds: [],
        updatedMemoryIds: [],
        ignoredReasons: ["Trivial coffee note."],
        candidates: []
      })
    }
  });

  assert.match(output, /Memory extraction report/);
  assert.match(output, /Candidates: 4/);
  assert.match(output, /Ignored: 1/);
});

test("memory CLI apply path calls service with apply", async () => {
  let sawApply = false;
  const output = await runMemoryExtractionCli(["--file=fixture.json", "--apply"], {
    readFile: async () => readFile(fixturePath, "utf8"),
    service: {
      processConversationForMemory: async (input) => {
        sawApply = Boolean(input.apply);
        return {
          candidatesCount: 1,
          createdCount: 1,
          updatedCount: 0,
          ignoredCount: 0,
          needsReviewCount: 0,
          createdMemoryIds: ["memory-1"],
          updatedMemoryIds: [],
          ignoredReasons: [],
          candidates: []
        };
      }
    }
  });

  assert.equal(sawApply, true);
  assert.match(output, /Created memory IDs: memory-1/);
});
