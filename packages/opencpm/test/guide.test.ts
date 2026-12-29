import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, mkdirSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { after, before, describe, test } from "node:test";
import { DIST } from "../scripts/bundle.ts";
import { P6_EXPORT, criticalPathBlock, guideBlocks, runFromClinic, typeCheck, writeCheckConfig } from "./helpers/guide.ts";

const GUIDE = readFileSync(join(DIST, "README.md"), "utf8");
const CLINIC = join(import.meta.dirname, "../../../examples/clinic");
const PUBLIC_RUNTIME_NAMES = ["parseProject", "readProjectFolder", "calculate", "writeProject", "readSchedule", "importP6Xml", "compareWithP6", "exportP6Xml", "summarizeNotRead", "formatWorkTime", "diagnosticCodes", "VERSION"];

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

  test("prints why a P6 file couldn't be imported before it stops, and says a thrown error is a bug", () => {
    assert.ok(
      GUIDE.includes(`const imported = importP6Xml(exported.xml);
for (const diagnostic of imported.diagnostics) console.error(diagnostic.code, diagnostic.message);
if (!imported.read) process.exit(1);
`),
    );
    assert.ok(GUIDE.includes("An error thrown on a file's text is a bug in OpenCPM."));
    assert.ok(!GUIDE.includes("It throws when the file isn't a P6 project it can read."));
  });

  test("says what an import's message names, and what its place in the P6 file looks like", () => {
    assert.ok(GUIDE.includes("Show the user the message: it names the activity, calendar or code as P6 does, and what's wrong with it. `where.path` is the place in the P6 file, such as `Project.Activity[3].PlannedDuration`, or empty when the problem is the whole file."));
  });

  test("every ts block type-checks against the staged opencpm.d.ts", () => {
    assert.ok(tsBlocks.length > 0);
    const { status, stdout, stderr } = typeCheck(folder);
    assert.equal(status, 0, stdout + stderr);
  });

  test("every ts run block runs against the staged opencpm.mjs from examples/clinic and exits 0", () => {
    for (const { tag, file } of tsBlocks.filter(({ tag }) => tag === "ts run")) {
      const { status, stderr } = runFromClinic(file, P6_EXPORT);
      assert.equal(status, 0, `${tag} ${file}\n${stderr}`);
    }
  });

  test("the level of effort script prints its dates and what sets its finish", () => {
    const block = tsBlocks.find(({ code }) => code.includes("finishSetBy"));
    assert.ok(block);
    const project = join(folder, "level-of-effort");
    cpSync(CLINIC, project, { recursive: true });
    writeFileSync(join(project, "crane.cpm"), 'L1000 "Tower Crane" level-of-effort\n    preds A1010 SS, A1040 FF\n');
    const { status, stdout } = spawnSync(process.execPath, [block.file], { cwd: project, encoding: "utf8" });
    assert.equal(status, 0);
    assert.equal(stdout, "L1000  2027-01-04T07:00  2027-01-20T16:00  finish set by A1040 FF\n");
  });

  describe("the script that compares a P6 file's dates", () => {
    const script = () => {
      const block = tsBlocks.find(({ code }) => code.includes("compareWithP6(read)"));
      assert.ok(block);
      return block.file;
    };

    test("matches every activity of the clinic's P6 export", () => {
      const { stdout } = runFromClinic(script(), P6_EXPORT);
      assert.equal(stdout, "6 of 6 activities match\n");
    });

    const afterEdit = (pattern: RegExp, replacement: string) => {
      const xml = readFileSync(P6_EXPORT, "utf8");
      const edited = xml.replace(pattern, replacement);
      assert.notEqual(edited, xml);
      const changed = join(folder, "changed.xml");
      writeFileSync(changed, edited);
      return runFromClinic(script(), changed).stdout.trimEnd().split("\n");
    };

    test("shows the footings' duration changed since P6 last scheduled it, and nothing else", () => {
      assert.deepEqual(afterEdit(/(<Id>A1020<\/Id>[\s\S]*?<PlannedDuration>)48\.0/, "$180.0"), [
        "5 of 6 activities match",
        "A1020: P6's dates don't fit { kind: 'duration', scheduleMinutes: 4800, p6Minutes: 2880 }",
      ]);
    });

    test("shows both dates, and how many activities it may have thrown off, where a relationship was deleted", () => {
      const intoPlumbing = /<Relationship>(?:(?!<\/Relationship>)[\s\S])*<SuccessorActivityObjectId>2837329<[\s\S]*?<\/Relationship>/;
      const lines = afterEdit(intoPlumbing, "");
      assert.ok(lines.includes("A1030: earlyStart is 2027-01-08T07:00 in P6, 2027-01-04T07:00 in OpenCPM"));
      assert.ok(lines.includes("A1030: may have thrown off 2 more"));
    });

    test("shows both durations where only At Completion differs", () => {
      assert.deepEqual(afterEdit(/(?=<Id>A1020<\/Id>)/, "<AtCompletionDuration>56.0</AtCompletionDuration>"), [
        "5 of 6 activities match",
        "A1020: atCompletion is 56h in P6, 48h in OpenCPM",
        "A1020: may have thrown off 0 more",
      ]);
    });
  });
});
