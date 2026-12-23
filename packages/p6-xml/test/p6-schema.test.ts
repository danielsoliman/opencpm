import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { clinicSchedule } from "./fixtures.ts";
import { DAY_OFF_WITHOUT_WORK_TIME_CPM_164, exportP6Xml, P6_SCHEMA, schemaProblems, unexpected } from "./p6Schema.ts";

const skip = P6_SCHEMA.kind === "absent" && P6_SCHEMA.reason;

function problemsWith(change: (xml: string) => string): string[] {
  assert.ok(P6_SCHEMA.kind === "found");
  return schemaProblems(P6_SCHEMA.path, [change(exportP6Xml(clinicSchedule()).xml)]);
}

const refusedFor = (message: string, change: (xml: string) => string) => {
  const problems = unexpected(problemsWith(change));
  assert.ok(problems.some((problem) => problem.includes(message)), `${message}\nnot in:\n${problems.join("\n")}`);
};

test("P6's schema refuses an export with a required element missing, out of order or misspelled, in xmllint's words", { skip }, () => {
  refusedFor("Element 'ValueObjectId': This element is not expected. Expected is ( TypeObjectId ).", (xml) => xml.replace(/<TypeObjectId>\d+<\/TypeObjectId>/, ""));
  refusedFor("Element 'ProjectList'", (xml) => xml.replace(/<ProjectList>[\s\S]*?<\/ProjectList>/, "<ProjectList/>"));
  refusedFor("Element 'Id': This element is not expected.", (xml) => xml.replace(/(<Id>[^<]*<\/Id>)\s*(<Name>[^<]*<\/Name>)(?=\s*<ObjectId>)/, "$2$1"));
  refusedFor("[facet 'enumeration'] The value 'Task' is not an element of the set", (xml) => xml.replace("<Type>Task Dependent</Type>", "<Type>Task</Type>"));
  refusedFor("No matching global declaration available", (xml) => xml.replace("/P6/V18.8.1/", "/P6/V99/"));
});

test("a day off without a WorkTime is still the one problem let through; when CPM-164 is settled, drop DAY_OFF_WITHOUT_WORK_TIME_CPM_164", { skip }, () => {
  const problems = problemsWith((xml) => xml);
  assert.ok(problems.length > 0, "no export needs the exception any more");
  assert.ok(problems.every((problem) => problem.endsWith(DAY_OFF_WITHOUT_WORK_TIME_CPM_164)), problems.join("\n"));
});

test("every test exports through p6Schema.ts, so every export is checked", () => {
  const importers = readdirSync(import.meta.dirname, { recursive: true, encoding: "utf8" })
    .filter((path) => path.endsWith(".ts"))
    .filter((path) => /from "[./]+\/src\/(write|index)\.ts"/.test(readFileSync(join(import.meta.dirname, path), "utf8")));
  assert.deepEqual(importers, ["p6Schema.ts"]);
});

test("Oracle's schema never enters this repo", () => {
  assert.equal(execFileSync("git", ["ls-files", "--cached", "--others", "--exclude-standard", ":/*.xsd"], { cwd: import.meta.dirname, encoding: "utf8" }), "");
});
