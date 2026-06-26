import test from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { join } from "node:path";

const execFileAsync = promisify(execFile);
const fixturesDir = join(process.cwd(), "tests", "fixtures");

test("source import CLI prints dry-run report", async () => {
  const { stdout } = await execFileAsync(
    process.platform === "win32" ? "npm.cmd" : "npm",
    ["run", "import:sources", "--", join(fixturesDir, "sources-valid.json"), "--dry-run"],
    {
      cwd: process.cwd()
    }
  );

  assert.match(stdout, /Source import report/);
  assert.match(stdout, /Input type: json/);
  assert.match(stdout, /Total rows: 2/);
  assert.match(stdout, /Valid rows: 2/);
  assert.match(stdout, /Inserted: 0/);
});
