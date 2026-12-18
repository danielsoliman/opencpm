import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { published, REPO } from "../gen/pages.ts";
import { readFrontMatter } from "../gen/parts.ts";
import { readPage } from "./samples.ts";

const { description, homepage } = published();
const readme = readFileSync(join(REPO, "README.md"), "utf8");
const guide = readFileSync(join(REPO, "packages/opencpm/README.md"), "utf8");

test("the landing page and README describe OpenCPM in the package's own sentence", () => {
  assert.equal(readFrontMatter(readPage("index.mdx")).description, description);
  assert.ok(readme.includes(`\n${description}\n`));
});

test("the description spells out CPM and names Primavera P6 and P6 XML", () => {
  for (const phrase of ["CPM (critical path method)", "Primavera P6", "P6 XML"]) assert.ok(description.includes(phrase), phrase);
});

test("README and the guide npm shows both link the docs site", () => {
  assert.ok(readme.includes(`(${homepage})`));
  assert.ok(guide.includes(`${homepage}.`));
});

test("the landing page's title leaves the site name to Mintlify, which adds it", () => {
  assert.doesNotMatch(readFrontMatter(readPage("index.mdx")).title, /OpenCPM/);
});
