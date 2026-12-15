import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { VERSION } from "@opencpm/lang";

const SOURCE = join(import.meta.dirname, "../src/index.ts");

const opencpm = (...args: string[]) => {
  const { status, stdout, stderr } = spawnSync(process.execPath, [SOURCE, ...args], { encoding: "utf8" });
  return { status, stdout, stderr };
};

test("the package manifest's version is VERSION", () => {
  const manifest: { version: string } = JSON.parse(readFileSync(join(import.meta.dirname, "../package.json"), "utf8"));
  assert.equal(manifest.version, VERSION);
});

test("opencpm --version prints VERSION and a newline, and nothing to standard error", () => {
  assert.deepEqual(opencpm("--version"), { status: 0, stdout: `${VERSION}\n`, stderr: "" });
});

test("opencpm --version with an extra argument prints the usage text, which lists --version, and exits 2", () => {
  const { status, stdout, stderr } = opencpm("--version", "extra");
  assert.equal(status, 2);
  assert.equal(stdout, "");
  assert.ok(stderr.includes("opencpm --version          the version of this file\n"));
});
