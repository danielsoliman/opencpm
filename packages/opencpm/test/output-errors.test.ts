import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { after, describe, test } from "node:test";
import { gunzipSync } from "node:zlib";

const MAIN = join(import.meta.dirname, "../src/index.ts");
const CLINIC = join(import.meta.dirname, "../../../examples/clinic");
const P05 = join(import.meta.dirname, "../../p6-xml/fixtures/p05.xml.gz");
const MORE_THAN_A_PIPE_HOLDS = 300_000;

const scratch = join(import.meta.dirname, "../../../.scratch/opencpm-output-errors-test");
rmSync(scratch, { recursive: true, force: true });
mkdirSync(scratch, { recursive: true });
after(() => rmSync(scratch, { recursive: true, force: true }));

const opencpm = (...args: string[]) => spawnSync(process.execPath, [MAIN, ...args], { encoding: "utf8", maxBuffer: 2 ** 26 });

const BIG = join(scratch, "big");
const BIG_XML = join(scratch, "p05.xml");
writeFileSync(BIG_XML, gunzipSync(readFileSync(P05)));
assert.equal(opencpm("import", "p6-xml", BIG_XML, BIG).status, 0);

const BROKEN = join(scratch, "broken");
mkdirSync(BROKEN);
writeFileSync(join(BROKEN, "project.cpm"), 'project "Broken"\n    id BROKEN\n    start 2027-01-04\n    data-date 2027-01-04\n    calendar std\n    out-of-sequence retained-logic\n');
writeFileSync(join(BROKEN, "std.cpm"), 'calendar std "Standard"\n    hours-per-day 8\n    mon-fri 07:00-11:00 12:00-16:00\n');
writeFileSync(join(BROKEN, "activities.cpm"), Array.from({ length: 8000 }, (_, i) => `A${10000 + i} "Activity ${i}" 5d\n    preds NOT-THERE-${i} FS\n`).join("\n"));

function throughHead(...args: string[]) {
  const exitCode = join(scratch, "exit-code");
  const script = 'saved="$1"; shift; { "$@"; echo "$?" > "$saved"; } | head -1';
  const { stdout, stderr } = spawnSync("sh", ["-c", script, "sh", exitCode, process.execPath, MAIN, ...args], { encoding: "utf8" });
  return { status: Number(readFileSync(exitCode, "utf8")), stdout, stderr };
}

describe("only the first line of a long output is read", () => {
  for (const { args, status } of [
    { args: ["schedule", BIG], status: 0 },
    { args: ["export", "p6-xml", BIG], status: 0 },
    { args: ["check", BROKEN], status: 1 },
  ]) {
    test(`${args.slice(0, -1).join(" ")} keeps exit code ${status} and prints no crash`, () => {
      const whole = opencpm(...args);
      assert.equal(whole.status, status, whole.stderr);
      assert.ok(whole.stdout.length > MORE_THAN_A_PIPE_HOLDS, `${whole.stdout.length} bytes`);
      const firstLine = whole.stdout.slice(0, whole.stdout.indexOf("\n") + 1);
      assert.deepEqual(throughHead(...args), { status, stdout: firstLine, stderr: whole.stderr });
    });
  }
});

describe("an output with nowhere to go", () => {
  const withNoRoom = (...args: string[]) => {
    const script = 'saved="$1"; shift; ulimit -f 0; "$@" > "$saved"';
    const { status, stderr } = spawnSync("sh", ["-c", script, "sh", join(scratch, "saved"), process.execPath, MAIN, ...args], { encoding: "utf8" });
    return { status, stderr };
  };

  test("says standard output can't be written, and why, and exits 1", () => {
    const { status, stderr } = withNoRoom("schedule", CLINIC);
    assert.ok(stderr.endsWith("opencpm: standard output can't be written: file too large\n"), stderr);
    assert.doesNotMatch(stderr, /^ {3,}at /m);
    assert.equal(status, 1);
  });
});
