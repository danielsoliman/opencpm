import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { gzipSync } from "node:zlib";
import { testEnv } from "./fail-on-skip.mjs";
import { eventEnv, FORK, NOT_FORKS } from "./github-events.mjs";

const REPO = join(import.meta.dirname, "..");
const SCRATCH = join(REPO, ".scratch");
const WORKFLOWS = join(REPO, ".github/workflows");
const workflows = readdirSync(WORKFLOWS).map((name) => ({ name, text: readFileSync(join(WORKFLOWS, name), "utf8") }));

const EVERY_RUN = { "a fork's pull request": FORK, ...NOT_FORKS };

const PRIVATE_FILES = {
  FORBIDDEN_WORDS: { secret: "qzx\nvbn", name: "forbidden-words.txt", contents: "qzx\nvbn\n", pathVariable: "OPENCPM_FORBIDDEN_WORDS" },
  P6_SCHEMA: { secret: gzipSync("<schema/>").toString("base64"), name: "p6apibo.xsd", contents: "<schema/>", pathVariable: "OPENCPM_P6_SCHEMA" },
};

mkdirSync(SCRATCH, { recursive: true });
const dir = mkdtempSync(join(SCRATCH, "private-files-ci-"));
after(() => rmSync(dir, { recursive: true, force: true }));

function runIn(cwd, run, args, extra) {
  const { NODE_TEST_CONTEXT, NODE_OPTIONS, FORBIDDEN_WORDS, P6_SCHEMA, OPENCPM_FORBIDDEN_WORDS, OPENCPM_P6_SCHEMA, ...outside } = process.env;
  return spawnSync(process.execPath, args, { cwd, encoding: "utf8", env: { ...outside, ...eventEnv(run, dir), ...extra } });
}

function writePrivateFile(run, secretName, secret) {
  const RUNNER_TEMP = mkdtempSync(join(dir, "runner-"));
  const GITHUB_ENV = join(RUNNER_TEMP, "github-env");
  writeFileSync(GITHUB_ENV, "");
  const { status, stdout } = runIn(REPO, run, ["scripts/write-private-file.mjs", secretName], { RUNNER_TEMP, GITHUB_ENV, [secretName]: secret });
  const path = join(RUNNER_TEMP, PRIVATE_FILES[secretName].name);
  return { status, stdout, path, contents: existsSync(path) ? readFileSync(path, "utf8") : undefined, githubEnv: readFileSync(GITHUB_ENV, "utf8") };
}

for (const [secretName, { secret, contents, pathVariable }] of Object.entries(PRIVATE_FILES)) {
  describe(`the step that writes ${secretName}`, () => {
    for (const [name, run] of Object.entries(EVERY_RUN))
      test(`${name}, with the secret: writes the file and names its path`, () => {
        const result = writePrivateFile(run, secretName, secret);
        assert.equal(result.status, 0);
        assert.equal(result.contents, contents);
        assert.equal(result.githubEnv, `${pathVariable}=${result.path}\n`);
      });

    test("a fork's pull request, without the secret: passes with a notice and writes nothing", () => {
      const { status, stdout, contents, githubEnv } = writePrivateFile(FORK, secretName, "");
      assert.equal(status, 0);
      assert.match(stdout, new RegExp(`^::notice::A pull request from a fork can't read the ${secretName} secret, .+\\n$`));
      assert.equal(contents, undefined);
      assert.equal(githubEnv, "");
    });

    for (const [name, run] of Object.entries(NOT_FORKS))
      test(`${name}, without the secret: fails with an error`, () => {
        const { status, stdout } = writePrivateFile(run, secretName, "");
        assert.equal(status, 1);
        assert.match(stdout, new RegExp(`^::error::The ${secretName} secret is missing, .+\\n$`));
      });
  });
}

describe("tests skipped in CI because a private file is missing", () => {
  const REAL_TESTS = [
    "no file holds a word from the forbidden list",
    "P6's schema refuses an export with a required element missing, out of order or misspelled, in xmllint's words",
    "a day off without a WorkTime is still the one problem let through",
  ];
  const checkout = join(dir, "checkout");
  const p6Xml = join(checkout, "packages/p6-xml");

  before(() => {
    const original = join(REPO, "packages/p6-xml");
    for (const folder of ["src", "test", "testkit"]) cpSync(join(original, folder), join(p6Xml, folder), { recursive: true });
    cpSync(join(original, "package.json"), join(p6Xml, "package.json"));
    for (const folder of ["fixtures", "node_modules"]) symlinkSync(join(original, folder), join(p6Xml, folder));
    execFileSync("git", ["init", "-q"], { cwd: checkout });
  });

  const runRealTests = (run) => runIn(p6Xml, run, ["--test", `--test-name-pattern=${REAL_TESTS.join("|")}`, "test/safety.test.ts", "test/p6-schema.test.ts"], testEnv({ CI: "true" }));

  test("a fork's pull request passes", () => {
    const { status, stdout } = runRealTests(FORK);
    assert.equal(status, 0, stdout);
    assert.match(stdout, /^ℹ skipped 3$/m);
  });

  for (const [name, run] of Object.entries(NOT_FORKS))
    test(`${name} fails, naming each test`, () => {
      const { status, stdout } = runRealTests(run);
      assert.equal(status, 1);
      for (const skipped of REAL_TESTS) assert.ok(stdout.includes(`✖ skipped, and CI allows no skipped test: ${skipped}`), stdout);
    });
});

test("every use of a secret in the workflows is one of these two, written by the one script", () => {
  for (const { name, text } of workflows) {
    const uses = [...text.matchAll(/secrets\b.*/g)].map(([use]) => use);
    const written = [...text.matchAll(/^ {10}(\w+): \$\{\{ secrets\.\1 \}\}\n {8}run: (?:\|\n {10})?node scripts\/write-private-file\.mjs \1$/gm)].map(([, secretName]) => secretName);
    assert.equal(written.length, uses.length, name);
    assert.deepEqual(written.filter((secretName) => !Object.hasOwn(PRIVATE_FILES, secretName)), [], name);
  }
});

test("no workflow runs on an event that gives a fork's code the secrets", () => {
  for (const { name, text } of workflows) assert.doesNotMatch(text, /\b(?:pull_request_target|workflow_run|issue_comment)\b/, name);
});
