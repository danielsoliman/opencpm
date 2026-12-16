import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import { test } from "node:test";
import { DOCS } from "../gen/generate.ts";
import { navigationPages } from "../gen/pages.ts";

const pagesOnDisk = readdirSync(DOCS, { recursive: true, encoding: "utf8" })
  .filter((path) => !path.split("/").includes("node_modules") && /\.mdx?$/.test(path))
  .map((path) => path.replace(/\.mdx?$/, ""))
  .sort();

test("docs.json lists every page in docs/ exactly once, and no page that isn't there", () => {
  const listed = navigationPages();
  assert.deepEqual([...listed].sort(), pagesOnDisk);
  assert.equal(new Set(listed).size, listed.length);
});
