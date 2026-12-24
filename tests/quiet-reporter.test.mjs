import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const SCRATCH = join(import.meta.dirname, "../.scratch");
const REPORTER = join(import.meta.dirname, "quiet-reporter.mjs");

function runQuietly(source) {
  mkdirSync(SCRATCH, { recursive: true });
  const dir = mkdtempSync(join(SCRATCH, "quiet-reporter-"));
  try {
    writeFileSync(join(dir, "sample.test.mjs"), `import { test } from "node:test";\nimport assert from "node:assert/strict";\n${source}`);
    const { NODE_TEST_CONTEXT: _context, NODE_OPTIONS: _options, ...env } = process.env;
    const { status, stdout } = spawnSync(process.execPath, ["--test", `--test-reporter=${REPORTER}`, "sample.test.mjs"], { cwd: dir, env, encoding: "utf8" });
    return { status, stdout };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

describe("pnpm test:quiet's reporter", () => {
  test("a green run is one line, with the skipped tests counted", () => {
    const { status, stdout } = runQuietly(`
      test("passes", (t) => { console.log("printed"); t.diagnostic("noted"); });
      test("waits", { "skip": true }, () => {});
    `);
    assert.equal(status, 0);
    assert.match(stdout, /^1 of 2 tests passed, 1 skipped in \d+\.\ds\n$/);
  });

  test("a failing test prints its whole assertion and its notes, and no line for a test that passed", () => {
    const { status, stdout } = runQuietly(`
      test("green", () => {});
      test("red", (t) => {
        t.diagnostic("red's note");
        assert.deepEqual({ finish: "2026-01-05" }, { finish: "2026-01-06" });
      });
    `);
    assert.equal(status, 1);
    for (const expected of ["✖ red", "red's note", "+   finish: '2026-01-05'", "-   finish: '2026-01-06'", "sample.test.mjs:7", "1 of 2 tests passed"]) {
      assert.ok(stdout.includes(expected), `${expected} is missing from:\n${stdout}`);
    }
    assert.equal(stdout.includes("green"), false, stdout);
  });

  test("a test file that can't load prints the error that stopped it", () => {
    const { status, stdout } = runQuietly(`import { missing } from "node:fs";\n`);
    assert.equal(status, 1);
    assert.match(stdout, /SyntaxError: .*named 'missing'/);
  });

  test("an error thrown after its test ended is printed", () => {
    const { status, stdout } = runQuietly(`test("ends first", () => { setTimeout(() => { throw new Error("late failure"); }, 20); });\n`);
    assert.equal(status, 1);
    assert.match(stdout, /late failure/);
  });
});
