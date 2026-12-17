import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { REPO } from "../gen/pages.ts";

const WORKFLOW = readFileSync(join(REPO, ".github/workflows/test.yml"), "utf8");
const { scripts }: { scripts: { check: string } } = JSON.parse(readFileSync(join(REPO, "docs/package.json"), "utf8"));

test("docs check runs Mint's validate, which fails on a docs.json page Mint can't find, and its broken-links", () => {
  assert.match(scripts.check, /^pnpm dlx mint@\S+ validate && pnpm dlx mint@\S+ broken-links$/);
});

test("CI runs the docs check on every pull request", () => {
  assert.match(WORKFLOW, /^on:\n {2}pull_request:\n(?! {4})/m);
  assert.match(WORKFLOW, /^ {6}- run: pnpm --filter docs check$/m);
});
