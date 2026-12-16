import assert from "node:assert/strict";
import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { DOCS } from "../gen/generate.ts";
import { navigationPages } from "../gen/pages.ts";

const pagesOnDisk = readdirSync(DOCS, { recursive: true, encoding: "utf8" })
  .filter((path) => !path.split("/").includes("node_modules") && /\.mdx?$/.test(path))
  .map((path) => path.replace(/\.mdx?$/, ""))
  .sort();

test("docs.json lists every page in docs/ exactly once", () => {
  const listed = navigationPages();
  assert.deepEqual([...listed].sort(), pagesOnDisk);
  assert.equal(new Set(listed).size, listed.length);
});

test("every page docs.json lists exists", () => {
  for (const page of navigationPages()) assert.ok(existsSync(join(DOCS, `${page}.md`)) || existsSync(join(DOCS, `${page}.mdx`)), page);
});
