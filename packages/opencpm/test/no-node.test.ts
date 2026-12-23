import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { test } from "node:test";
import { calculate } from "../../lang/test/helpers/calculate.ts";
import { STAGED_FILE } from "../scripts/bundle.ts";
import { exportP6Xml, importP6Xml, parseProject, readProjectFolder } from "../src/index.ts";

const HELPER = join(import.meta.dirname, "helpers/no-node.ts");
const CLINIC = join(import.meta.dirname, "../../../examples/clinic");

test("with no process and no imports allowed, the staged file calculates, exports and imports examples/clinic as the source does", () => {
  const files = readProjectFolder(CLINIC);
  const child = spawnSync(process.execPath, ["--experimental-vm-modules", "--no-warnings", HELPER, STAGED_FILE], { input: JSON.stringify(files), encoding: "utf8" });
  assert.equal(child.status, 0, child.stderr);

  const { schedule } = parseProject(files);
  assert.ok(schedule);
  const { xml } = exportP6Xml(schedule);
  assert.ok(xml);
  const { read } = importP6Xml(xml);
  assert.ok(read);
  const fromSource = { calculated: calculate(schedule), xml, schedule: read.schedule, folderError: "readProjectFolder needs Node" };
  assert.deepStrictEqual(JSON.parse(child.stdout), JSON.parse(JSON.stringify(fromSource)));
});
