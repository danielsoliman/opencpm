import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

const REPO = join(import.meta.dirname, "..");
const SCRIPT = join(REPO, "scripts/branch-rules.mjs");
const SCRATCH = join(REPO, ".scratch");
mkdirSync(SCRATCH, { recursive: true });

const { GITHUB_HEAD_REF, GITHUB_BASE_REF, ...outsideCi } = process.env;
const env = { ...outsideCi, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1" };

const START = { "package.json": `{ "private": true, "type": "module" }\n`, ".gitignore": ".scratch/\n", "src/add.mjs": "export const add = (a, b) => a - b;\n" };
const FIXED = { "src/add.mjs": "export const add = (a, b) => a + b;\n" };
const testFile = (name, { expected = 5, options = "{}" } = {}) => ({
  "tests/add.test.mjs": `import { test } from "node:test";\nimport assert from "node:assert/strict";\nimport { add } from "../src/add.mjs";\ntest(${JSON.stringify(name)}, ${options}, () => assert.equal(add(2, 3), ${expected}));\n`,
});

function checkBranch(branch, commits, { nodeOptions = "" } = {}) {
  const dir = mkdtempSync(join(SCRATCH, "branch-rules-test-"));
  const git = (...args) => execFileSync("git", args, { cwd: dir, stdio: "ignore", env });
  const commit = (files, message) => {
    for (const [path, text] of Object.entries(files)) {
      mkdirSync(join(dir, dirname(path)), { recursive: true });
      writeFileSync(join(dir, path), text);
    }
    git("add", ".");
    git("-c", "user.name=test", "-c", "user.email=test@example.com", "commit", "-qm", message);
  };
  try {
    git("init", "-q", "-b", "main");
    commit(START, "start");
    git("update-ref", "refs/remotes/origin/main", "HEAD");
    git("checkout", "-q", "-b", branch);
    commits.forEach((files, index) => commit(files, `commit ${index + 1}`));
    const { status, stdout, stderr } = spawnSync(process.execPath, [SCRIPT], { cwd: dir, encoding: "utf8", env: { ...env, NODE_OPTIONS: nodeOptions } });
    return { status, stdout, stderr };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

describe("a fix's regression test is red before the fix and green after", { concurrency: true }, () => {
  test("the test first, then the fix, passes and names the test", () => {
    const { status, stdout, stderr } = checkBranch("fix/add", [testFile("2 and 3 make 5"), FIXED]);
    assert.equal(status, 0, stderr);
    assert.match(stdout, /^Red in \w+ commit 1, passing at the branch's head:\n {2}tests\/add\.test\.mjs > 2 and 3 make 5\n$/);
  });

  test("it reads the results under pnpm test:quiet's reporter too", () => {
    const nodeOptions = `--test-reporter=${join(REPO, "tests/quiet-reporter.mjs")}`;
    const { status, stderr } = checkBranch("fix/add", [testFile("2 and 3 make 5"), FIXED], { nodeOptions });
    assert.equal(status, 0, stderr);
  });

  test("the test in the same commit as the fix fails: it was never red", () => {
    const { status, stderr } = checkBranch("fix/add", [{ ...testFile("2 and 3 make 5"), ...FIXED }]);
    assert.equal(status, 1);
    assert.match(stderr, /must fail without the fix, and every test it changes passes there: \w+ commit 1/);
  });

  test("a fix with no test fails", () => {
    const { status, stderr } = checkBranch("fix/add", [FIXED]);
    assert.equal(status, 1);
    assert.match(stderr, /no commit on this branch changes a test file/);
  });

  test("a test still red at the head fails", () => {
    const { status, stderr } = checkBranch("fix/add", [testFile("2 and 3 make 5"), { "src/add.mjs": "export const add = () => 0;\n" }]);
    assert.equal(status, 1);
    assert.match(stderr, /still failing or skipped at the branch's head: tests\/add\.test\.mjs > 2 and 3 make 5/);
  });

  test("a red test skipped later fails", () => {
    const { status, stderr } = checkBranch("fix/add", [testFile("2 and 3 make 5"), testFile("2 and 3 make 5", { options: '{ "skip": true }' })]);
    assert.equal(status, 1);
    assert.match(stderr, /still failing or skipped at the branch's head: tests\/add\.test\.mjs > 2 and 3 make 5/);
  });

  test("a red test whose whole group is skipped later fails, even when another red test passes", () => {
    const group = (options) => ({
      "tests/add.test.mjs": `import { describe, test } from "node:test";\nimport assert from "node:assert/strict";\nimport { add } from "../src/add.mjs";\ndescribe("sums", ${options}, () => { test("1 and 1 make 2", () => assert.equal(add(1, 1), 2)); });\ntest("2 and 3 make 5", () => assert.equal(add(2, 3), 5));\n`,
    });
    const { status, stderr } = checkBranch("fix/add", [group("{}"), { ...group('{ "skip": true }'), ...FIXED }]);
    assert.equal(status, 1);
    assert.match(stderr, /still failing or skipped at the branch's head: tests\/add\.test\.mjs > sums > 1 and 1 make 2$/m);
  });

  test("a fix whose only red test is replaced by another fails", () => {
    const { status, stderr } = checkBranch("fix/add", [testFile("2 and 3 make 5"), testFile("2 and 3 make -1", { expected: -1 })]);
    assert.equal(status, 1);
    assert.match(stderr, /gone or renamed at the branch's head, so nothing proves the fix: tests\/add\.test\.mjs > 2 and 3 make 5/);
  });

  test("a test of the same name in another group doesn't stand in for the red one", () => {
    const groups = (sum) => ({
      "tests/add.test.mjs": `import { describe, test } from "node:test";\nimport assert from "node:assert/strict";\nimport { add } from "../src/add.mjs";\n${sum}describe("zeros", () => { test("adds", () => assert.equal(add(0, 0), 0)); });\n`,
    });
    const { status, stderr } = checkBranch("fix/add", [groups(`describe("sums", () => { test("adds", () => assert.equal(add(2, 3), 5)); });\n`), groups("")]);
    assert.equal(status, 1);
    assert.match(stderr, /so nothing proves the fix: tests\/add\.test\.mjs > sums > adds$/m);
  });

  test("a test of the same file and name in another package doesn't stand in for the red one", () => {
    const inPackage = (folder, body) => ({ [`${folder}/package.json`]: "{}\n", [`${folder}/test/a.test.mjs`]: `import { test } from "node:test";\n${body}` });
    const red = `test("adds", () => { throw new Error("red"); });\n`;
    const green = `test("adds", () => {});\n`;
    const { status, stderr } = checkBranch("fix/add", [{ ...inPackage("packages/a", red), ...inPackage("packages/b", green) }, inPackage("packages/a", "")]);
    assert.equal(status, 1);
    assert.match(stderr, /so nothing proves the fix: packages\/a\/test\/a\.test\.mjs > adds$/m);
  });

  test("a feature branch isn't held to it", () => {
    assert.equal(checkBranch("feat/add", [FIXED]).status, 0);
  });
});

describe("a chore leaves the public API and the published schemas alone", { concurrency: true }, () => {
  for (const file of ["packages/opencpm/opencpm.api.md", "packages/lang/schemas/calculated.schema.json"])
    test(`a chore that changes ${file} fails`, () => {
      const { status, stderr } = checkBranch("chore/rename", [{ [file]: "changed\n" }]);
      assert.equal(status, 1);
      assert.match(stderr, new RegExp(`this is a feature or a fix: ${file}\n$`));
    });

  test("a chore that changes src and the version passes, as a release does", () => {
    const { status, stderr } = checkBranch("chore/opencpm-0.4.1", [{ ...FIXED, "packages/lang/src/version.ts": "changed\n", "packages/opencpm/package.json": "{}\n" }]);
    assert.equal(status, 0, stderr);
  });

  test("a feature may change them", () => {
    assert.equal(checkBranch("feat/api", [{ "packages/opencpm/opencpm.api.md": "changed\n" }]).status, 0);
  });

  test("the files it guards are the ones the repo commits", () => {
    const committed = execFileSync("git", ["ls-files", "packages/opencpm/opencpm.api.md", "packages/lang/schemas"], { cwd: REPO, encoding: "utf8" });
    assert.deepEqual(committed.trimEnd().split("\n"), ["packages/lang/schemas/calculated.schema.json", "packages/lang/schemas/schedule.schema.json", "packages/opencpm/opencpm.api.md"]);
  });
});

test("CI runs the branch rules on every pull request, after the suite", () => {
  const workflow = readFileSync(join(REPO, ".github/workflows/test.yml"), "utf8");
  assert.match(workflow, /^on:\n {2}pull_request:\n(?! {4})/m);
  assert.match(workflow, /^ {6}- run: pnpm test\n {6}- run: pnpm branch-rules\n/m);
});
