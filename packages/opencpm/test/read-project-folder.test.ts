import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { parseProject, writeProject, type Schedule } from "@opencpm/lang";
import { canonical } from "@opencpm/lang/testing";
import { checkEvery, randomNamedSchedule, textOf } from "../../lang/test/helpers/randomNamedSchedule.ts";
import { readProjectFolder } from "../src/readProjectFolder.ts";

const SCRATCH = join(import.meta.dirname, "../../../.scratch");
const CLINIC = join(import.meta.dirname, "../../../examples/clinic");

test("readProjectFolder returns every .cpm file under the folder, sorted by path, with its text", () => {
  const paths = ["calendars/5day.cpm", "codes/Trade.cpm", "foundations.cpm", "project.cpm"];
  assert.deepEqual(
    readProjectFolder(CLINIC),
    paths.map((path) => ({ path, source: readFileSync(join(CLINIC, path), "utf8") })),
  );
});

test("readProjectFolder refuses a path that doesn't exist", () => {
  assert.throws(() => readProjectFolder("examples/missing"), { message: "examples/missing is not a folder" });
});

test("readProjectFolder refuses a file", () => {
  const file = join(CLINIC, "project.cpm");
  assert.throws(() => readProjectFolder(file), { message: `${file} is not a folder` });
});

const asAMacCompares = (path: string) => path.normalize("NFC").toUpperCase().toLowerCase();

function sharesAFolderOnAMacCpm170(schedule: Schedule): boolean {
  const paths = writeProject(schedule).flatMap(({ path }) => path.split("/").map((_, i, parts) => parts.slice(0, i + 1).join("/")));
  return new Set(paths.map(asAMacCompares)).size < new Set(paths.map((path) => path.toLowerCase())).size;
}

test("a random schedule with odd names, WBS and codes, written to a folder, reads back the same", async () => {
  mkdirSync(SCRATCH, { recursive: true });
  const scratch = mkdtempSync(join(SCRATCH, "random-projects-"));
  try {
    await checkEvery(randomNamedSchedule.filter((schedule) => !sharesAFolderOnAMacCpm170(schedule)), 300, (schedule) => {
      const folder = mkdtempSync(join(scratch, "project-"));
      for (const { path, source } of writeProject(schedule)) {
        mkdirSync(dirname(join(folder, path)), { recursive: true });
        writeFileSync(join(folder, path), source);
      }
      const { schedule: again, diagnostics } = parseProject(readProjectFolder(folder));
      assert.deepEqual(diagnostics, [], textOf(schedule));
      assert.ok(again);
      assert.deepEqual(canonical(again), canonical(schedule), textOf(schedule));
    });
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
});
