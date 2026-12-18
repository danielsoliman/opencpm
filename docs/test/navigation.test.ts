import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import { test } from "node:test";
import { DOCS, generatedFiles } from "../gen/generate.ts";
import { navigationPages } from "../gen/pages.ts";
import { HANDWRITTEN } from "./samples.ts";

const PAGE = /\.mdx?$/;
const pageFilesOnDisk = readdirSync(DOCS, { recursive: true, encoding: "utf8" })
  .filter((path) => !path.split("/").includes("node_modules") && PAGE.test(path))
  .sort();
const pagesOnDisk = pageFilesOnDisk.map((path) => path.replace(PAGE, "")).sort();

test("docs.json lists every page in docs/ exactly once, and no page that isn't there", () => {
  const listed = navigationPages();
  assert.deepEqual([...listed].sort(), pagesOnDisk);
  assert.equal(new Set(listed).size, listed.length);
});

test("every page in docs/ is generated or listed as hand-written, never both", () => {
  const generated = Object.keys(generatedFiles()).filter((path) => PAGE.test(path));
  assert.deepEqual([...generated, ...HANDWRITTEN].sort(), pageFilesOnDisk);
});
