import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { after, describe, test } from "node:test";
import { compile, parseProject } from "@batten/lang";

const MAIN = join(import.meta.dirname, "../src/main.ts");
const SAMPLE = join(import.meta.dirname, "sample");

const batten = (...args: string[]) => {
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

const SAMPLE_CHECK = `activities.batten:1 B0605 M1000 has no predecessors
activities.batten:27 B0606 M1090 has no successors
Finish: 2027-02-26 16:00
Activities: 10
Critical path:
  ID     Start             Finish            Float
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

describe("batten check", () => {
  test("on the ten-activity sample prints diagnostics, finish, count and critical path, and exits 0", () => {
    const { status, stdout, stderr } = batten("check", SAMPLE);
    assert.equal(stdout, SAMPLE_CHECK);
    assert.equal(stderr, "");
    assert.equal(status, 0);
  });

  test("with an error prints it as file:line code message and exits 1", () => {
    const folder = sampleCopy("check-error");
    writeFileSync(join(folder, "activities.batten"), readFileSync(join(SAMPLE, "activities.batten"), "utf8") + UNKNOWN_PREDECESSOR);
    const { status, stdout } = batten("check", folder);
    assert.equal(stdout, "activities.batten:30 B0601 Unknown predecessor A9999\n");
    assert.equal(status, 1);
  });

  test("skips node_modules and .git, and files that aren't .batten", () => {
    const folder = sampleCopy("skipped");
    for (const skipped of ["node_modules/pkg", ".git"]) {
      mkdirSync(join(folder, skipped), { recursive: true });
      writeFileSync(join(folder, skipped, "broken.batten"), "not batten at all\n");
    }
    writeFileSync(join(folder, "notes.txt"), "not batten at all\n");
    const { status, stdout } = batten("check", folder);
    assert.equal(stdout, SAMPLE_CHECK);
    assert.equal(status, 0);
  });
});

describe("batten compile", () => {
  test("writes exactly what compile() returns for the same files, and the warnings to standard error", () => {
    const files = ["project.batten", "calendars/5day.batten", "activities.batten"].map((path) => ({
      path,
      source: readFileSync(join(SAMPLE, path), "utf8"),
    }));
    const { schedule } = parseProject(files);
    assert.ok(schedule);
    const { status, stdout, stderr } = batten("compile", SAMPLE);
    assert.equal(stdout, `${JSON.stringify(compile(schedule), null, 2)}\n`);
    assert.equal(stderr, "activities.batten:1 B0605 M1000 has no predecessors\nactivities.batten:27 B0606 M1090 has no successors\n");
    assert.equal(status, 0);
  });

  test("with an error writes nothing to standard output, the diagnostics to standard error, and exits 1", () => {
    const folder = sampleCopy("compile-error");
    writeFileSync(join(folder, "activities.batten"), readFileSync(join(SAMPLE, "activities.batten"), "utf8") + UNKNOWN_PREDECESSOR);
    const { status, stdout, stderr } = batten("compile", folder);
    assert.equal(stdout, "");
    assert.equal(stderr, "activities.batten:30 B0601 Unknown predecessor A9999\n");
    assert.equal(status, 1);
  });
});
