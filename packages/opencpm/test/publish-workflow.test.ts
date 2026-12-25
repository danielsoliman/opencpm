import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { VERSION } from "@opencpm/lang";

const REPO = join(import.meta.dirname, "../../..");
const readWorkflow = (name: string) => readFileSync(join(REPO, ".github/workflows", name), "utf8");
const WORKFLOW = readWorkflow("publish.yml");
const VERSION_CHECK = "The tag and the package version are VERSION";

function stepsBeforePnpmTest(workflow: string, job: string): string {
  const steps = new RegExp(`\\n {2}${job}:\\n(?: {4}.*\\n)*? {4}steps:\\n((?: {6}.*\\n)*?) {6}- run: pnpm test(?: \\$\\{\\{ matrix\\.part \\}\\})?\\n`).exec(workflow);
  assert.ok(steps?.[1], `no ${job} job that runs pnpm test`);
  return steps[1];
}

const withoutStep = (steps: string, name: string) => steps.replace(new RegExp(` {6}- name: ${name}\\n(?: {8}.*\\n)*`), "");

const onEveryPart = (steps: string) => steps.replace(/^ {8}if: contains\(matrix\.part, '\.\/packages\/p6-xml'\)\n/m, "");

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
  assert.deepEqual([...WORKFLOW.matchAll(/secrets\.(\w+)/g)].map(([, name]) => name), ["FORBIDDEN_WORDS", "P6_SCHEMA"]);
});

test("publish.yml checks out the full history, which the owner-name test reads", () => {
  assert.match(WORKFLOW, /actions\/checkout@.+\n\s+with:\n\s+fetch-depth: 0\n/);
});

test("publish.yml writes the forbidden-words list and P6's XML schema, installs xmllint, checks the version, runs pnpm test, then publishes dist/ as tested", () => {
  const order = ["- name: Write the forbidden-words list", "- name: Write P6's XML schema", "- name: Install xmllint", `- name: ${VERSION_CHECK}`, "- run: pnpm test\n", "- run: npm publish ./packages/opencpm/dist\n"].map(indexOf);
  assert.deepEqual(order, [...order].sort((a, b) => a - b));
  assert.equal(WORKFLOW.includes("pnpm bundle"), false);
  assert.equal(WORKFLOW.trimEnd().endsWith("- run: npm publish ./packages/opencpm/dist"), true);
});

test("a PR's CI sets up exactly as publish.yml does before pnpm test, in today's state and in a release's, with xmllint only where P6 XML is tested", () => {
  const publishSteps = withoutStep(stepsBeforePnpmTest(WORKFLOW, "publish"), VERSION_CHECK);
  const testWorkflow = readWorkflow("test.yml");
  assert.equal(onEveryPart(stepsBeforePnpmTest(testWorkflow, "test")), publishSteps);
  assert.equal(onEveryPart(withoutStep(stepsBeforePnpmTest(testWorkflow, "release-state"), "Release the next version, uncommitted")), publishSteps);
});

test("the version check passes for the tag v + VERSION and fails for any other", () => {
  assert.equal(runVersionCheck(`v${VERSION}`), 0);
  assert.equal(runVersionCheck("v0.0.0-not-this"), 1);
});
