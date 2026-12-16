import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";

const REPO = join(import.meta.dirname, "..");
const SCRIPT = ".github/write-forbidden-words.sh";
const STEP = `run: sh ${SCRIPT}\n`;
const workflow = (name) => readFileSync(join(REPO, ".github/workflows", name), "utf8");

function runStep(env) {
  const runnerTemp = join(REPO, ".scratch", "forbidden-words-ci");
  rmSync(runnerTemp, { recursive: true, force: true });
  mkdirSync(runnerTemp, { recursive: true });
  const githubEnv = join(runnerTemp, "github-env");
  const { FORBIDDEN_WORDS: _words, ...outside } = process.env;
  const result = spawnSync("sh", [SCRIPT], {
    cwd: REPO,
    encoding: "utf8",
    env: { ...outside, RUNNER_TEMP: runnerTemp, GITHUB_ENV: githubEnv, ...env },
  });
  const list = join(runnerTemp, "forbidden-words.txt");
  return {
    status: result.status,
    stdout: result.stdout,
    list: existsSync(list) ? readFileSync(list, "utf8") : null,
    githubEnv: existsSync(githubEnv) ? readFileSync(githubEnv, "utf8") : "",
  };
}

test("with the secret, the step writes the list and points OPENCPM_FORBIDDEN_WORDS at it", () => {
  const run = runStep({ FORBIDDEN_WORDS: "qzx\nvbn" });
  assert.equal(run.status, 0);
  assert.equal(run.list, "qzx\nvbn\n");
  assert.match(run.githubEnv, /^OPENCPM_FORBIDDEN_WORDS=.*forbidden-words\.txt\n$/);
});

test("a pull request from a fork has no secret, so the step skips the checks with a notice", () => {
  const run = runStep({ FORBIDDEN_WORDS: "", FROM_FORK: "true" });
  assert.equal(run.status, 0);
  assert.match(run.stdout, /^::notice::/);
  assert.equal(run.list, null);
  assert.equal(run.githubEnv, "");
});

test("anywhere else, a missing secret fails the step", () => {
  for (const FROM_FORK of ["", "false"]) {
    const run = runStep({ FORBIDDEN_WORDS: "", FROM_FORK });
    assert.equal(run.status, 1, `FROM_FORK=${JSON.stringify(FROM_FORK)}`);
    assert.match(run.stdout, /^::error::/);
  }
});

test("every job that runs the tests writes the list with the one script, and only test.yml can skip it for forks", () => {
  const steps = (text) => text.split(STEP).length - 1;
  assert.equal(steps(workflow("test.yml")), 2);
  assert.equal(workflow("test.yml").split("FROM_FORK: ${{ github.event.pull_request.head.repo.fork }}").length - 1, 2);
  assert.equal(steps(workflow("publish.yml")), 1);
  assert.equal(workflow("publish.yml").includes("FROM_FORK"), false);
});
