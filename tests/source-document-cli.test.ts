import test from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { join } from "node:path";

const execFileAsync = promisify(execFile);
const fixturesDir = join(process.cwd(), "tests", "fixtures");

test("add document CLI dry-run prints report", async () => {
  const { stdout } = await execFileAsync(
    process.platform === "win32" ? "npm.cmd" : "npm",
    [
      "run",
      "add:document",
      "--",
      "--source-id=00000000-0000-4000-8000-000000000001",
      `--file=${join(fixturesDir, "transcript-sample.txt")}`,
      "--type=transcript",
      "--dry-run",
      "--target-words=20",
      "--overlap-words=5"
    ],
    {
      cwd: process.cwd()
    }
  );

  assert.match(stdout, /Source document report/);
  assert.match(stdout, /Content type: transcript/);
  assert.match(stdout, /Chunk count:/);
  assert.match(stdout, /Source document ID: dry-run/);
});

test("add document CLI rejects missing required args", async () => {
  await assert.rejects(
    () =>
      execFileAsync(process.platform === "win32" ? "npm.cmd" : "npm", ["run", "add:document", "--", "--dry-run"], {
        cwd: process.cwd()
      }),
    /--source-id is required/
  );
});
