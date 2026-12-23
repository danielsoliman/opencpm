import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const REPO = join(import.meta.dirname, "..");
const WORKFLOWS = join(REPO, ".github/workflows");
const OLDEST_SUPPORTED_NODE = "22.18.0";

const workflowLines = readdirSync(WORKFLOWS)
  .filter((name) => /\.ya?ml$/.test(name))
  .flatMap((name) =>
    readFileSync(join(WORKFLOWS, name), "utf8")
      .split("\n")
      .map((text, index) => ({ at: `${name}:${index + 1}`, text: text.trim() })),
  );
const linesWith = (pattern) => workflowLines.filter(({ text }) => pattern.test(text));
const show = ({ at, text }) => `${at} ${text}`;

test("every action in the workflows is pinned to a commit hash, with its version in a comment", () => {
  const uses = linesWith(/\buses["']?\s*:/);
  assert.ok(uses.length > 0);
  const unpinned = uses.filter(({ text }) => !/^(- )?uses: [\w.-]+(\/[\w.-]+)+@[0-9a-f]{40} # v\d+\.\d+\.\d+$/.test(text));
  assert.deepEqual(unpinned.map(show), [], "write each as: uses: owner/action@<40-character commit hash> # v1.2.3");
});

test("CI runs the Node that .nvmrc pins, except the job on the oldest Node opencpm supports", () => {
  assert.match(readFileSync(join(REPO, ".nvmrc"), "utf8"), /^\d+\.\d+\.\d+\n$/);
  const setups = linesWith(/\bactions\/setup-node@/);
  const versions = linesWith(/\bnode-version(-file)?["']?\s*:/);
  assert.equal(versions.length, setups.length, "each setup-node step names its Node once");
  const allowed = new Set(["node-version-file: .nvmrc", `node-version: ${OLDEST_SUPPORTED_NODE}`]);
  assert.deepEqual(versions.filter(({ text }) => !allowed.has(text)).map(show), []);
});
