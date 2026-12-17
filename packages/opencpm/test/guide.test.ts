import assert from "node:assert/strict";
import { cpSync, mkdirSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { after, before, describe, test } from "node:test";
import { DIST } from "../scripts/bundle.ts";
import { criticalPathBlock, guideBlocks, runFromClinic, typeCheck, writeCheckConfig } from "./helpers/guide.ts";

const GUIDE = readFileSync(join(DIST, "README.md"), "utf8");
const PUBLIC_RUNTIME_NAMES = ["parseProject", "readProjectFolder", "calculate", "writeProject", "readSchedule", "importP6Xml", "exportP6Xml", "summarizeNotRead", "formatWorkTime", "diagnosticCodes", "VERSION"];

const folder = join(import.meta.dirname, "../../../.scratch/opencpm-guide");
const tsBlocks = guideBlocks(GUIDE)
  .filter(({ tag }) => tag === "ts" || tag === "ts run")
  .map((block, i) => ({ ...block, file: join(folder, `block-${i + 1}.ts`) }));

before(() => {
  rmSync(folder, { recursive: true, force: true });
  mkdirSync(join(folder, "node_modules"), { recursive: true });
  writeFileSync(join(folder, "package.json"), `${JSON.stringify({ private: true, type: "module" })}\n`);
  cpSync(DIST, join(folder, "node_modules/opencpm"), { recursive: true });
  symlinkSync(realpathSync(join(import.meta.dirname, "../node_modules/zod")), join(folder, "node_modules/zod"));
  writeCheckConfig(folder);
  for (const { file, code } of tsBlocks) writeFileSync(file, code);
});
after(() => rmSync(folder, { recursive: true, force: true }));

describe("the agent guide", () => {
  test("names every public function and value", () => {
    assert.deepEqual(PUBLIC_RUNTIME_NAMES.filter((name) => !GUIDE.includes(name)), []);
  });

  test("shows the page import from jsDelivr", () => {
    assert.ok(GUIDE.includes("https://cdn.jsdelivr.net/npm/opencpm/opencpm.mjs"));
  });

  test("has a ts run block that prints the critical path", () => {
    assert.doesNotThrow(() => criticalPathBlock(GUIDE));
  });

  test("every ts block type-checks against the staged opencpm.d.ts", () => {
    assert.ok(tsBlocks.length > 0);
    const { status, stdout, stderr } = typeCheck(folder);
    assert.equal(status, 0, stdout + stderr);
  });

  test("every ts run block runs against the staged opencpm.mjs from examples/clinic and exits 0", () => {
    for (const { tag, file } of tsBlocks.filter(({ tag }) => tag === "ts run")) {
      const { status, stderr } = runFromClinic(file);
      assert.equal(status, 0, `${tag} ${file}\n${stderr}`);
    }
  });
});
