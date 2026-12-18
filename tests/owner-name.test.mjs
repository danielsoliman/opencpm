import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

const git = (...args) => execFileSync("git", args, { encoding: "utf8" });

const rootCommit = git("rev-list", "--max-parents=0", "HEAD").trim();
const ownerNames = git("show", "-s", "--format=%an", rootCommit).trim().split(/\s+/).filter((word) => word.length > 2);
const ownerName = new RegExp(ownerNames.join("|"), "i");

const ALLOWED = new Set(["README.md", "packages/opencpm/package.json", "docs/docs.json", "docs/index.mdx"]);
const repoFiles = git("ls-files", "--cached", "--others", "--exclude-standard", "-z")
  .split("\0")
  .filter((path) => path !== "" && !ALLOWED.has(path));

test("the owner's name appears only in README.md, packages/opencpm/package.json, docs/docs.json and docs/index.mdx", () => {
  assert.ok(ownerNames.length > 0);
  const offenders = repoFiles.filter((path) => ownerName.test(path) || ownerName.test(readFileSync(path, "utf8")));
  assert.deepEqual(offenders, []);
});
