import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, globSync, readFileSync } from "node:fs";
import { join } from "node:path";

const REPO = join(import.meta.dirname, "..");
const CLAUDE_MD = readFileSync(join(REPO, "CLAUDE.md"), "utf8");
const PLANNED = /\(planned, CPM-\d+\)/;

const packagesSection = CLAUDE_MD.split(/^## /m).find((section) => section.startsWith("Packages\n")) ?? "";
const packageRows = packagesSection
  .split("\n")
  .filter((line) => line.startsWith("|"))
  .slice(2)
  .map((row) => ({ name: row.split("|")[1].replaceAll("`", "").trim(), planned: PLANNED.test(row) }));

const existingPackages = globSync("packages/*/package.json", { cwd: REPO }).map((path) => JSON.parse(readFileSync(join(REPO, path), "utf8")).name);

const pathsAfterArrows = [...CLAUDE_MD.matchAll(/→([^→\n]*)/g)]
  .flatMap(([, afterArrow]) => [...afterArrow.matchAll(/`([^`\s]+)`/g)])
  .map(([, code]) => code)
  .filter((code) => code.includes("/") || /\.\w+$/.test(code));

test("the package table lists every package in packages/, and marks any other (planned, CPM-n)", () => {
  const listedAsExisting = packageRows.filter(({ planned }) => !planned).map(({ name }) => name);
  assert.deepEqual(listedAsExisting.sort(), existingPackages.sort());
});

test("every path after a → exists", () => {
  assert.ok(pathsAfterArrows.length > 0);
  assert.deepEqual(pathsAfterArrows.filter((path) => !existsSync(join(REPO, path))), []);
});
