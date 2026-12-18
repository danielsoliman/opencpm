import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { readProjectFolder } from "../src/readProjectFolder.ts";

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
