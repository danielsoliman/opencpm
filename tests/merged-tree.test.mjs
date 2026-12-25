import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const REPO = join(import.meta.dirname, "..");
const WORKFLOW = readFileSync(join(REPO, ".github/workflows/test.yml"), "utf8");
const SCRATCH = join(REPO, ".scratch");
mkdirSync(SCRATCH, { recursive: true });

const jobs = WORKFLOW.slice(WORKFLOW.indexOf("\njobs:\n")).split(/\n(?= {2}\S+:\n)/).slice(1);
const gate = jobs.find((job) => job.startsWith("  merged-tree:\n")) ?? "";
const step = gate
  .slice(gate.indexOf("        run: |\n"))
  .split("\n")
  .slice(1)
  .map((line) => line.slice(10))
  .join("\n");

const OWN = "owner/opencpm";
const PASSED = `${OWN} into main: Add a change`;

function lookUp(arrange, { passed = [PASSED], ghExit = 0 } = {}) {
  const dir = mkdtempSync(join(SCRATCH, "merged-tree-"));
  try {
    const env = { ...process.env, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1" };
    const git = (...args) => execFileSync("git", ["-c", "user.name=test", "-c", "user.email=test@example.com", ...args], { cwd: dir, env, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
    const commit = (file, text) => {
      writeFileSync(join(dir, file), text);
      git("add", file);
      git("commit", "-qm", file);
    };
    git("init", "-q", "-b", "main");
    commit("start.txt", "start\n");
    git("checkout", "-q", "-b", "branch");
    commit("change.txt", "change\n");
    const head = git("rev-parse", "HEAD");
    git("checkout", "-q", "main");
    arrange({ git, commit, dir });
    mkdirSync(join(dir, "bin"));
    writeFileSync(join(dir, "bin/gh"), `#!/bin/sh\necho "$2" > asked\nprintf '%s\\n' ${passed.map((run) => `'${run}'`).join(" ")}\nexit ${ghExit}\n`);
    chmodSync(join(dir, "bin/gh"), 0o755);
    const output = join(dir, "output");
    const { status } = spawnSync("bash", ["-e", "-c", step], { cwd: dir, env: { ...env, PATH: `${join(dir, "bin")}:${process.env.PATH}`, GITHUB_REPOSITORY: OWN, GITHUB_OUTPUT: output } });
    const read = (path) => (existsSync(path) ? readFileSync(path, "utf8") : "");
    return { status, output: read(output), askedAboutHead: read(join(dir, "asked")).includes(`event=pull_request&status=success&head_sha=${head}`) };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const merge = ({ git }) => git("merge", "-q", "--no-ff", "--no-edit", "branch");

describe("a push to main skips the suite only when its pull request passed the same files", () => {
  test("a merge that changed nothing, whose branch passed, skips it", () => {
    assert.deepEqual(lookUp(merge), { status: 0, output: "passed=true\n", askedAboutHead: true });
  });

  const RUNS_THE_SUITE = {
    "main moved after the branch was cut": [({ commit, git }) => (commit("other.txt", "other\n"), merge({ git }))],
    "the merge commit holds a change the branch doesn't": [({ git, dir }) => (merge({ git }), writeFileSync(join(dir, "start.txt"), "edited\n"), git("commit", "-qa", "--amend", "--no-edit"))],
    "a push with no merge": [({ commit }) => commit("direct.txt", "direct\n")],
    "the branch has no passing run": [merge, { passed: [] }],
    "only a fork's run passed, which may skip tests": [merge, { passed: ["contributor/opencpm into main: Add a change"] }],
    "only a pull request into another branch passed, which tested that branch's files too": [merge, { passed: [`${OWN} into feat/other: into main: Add a change`] }],
    "GitHub can't be asked": [merge, { passed: [], ghExit: 1 }],
  };
  for (const [name, [arrange, github]] of Object.entries(RUNS_THE_SUITE))
    test(`${name}: runs it`, () => {
      const { status, output } = lookUp(arrange, github);
      assert.deepEqual({ status, output }, { status: 0, output: "" });
    });

  test("a pull request's run is titled by the branch it goes into, since GitHub forgets that after the merge", () => {
    assert.match(WORKFLOW, /^run-name: "\$\{\{ github\.event_name == 'pull_request' && format\('into \{0\}: \{1\}', github\.base_ref, github\.event\.pull_request\.title\) \|\| '' \}\}"$/m);
  });

  test("every other job waits for the answer, and runs unless it is yes: also on a pull request, which never asks, and when the lookup fails", () => {
    const others = jobs.filter((job) => job !== gate);
    assert.equal(others.length, 5);
    for (const job of others) assert.match(job, /^ {4}needs: merged-tree\n {4}if: \$\{\{ !cancelled\(\) && needs\.merged-tree\.outputs\.passed != 'true' \}\}\n/m);
    assert.match(gate, /^ {4}if: github\.event_name == 'push'\n/m);
  });
});
