import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { COMMITTED_REPORT, FRESH_REPORT, JOINED_TYPES } from "../scripts/bundle.ts";

test("the committed API report is what API Extractor writes today (run pnpm --filter ./packages/opencpm api-report)", () => {
  assert.equal(readFileSync(COMMITTED_REPORT, "utf8"), readFileSync(FRESH_REPORT, "utf8"));
});

test("the report and the joined types use LF line endings, like every other file", () => {
  for (const file of [COMMITTED_REPORT, FRESH_REPORT, JOINED_TYPES]) assert.equal(readFileSync(file, "utf8").includes("\r"), false, file);
});

test("every forgotten export in the report is a zod schema behind a public type", () => {
  const forgotten = [...readFileSync(FRESH_REPORT, "utf8").matchAll(/ae-forgotten-export\) The symbol "([^"]+)"/g)].map(([, name]) => name);
  assert.ok(forgotten.length > 0);
  assert.deepEqual(forgotten.filter((name) => !name?.endsWith("Schema")), []);
});

test("the joined opencpm.d.ts imports only zod and names no workspace package", () => {
  const types = readFileSync(JOINED_TYPES, "utf8");
  assert.deepEqual([...types.matchAll(/^(?:import|export)\b[^;]*?\bfrom\s*['"]([^'"]+)['"]/gm)].map(([, from]) => from), ["zod"]);
  assert.equal(/\bimport\(/.test(types), false);
  assert.equal(types.includes("@opencpm/"), false);
});
