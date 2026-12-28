import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { after, describe, test } from "node:test";
import { calculate } from "../../lang/test/helpers/calculate.ts";
import { parseProject, type Schedule } from "@opencpm/lang";
import { inRed, passedExpectedFinishBlock } from "../src/redWarnings.ts";

const MAIN = join(import.meta.dirname, "../src/index.ts");

const scratch = join(import.meta.dirname, "../../../.scratch/red-warnings-test");
rmSync(scratch, { recursive: true, force: true });
after(() => rmSync(scratch, { recursive: true, force: true }));

const PROJECT = `project "Clinic"
    id CLINIC
    start 2027-01-04
    data-date 2027-03-15
    calendar 5day
    out-of-sequence retained-logic
`;

const FIVE_DAY = `calendar 5day "Standard"
    hours-per-day 8
    mon-fri 08:00-16:00
`;

const ONE = `wbs UTIL "Utilities"

A2100 "Install Underground Utilities" 15d
    progress started 2027-02-22 expected-finish 2027-03-12
`;

const THREE = `${ONE}
A2050 "Test" 2d
    progress started 2027-03-01 expected-finish 2027-03-15 00:00

A2090 "Install Storm Drain" 10d
    progress started 2027-03-01 expected-finish 2027-03-12

A2400 "Backfill" 5d
    progress started 2027-03-01 expected-finish 2027-03-19
`;

const ONE_BLOCK = `WARNING: 1 activity isn't complete, and its Expected Finish isn't after the data date, 2027-03-15 00:00
  A2100  Install Underground Utilities  2027-03-12 16:00  utilities.cpm:3
An activity here has 0 days remaining, so unfinished work looks finished. Get a new date from the field, or mark it complete.
`;

const THREE_BLOCK = `WARNING: 3 activities aren't complete, and their Expected Finish isn't after the data date, 2027-03-15 00:00
  A2090  Install Storm Drain            2027-03-12 16:00  utilities.cpm:9
  A2100  Install Underground Utilities  2027-03-12 16:00  utilities.cpm:3
  A2050  Test                           2027-03-15 00:00  utilities.cpm:6
An activity here has 0 days remaining, so unfinished work looks finished. Get a new date from the field, or mark it complete.
`;

const filesWith = (utilities: string) => ({ "project.cpm": PROJECT, "5day.cpm": FIVE_DAY, "utilities.cpm": utilities });

function scheduleWith(utilities: string): Schedule {
  const { schedule, diagnostics } = parseProject(Object.entries(filesWith(utilities)).map(([path, source]) => ({ path, source })));
  assert.deepEqual(diagnostics, []);
  assert.ok(schedule);
  return schedule;
}

function folderWith(name: string, utilities: string): string {
  const folder = join(scratch, name);
  mkdirSync(folder, { recursive: true });
  for (const [path, source] of Object.entries(filesWith(utilities))) writeFileSync(join(folder, path), source);
  return folder;
}

function opencpm(...args: string[]) {
  const { status, stdout, stderr } = spawnSync(process.execPath, [MAIN, ...args], { encoding: "utf8" });
  return { status, stdout, stderr };
}

const textOf = (lines: readonly string[]) => lines.map((line) => `${line}\n`).join("");

describe("the block for an expected finish that isn't after the data date", () => {
  test("names the one activity", () => {
    assert.equal(textOf(passedExpectedFinishBlock(scheduleWith(ONE))), ONE_BLOCK);
  });

  test("names every one, by date and then Activity ID", () => {
    assert.equal(textOf(passedExpectedFinishBlock(scheduleWith(THREE))), THREE_BLOCK);
  });

  test("leaves off the file and line when the schedule didn't come from .cpm text", () => {
    const { activities, ...rest } = scheduleWith(ONE);
    const withoutSource = { ...rest, activities: activities.map(({ source: _, ...activity }) => activity) } as Schedule;
    assert.equal(passedExpectedFinishBlock(withoutSource)[1], "  A2100  Install Underground Utilities  2027-03-12 16:00");
  });

  test("keeps a name with a line break on one line", () => {
    const block = passedExpectedFinishBlock(scheduleWith(ONE.replace("Install Underground", "Install\\nUnderground")));
    assert.equal(textOf(block), ONE_BLOCK);
  });

  test("isn't there when every date is after the data date", () => {
    assert.deepEqual(passedExpectedFinishBlock(scheduleWith(ONE.replace("2027-03-12", "2027-03-19"))), []);
  });
});

describe("red", () => {
  const lines = ["WARNING: one", "two"];
  const red = ["\u001b[31mWARNING: one\u001b[39m", "\u001b[31mtwo\u001b[39m"];

  test("in a terminal", () => {
    assert.deepEqual(inRed(lines, { isTTY: true }, {}), red);
    assert.deepEqual(inRed(lines, { isTTY: true }, { NO_COLOR: "" }), red);
  });

  test("not in a file or another program, and not when NO_COLOR is set", () => {
    assert.deepEqual(inRed(lines, {}, {}), lines);
    assert.deepEqual(inRed(lines, { isTTY: false }, {}), lines);
    assert.deepEqual(inRed(lines, { isTTY: true }, { NO_COLOR: "1" }), lines);
  });
});

describe("criterion 13: check and schedule", () => {
  test("check prints the block first, in place of the one-line warnings, and exits 0", () => {
    const { status, stdout, stderr } = opencpm("check", folderWith("check", THREE));
    assert.deepEqual({ status, stderr }, { status: 0, stderr: "" });
    assert.ok(stdout.startsWith(`${THREE_BLOCK}utilities.cpm:3 C0605 A2100 has no predecessors\n`), stdout);
    assert.ok(!stdout.includes("C0705"), stdout);
  });

  test("schedule prints the block first on standard error, and only the JSON on standard output", () => {
    const { status, stdout, stderr } = opencpm("schedule", folderWith("schedule", ONE));
    assert.equal(status, 0);
    assert.equal(stderr, `${ONE_BLOCK}utilities.cpm:3 C0605 A2100 has no predecessors\nutilities.cpm:3 C0606 A2100 has no successors\n`);
    assert.deepEqual(JSON.parse(stdout), JSON.parse(JSON.stringify(calculate(scheduleWith(ONE)))));
    assert.match(stdout, /A2100 isn't complete, and its expected finish, 2027-03-12 16:00, isn't after the data date/);
  });

  test("an expected finish that logic holds it past is an ordinary line", () => {
    const held = `A1 "Holds it" 10d\n\nA2 "Held" 5d\n    preds A1 FF\n    progress started 2027-03-01 expected-finish 2027-03-19\n`;
    const { status, stdout } = opencpm("check", folderWith("held", held));
    assert.equal(status, 0);
    assert.ok(stdout.includes("utilities.cpm:3 C0706 A2 can't finish by its expected finish, 2027-03-19 16:00: logic or a start constraint holds it to 2027-03-26 16:00\n"), stdout);
    assert.ok(!stdout.includes("WARNING"), stdout);
  });

  test("an error prints alone, and the command fails", () => {
    const { status, stdout } = opencpm("check", folderWith("error", `${ONE}\nA2200 "Drain" 1d\n    preds A9999 FS\n`));
    assert.deepEqual({ status, stdout }, { status: 1, stdout: "utilities.cpm:6 C0601 Unknown predecessor A9999\n" });
  });
});
