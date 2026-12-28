import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { calculate } from "../../lang/test/helpers/calculate.ts";
import { STAGED_FILE } from "../scripts/bundle.ts";
import { compareWithP6, exportP6Xml, importP6Xml, parseProject, readProjectFolder } from "../src/index.ts";

const HELPER = join(import.meta.dirname, "helpers/no-node.ts");
const CLINIC = join(import.meta.dirname, "../../../examples/clinic");
const P6_EXPORT = join(import.meta.dirname, "../../p6-xml/test/clinic-from-p6.xml");

test("with no process and no imports allowed, the staged file calculates, exports and imports examples/clinic, and compares its P6 export's dates, as the source does", () => {
  const files = readProjectFolder(CLINIC);
  const p6Xml = readFileSync(P6_EXPORT, "utf8");
  const child = spawnSync(process.execPath, ["--experimental-vm-modules", "--no-warnings", HELPER, STAGED_FILE], { input: JSON.stringify({ files, p6Xml }), encoding: "utf8" });
  assert.equal(child.status, 0, child.stderr);

  const { schedule } = parseProject(files);
  assert.ok(schedule);
  const { xml } = exportP6Xml(schedule);
  assert.ok(xml);
  const { read } = importP6Xml(xml);
  assert.ok(read);
  const { read: fromP6 } = importP6Xml(p6Xml);
  assert.ok(fromP6);
  const comparison = compareWithP6(fromP6);
  assert.equal(comparison.filter(({ result }) => result === "matches").length, 6);
  const fromSource = { calculated: calculate(schedule), xml, schedule: read.schedule, comparison, folderError: "readProjectFolder needs Node" };
  assert.deepStrictEqual(JSON.parse(child.stdout), JSON.parse(JSON.stringify(fromSource)));
});
