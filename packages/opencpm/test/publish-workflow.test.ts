import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { VERSION } from "@opencpm/lang";

const REPO = join(import.meta.dirname, "../../..");
const WORKFLOW = readFileSync(join(REPO, ".github/workflows/publish.yml"), "utf8");
const VERSION_CHECK = "The tag and the package version are VERSION";

const indexOf = (text: string) => {
  const at = WORKFLOW.indexOf(text);
  assert.notEqual(at, -1, `publish.yml has no ${JSON.stringify(text)}`);
  return at;
};

function versionCheckLine(): string {
  const line = /- name: (.+)\n\s+run: (.+)\n/.exec(WORKFLOW.slice(indexOf(`- name: ${VERSION_CHECK}`)));
  assert.ok(line?.[2]);
  return line[2];
}

const runVersionCheck = (tag: string) =>
  spawnSync("sh", ["-c", versionCheckLine()], { cwd: REPO, encoding: "utf8", env: { ...process.env, GITHUB_REF_NAME: tag } }).status;

test("publish.yml runs only when a v* tag is pushed", () => {
  assert.match(WORKFLOW, /^on:\n {2}push:\n {4}tags: \["v\*"\]\n\n/m);
  for (const trigger of ["pull_request", "workflow_dispatch", "branches", "schedule"]) assert.equal(WORKFLOW.includes(trigger), false, trigger);
});

test("publish.yml asks only to read the repo and for an id token, and holds no npm token", () => {
  assert.match(WORKFLOW, /^permissions:\n {2}contents: read\n {2}id-token: write\n\n/m);
  for (const token of ["NPM_TOKEN", "NODE_AUTH_TOKEN", "_authToken"]) assert.equal(WORKFLOW.includes(token), false, token);
  assert.deepEqual([...WORKFLOW.matchAll(/secrets\.(\w+)/g)].map(([, name]) => name), ["FORBIDDEN_WORDS"]);
});

test("publish.yml checks out the full history, which the owner-name test reads", () => {
  assert.match(WORKFLOW, /actions\/checkout@\S+\n\s+with:\n\s+fetch-depth: 0\n/);
});

test("publish.yml writes the forbidden-words list, checks the version, runs pnpm test, then publishes dist/ as tested", () => {
  const order = ["- name: Write the forbidden-words list", `- name: ${VERSION_CHECK}`, "- run: pnpm test\n", "- run: npm publish ./packages/opencpm/dist\n"].map(indexOf);
  assert.deepEqual(order, [...order].sort((a, b) => a - b));
  assert.equal(WORKFLOW.includes("pnpm bundle"), false);
  assert.equal(WORKFLOW.trimEnd().endsWith("- run: npm publish ./packages/opencpm/dist"), true);
});

test("the version check passes for the tag v + VERSION and fails for any other", () => {
  assert.equal(runVersionCheck(`v${VERSION}`), 0);
  assert.equal(runVersionCheck("v0.0.0-not-this"), 1);
});
