import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { readProjectFolder } from "../src/readProjectFolder.ts";

const ROOT = join(import.meta.dirname, "../../..");
const README = readFileSync(join(ROOT, "README.md"), "utf8");

const shownFiles = [...README.matchAll(/^`([^`\n]+\.cpm)`\n\n```cpm\n([\s\S]*?)^```$/gm)]
  .map(([, path = "", source = ""]) => ({ path, source }))
  .sort((a, b) => (a.path < b.path ? -1 : 1));

const [, shownFolder = "", shownOutput = ""] = README.match(/^npx opencpm check (\S+)\n```\n\n```text\n([\s\S]*?)^```$/m) ?? [];
const exampleFolder = join(ROOT, "examples", shownFolder);

test("every cpm block in README is labeled with its file name", () => {
  assert.ok(shownFiles.length > 0);
  assert.equal(shownFiles.length, [...README.matchAll(/^```cpm$/gm)].length);
});

test("README's schedule files are the example folder, file for file", () => {
  assert.notEqual(shownFolder, "");
  assert.deepEqual(shownFiles, readProjectFolder(exampleFolder));
});

const opencpm = (...args: string[]) => spawnSync(process.execPath, [join(ROOT, "packages/opencpm/src/index.ts"), ...args], { encoding: "utf8" });

test("README's check output is what opencpm check prints for the example folder", () => {
  const { status, stdout, stderr } = opencpm("check", exampleFolder);
  assert.equal(stderr, "");
  assert.equal(status, 0);
  assert.equal(stdout, shownOutput);
});

test("the example folder's compiled.json, which README links to, is what opencpm compile prints for it", () => {
  const committed = join("examples", shownFolder, "compiled.json");
  assert.match(README, new RegExp(`\\]\\(${committed.replaceAll(".", "\\.")}\\)`));
  const { status, stdout } = opencpm("compile", exampleFolder);
  assert.equal(status, 0);
  assert.equal(
    readFileSync(join(ROOT, committed), "utf8"),
    stdout,
    `${committed} is out of date. Rebuild it: node packages/opencpm/src/index.ts compile ${join("examples", shownFolder)} > ${committed}`,
  );
});
