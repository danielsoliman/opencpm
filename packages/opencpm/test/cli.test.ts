import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { after, describe, test } from "node:test";
import { parseProject } from "@opencpm/lang";
import { calculate } from "../../lang/test/helpers/calculate.ts";

const MAIN = join(import.meta.dirname, "../src/index.ts");
const SAMPLE = join(import.meta.dirname, "sample");

const opencpm = (...args: string[]) => {
  const { status, stdout, stderr } = spawnSync(process.execPath, [MAIN, ...args], { encoding: "utf8" });
  return { status, stdout, stderr };
};

const scratch = join(import.meta.dirname, "../../../.scratch/cli-test");
rmSync(scratch, { recursive: true, force: true });
after(() => rmSync(scratch, { recursive: true, force: true }));

function sampleCopy(name: string): string {
  const folder = join(scratch, name);
  cpSync(SAMPLE, folder, { recursive: true });
  return folder;
}

const SAMPLE_CHECK = `activities.cpm:1 C0605 M1000 has no predecessors
activities.cpm:27 C0606 M1090 has no successors
Finish: 2027-02-26 16:00
Activities: 10
Critical path:
  ID     Start             Finish            Total Float
  M1000  2027-01-04 07:00  2027-01-04 07:00  0d
  A1010  2027-01-04 07:00  2027-01-08 16:00  0d
  A1020  2027-01-11 07:00  2027-01-14 16:00  0d
  A1040  2027-01-15 07:00  2027-01-21 16:00  0d
  A1050  2027-01-22 07:00  2027-01-26 16:00  0d
  A1060  2027-01-27 07:00  2027-02-09 16:00  0d
  A1070  2027-02-10 07:00  2027-02-16 16:00  0d
  A1080  2027-02-17 07:00  2027-02-26 16:00  0d
  M1090  2027-02-26 16:00  2027-02-26 16:00  0d
`;

const UNKNOWN_PREDECESSOR = `
A1100 "Punch List" 5d
    preds A9999 FS
`;

describe("opencpm check", () => {
  test("on the ten-activity sample prints diagnostics, finish, count and critical path, and exits 0", () => {
    const { status, stdout, stderr } = opencpm("check", SAMPLE);
    assert.equal(stdout, SAMPLE_CHECK);
    assert.equal(stderr, "");
    assert.equal(status, 0);
  });

  test("with an error prints it as file:line code message and exits 1", () => {
    const folder = sampleCopy("check-error");
    writeFileSync(join(folder, "activities.cpm"), readFileSync(join(SAMPLE, "activities.cpm"), "utf8") + UNKNOWN_PREDECESSOR);
    const { status, stdout } = opencpm("check", folder);
    assert.equal(stdout, "activities.cpm:30 C0601 Unknown predecessor A9999\n");
    assert.equal(status, 1);
  });

  test("skips node_modules and .git, and files that aren't .cpm", () => {
    const folder = sampleCopy("skipped");
    for (const skipped of ["node_modules/pkg", ".git"]) {
      mkdirSync(join(folder, skipped), { recursive: true });
      writeFileSync(join(folder, skipped, "broken.cpm"), "not OpenCPM at all\n");
    }
    writeFileSync(join(folder, "notes.txt"), "not OpenCPM at all\n");
    const { status, stdout } = opencpm("check", folder);
    assert.equal(stdout, SAMPLE_CHECK);
    assert.equal(status, 0);
  });
});

describe("opencpm schedule", () => {
  test("writes exactly what calculate() returns for the same files, and the warnings to standard error", () => {
    const files = ["project.cpm", "calendars/5day.cpm", "activities.cpm"].map((path) => ({
      path,
      source: readFileSync(join(SAMPLE, path), "utf8"),
    }));
    const { schedule } = parseProject(files);
    assert.ok(schedule);
    const { status, stdout, stderr } = opencpm("schedule", SAMPLE);
    assert.equal(stdout, `${JSON.stringify(calculate(schedule), null, 2)}\n`);
    assert.equal(stderr, "activities.cpm:1 C0605 M1000 has no predecessors\nactivities.cpm:27 C0606 M1090 has no successors\n");
    assert.equal(status, 0);
  });

  test("with an error writes nothing to standard output, the diagnostics to standard error, and exits 1", () => {
    const folder = sampleCopy("schedule-error");
    writeFileSync(join(folder, "activities.cpm"), readFileSync(join(SAMPLE, "activities.cpm"), "utf8") + UNKNOWN_PREDECESSOR);
    const { status, stdout, stderr } = opencpm("schedule", folder);
    assert.equal(stdout, "");
    assert.equal(stderr, "activities.cpm:30 C0601 Unknown predecessor A9999\n");
    assert.equal(status, 1);
  });

  test("with dates past the year 9999 writes nothing to standard output, names the activity and exits 1", () => {
    const folder = sampleCopy("schedule-past-9999");
    writeFileSync(join(folder, "activities.cpm"), readFileSync(join(SAMPLE, "activities.cpm"), "utf8") + `\nA1100 "Punch List" 5000000d\n    preds M1090 FS\n`);
    const { status, stdout, stderr } = opencpm("schedule", folder);
    assert.equal(stdout, "");
    assert.equal(stderr, "activities.cpm:30 C0803 The calculation runs past the year 9999 at A1100: check its duration, lags, calendar and constraint\n");
    assert.equal(status, 1);
  });
});
