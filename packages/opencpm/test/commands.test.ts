import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { describe, test } from "node:test";
import { COMMANDS, helpText, usageLine } from "../src/commands.ts";

const SOURCE = join(import.meta.dirname, "../src/index.ts");
const CLINIC = join(import.meta.dirname, "../../../examples/clinic");
const A_FILE = join(CLINIC, "project.cpm");

const opencpm = (...args: string[]) => {
  const { status, stdout, stderr } = spawnSync(process.execPath, [SOURCE, ...args], { encoding: "utf8" });
  return { status, stdout, stderr };
};

describe("the help", () => {
  const lines = helpText().split("\n");

  test("is Usage:, then one line per command in list order, each with its usage line and summary", () => {
    assert.equal(lines[0], "Usage:");
    assert.equal(lines.at(-1), "");
    const commandLines = lines.slice(1, -1);
    assert.equal(commandLines.length, COMMANDS.length);
    COMMANDS.forEach((entry, i) => {
      const line = commandLines[i] ?? "";
      assert.ok(line.startsWith(`  ${usageLine(entry)} `), line);
      assert.ok(line.endsWith(entry.summary), line);
    });
  });

  test("starts every summary in one column, 3 spaces after the longest usage line", () => {
    const longest = Math.max(...COMMANDS.map((entry) => usageLine(entry).length));
    const columns = COMMANDS.map((entry, i) => (lines[i + 1] ?? "").lastIndexOf(entry.summary));
    assert.deepEqual(new Set(columns), new Set([2 + longest + 3]));
  });
});

describe("arguments the command line refuses", () => {
  const refused = {
    "no arguments": [],
    "an unknown command": ["calculate", CLINIC],
    "an unknown format": ["export", "xer", CLINIC],
    "too few arguments": ["check"],
    "too many arguments": ["--version", "extra"],
    "an empty folder argument": ["check", ""],
    "an empty file argument": ["import", "p6-xml", "", join(CLINIC, "new")],
  } satisfies Record<string, string[]>;

  for (const [what, args] of Object.entries(refused)) {
    test(`${what} prints the help to standard error, nothing to standard output, and exits 2`, () => {
      assert.deepEqual(opencpm(...args), { status: 2, stdout: "", stderr: helpText() });
    });
  }
});

test("check, schedule and export p6-xml refuse a path that isn't a folder", () => {
  const folderCommands = COMMANDS.filter((entry) => entry.arguments.some((argument) => argument.kind === "existing-folder"));
  assert.deepEqual(
    folderCommands.map((entry) => entry.name),
    ["check", "schedule", "export p6-xml"],
  );
  for (const entry of folderCommands) {
    assert.deepEqual(opencpm(...entry.name.split(" "), A_FILE), { status: 2, stdout: "", stderr: `opencpm: ${A_FILE} is not a folder\n` }, entry.name);
  }
});
