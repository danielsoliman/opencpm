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

const REDIRECTS = { "standard output": '> "$saved"', "standard error": '2> "$saved"', both: '> "$saved" 2>&1' } as const;
type Limited = { readonly blocks: 0 | 1; readonly saved: keyof typeof REDIRECTS };

function withLimitedSpace({ blocks, saved }: Limited, ...args: string[]) {
  const file = join(scratch, "saved");
  const script = `saved="$1"; shift; ulimit -f ${blocks}; "$@" ${REDIRECTS[saved]}`;
  const { status, stdout, stderr } = spawnSync("sh", ["-c", script, "sh", file, process.execPath, MAIN, ...args], { encoding: "utf8", maxBuffer: 2 ** 26 });
  return { status, stdout, stderr, saved: readFileSync(file, "utf8") };
}

describe("an output with nowhere to go", () => {
  test("says standard output can't be written, and why, and exits 1", () => {
    const { status, stderr } = withLimitedSpace({ blocks: 0, saved: "standard output" }, "schedule", CLINIC);
    assert.ok(stderr.endsWith("opencpm: standard output can't be written: file too large\n"), stderr);
    assert.doesNotMatch(stderr, /^ {3,}at /m);
    assert.equal(status, 1);
  });
});

describe("an output that runs out of space partway", () => {
  for (const args of [
    ["schedule", BIG],
    ["export", "p6-xml", BIG],
    ["check", BIG],
  ]) {
    test(`${args.slice(0, -1).join(" ")} says standard output can't be written, and why, and exits 1`, () => {
      const whole = opencpm(...args);
      assert.equal(whole.status, 0, whole.stderr);
      const { status, stderr, saved } = withLimitedSpace({ blocks: 1, saved: "standard output" }, ...args);
      assert.ok(saved.length > 0 && saved.length < whole.stdout.length, `${saved.length} of ${whole.stdout.length} characters saved`);
      assert.equal(stderr, `${whole.stderr}opencpm: standard output can't be written: file too large\n`);
      assert.equal(status, 1);
    });
  }

  test("warnings cut off in a saved standard error make the command exit 1, with the schedule still whole", () => {
    const whole = opencpm("schedule", BIG);
    const { status, stdout, saved } = withLimitedSpace({ blocks: 1, saved: "standard error" }, "schedule", BIG);
    assert.ok(saved.length > 0 && saved.length < whole.stderr.length, `${saved.length} of ${whole.stderr.length} characters saved`);
    assert.equal(stdout, whole.stdout);
    assert.equal(status, 1);
  });

  test("warnings and schedule saved to one file that runs out of space exit 1", () => {
    const { status, saved } = withLimitedSpace({ blocks: 1, saved: "both" }, "schedule", BIG);
    assert.ok(saved.length > 0 && opencpm("schedule", BIG).stderr.startsWith(saved), saved);
    assert.equal(status, 1);
  });
});
