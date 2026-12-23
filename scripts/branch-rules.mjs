import { execFileSync, spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { dirname, join, relative } from "node:path";

const REPORTER = join(import.meta.dirname, "leaf-results-reporter.mjs");
const PUBLIC_CONTRACT = ["packages/opencpm/opencpm.api.md", "packages/lang/schemas"];
const TEST_FILE = /(^|\/)tests?\/.*\.test\.(ts|mjs)$/;

const git = (...args) => execFileSync("git", args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trimEnd();
const lines = (text) => (text === "" ? [] : text.split("\n"));

const indented = (names) => names.map((name) => `  ${name}`).join("\n");

const root = git("rev-parse", "--show-toplevel");
const branch = process.env.GITHUB_HEAD_REF || git("branch", "--show-current");
const base = git("merge-base", `origin/${process.env.GITHUB_BASE_REF || "main"}`, "HEAD");

function packageOf(checkout, file) {
  let folder = dirname(file);
  while (folder !== "." && !existsSync(join(checkout, folder, "package.json"))) folder = dirname(folder);
  return folder;
}

function runTests(checkout, files) {
  if (files.some((file) => file.startsWith("packages/opencpm/"))) execFileSync("pnpm", ["bundle"], { cwd: checkout, stdio: "pipe" });
  const { NODE_TEST_CONTEXT, NODE_OPTIONS, ...env } = process.env;
  return Object.entries(Object.groupBy(files, (file) => packageOf(checkout, file))).flatMap(([folder, inFolder]) => {
    const { status, stdout, stderr } = spawnSync(process.execPath, ["--test", `--test-reporter=${REPORTER}`, ...inFolder.map((file) => relative(folder, file))], {
      cwd: join(checkout, folder),
      encoding: "utf8",
      env,
      maxBuffer: 2 ** 28,
    });
    if (status !== 0 && status !== 1) throw new Error(`node --test could not run in ${join(checkout, folder)}: ${stderr}`);
    const prefix = folder === "." ? "" : `${folder}/`;
    return lines(stdout.trimEnd())
      .map((line) => JSON.parse(line))
      .map(({ name, outcome }) => ({ name: `${prefix}${name}`, outcome }));
  });
}

function runTestsAt(commit, files) {
  const checkout = join(root, ".scratch", `branch-rules-${commit.slice(0, 12)}-${process.pid}`);
  git("worktree", "add", "--quiet", "--detach", checkout, commit);
  try {
    execFileSync("pnpm", ["install", "--frozen-lockfile", "--prefer-offline"], { cwd: checkout, stdio: "pipe" });
    return runTests(checkout, files);
  } finally {
    git("worktree", "remove", "--force", checkout);
  }
}

function fixProblems() {
  const commits = lines(git("rev-list", "--reverse", "--no-merges", `${base}..HEAD`)).map((commit) => ({
    commit,
    label: git("log", "-1", "--format=%h %s", commit),
    tests: lines(git("show", "--format=", "--name-only", "--diff-filter=d", commit)).filter((file) => TEST_FILE.test(file)),
  }));
  const regression = commits.find(({ tests }) => tests.length > 0);
  if (regression === undefined) return ["A fix needs a regression test, and no commit on this branch changes a test file."];

  const red = runTestsAt(regression.commit, regression.tests).filter(({ outcome }) => outcome === "fail").map(({ name }) => name);
  if (red.length === 0) return [`The first commit with tests must fail without the fix, and every test it changes passes there: ${regression.label}`];

  const atHead = runTests(root, regression.tests.filter((file) => existsSync(join(root, file))));
  const outcomesOf = (name) => atHead.filter((result) => name === result.name || name.startsWith(`${result.name} > `)).map(({ outcome }) => outcome);
  const { proven = [], broken = [], missing = [] } = Object.groupBy(red, (name) => {
    const outcomes = outcomesOf(name);
    if (outcomes.length === 0) return "missing";
    return outcomes.every((outcome) => outcome === "pass") ? "proven" : "broken";
  });
  if (broken.length > 0) return broken.map((name) => `Red in ${regression.label}, and still failing or skipped at the branch's head: ${name}`);
  if (proven.length === 0) return [`Every test red in ${regression.label} is gone or renamed at the branch's head, so nothing proves the fix: ${missing.join("; ")}`];

  console.log(`Red in ${regression.label}, passing at the branch's head:\n${indented(proven)}`);
  if (missing.length > 0) console.log(`Red there too, but gone or renamed since:\n${indented(missing)}`);
  return [];
}

function choreProblems() {
  return lines(git("-C", root, "diff", "--name-only", "--no-renames", `${base}...HEAD`, "--", ...PUBLIC_CONTRACT)).map(
    (file) => `A chore can't change the public API or the published schemas; this is a feature or a fix: ${file}`,
  );
}

const RULES = { fix: fixProblems, chore: choreProblems };
const problems = RULES[branch.split("/")[0]]?.() ?? [];
for (const problem of problems) console.error(problem);
process.exitCode = problems.length > 0 ? 1 : 0;
