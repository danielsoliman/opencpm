import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { testEnv } from "./fail-on-skip.mjs";
import { eventEnv, FORK, NOT_FORKS } from "./github-events.mjs";

const REPO = join(import.meta.dirname, "..");
const THIS_FILE = "tests/rules.test.mjs";
const SRC = /^packages\/[^/]+\/src\/.*\.ts$/;
const read = (path) => readFileSync(join(REPO, path), "utf8");

const repoFiles = execFileSync("git", ["ls-files", "--cached", "--others", "--exclude-standard", "-z"], { cwd: REPO, encoding: "utf8" })
  .split("\0")
  .filter((path) => path !== "" && path !== THIS_FILE && existsSync(join(REPO, path)));

const RULES = [
  {
    name: "a test never skips itself, except the ones listed here, which CI doesn't let skip",
    files: /(^|\/)tests?\/.*\.(ts|mjs)$/,
    pattern: /\.(?:only|skip|todo)\s*\(|(?<=[{,]\s*)(?:only|skip|todo)\s*[:}]/g,
    allowed: [
      "packages/opencpm/test/scratch-install.test.ts: describe(\"the packed package, installed in a clean folder\", { skip: offlineSkip }, () => {",
      "packages/opencpm/test/staged.test.ts: t.skip(list.reason);",
      "packages/p6-xml/test/fixtures.test.ts: t.skip(list.reason);",
      "packages/p6-xml/test/p6-schema.test.ts: test(\"P6's schema refuses an export with a required element missing, out of order or misspelled, in xmllint's words\", { skip }, () => {",
      "packages/p6-xml/test/p6-schema.test.ts: test(\"P6's schema takes an Expected Finish and its option only where the export writes them\", { skip }, () => {",
      "packages/p6-xml/test/p6-schema.test.ts: test(\"a day off without a WorkTime is still the one problem let through; when CPM-164 is settled, drop DAY_OFF_WITHOUT_WORK_TIME_CPM_164\", { skip }, () => {",
      "packages/p6-xml/test/safety.test.ts: t.skip(list.reason);",
    ],
    breaks: ["test.only('a', f)", "describe.skip('a', f)", "t.todo()", "test('a', { skip: true }, f)", "test('a', {\n  timeout: 1,\n  todo: 'later',\n}, f)", "test('a', { skip }, f)"],
    keeps: ["test('progress leaves level-of-effort only: no change', f)", "text.skipped(1)"],
  },
  {
    name: "temporary files go in .scratch/, never the system's temporary folder",
    files: /\.(ts|mjs|js|cjs|sh|json|yml)$/,
    pattern: /\/tmp\b|\btmpdir\b|\bTMPDIR\b/g,
    allowed: [],
    breaks: ["writeFileSync('/tmp/a.xml', xml)", "import { tmpdir } from 'node:os'", "mkdtemp $TMPDIR/a"],
    keeps: ["join(REPO, '.scratch')", "$RUNNER_TEMP/forbidden-words.txt"],
  },
  {
    name: "src has no comments except doc comments",
    files: SRC,
    pattern: /(?<!https?:|\\)\/\/|\/\*(?=\s)/g,
    allowed: [],
    breaks: ["const a = 1; // one", "// const a = 1;", "/* one */ const a = 1;"],
    keeps: ["/** One `.cpm` file. */", "const NAMESPACE = 'http://example.com/a';", "const slashes = /\\/\\//;"],
  },
  {
    name: "every zod object in src is strict, so an unknown field is an error",
    files: SRC,
    pattern: /\bz\s*\.\s*(?:object|looseObject)\s*\(|\.(?:loose|passthrough|strip|catchall)\s*\(/g,
    allowed: ["packages/lang/src/parser/lines.ts: export const sourceFilesSchema = z.array(z.object({ path: z.string(), source: z.string() }));"],
    breaks: ["z.object({ id })", "z\n  .object({ id })", "z.looseObject({ id })", "z.strictObject({ id }).loose()", "z.strictObject({ id }).passthrough()"],
    keeps: ["z.strictObject({ id })", "z.record(id, value)"],
  },
  {
    name: "src never reads the clock, a random number or the machine's locale, so the same text always gives the same output",
    files: SRC,
    pattern: /\bnew\s+Date\b|\bDate\s*[.(]|\bMath\s*\.\s*random\b|\blocaleCompare\b/g,
    allowed: [],
    breaks: ["new Date()", "Date.now()", "Date()", "Math.random()", "a.localeCompare(b)"],
    keeps: ["{ Date: `${exception.date}T00:00:00` }", "required(exception, \"Date\", where)", "HolidayOrException/Date"],
  },
  {
    name: "the P6 XML import refuses a file only with P6FileError, so neither an app nor the command takes a file OpenCPM can't import for a bug in OpenCPM",
    files: /^packages\/p6-xml\/src\/.*\.ts$/,
    pattern: /\bthrow\b(?!\s+new\s+P6FileError\b)/g,
    allowed: [
      "packages/p6-xml/src/compare/compareWithP6.ts: throw new TypeError(`compareWithP6 needs the read importP6Xml returns: ${wrong}`);",
      "packages/p6-xml/src/notReadIssues.ts: if (Object.prototype.toString.call(report) !== \"[object Object]\") throw new TypeError(`${needs}, not ${describeValue(report)}`);",
      "packages/p6-xml/src/notReadIssues.ts: if (bad) throw new TypeError(`${needs}, not ${describeValue(bad[1])} for ${bad[0]}`);",
      "packages/p6-xml/src/read.ts: if (typeof xml !== \"string\") throw new TypeError(`importP6Xml needs P6 XML text, not ${describeValue(xml)}`);",
      "packages/p6-xml/src/read.ts: if (!(error instanceof P6FileError)) throw error;",
      "packages/p6-xml/src/write.ts: if (objectId === undefined) throw new Error(`The schedule names a ${what} it doesn't hold: ${String(key)}`);",
    ],
    breaks: ['throw new Error("x")', 'throw Error("x")', 'throw new TypeError("x")', "throw error", 'throw new P6FileErrors("x")'],
    keeps: ['throw new P6FileError("x")', "Throws only when `xml` isn't text", "assert.throws(f)"],
  },
  {
    name: "only the P6 XML import's own files name P6FileError; an app and the command look for C0802",
    files: /^packages\/(?:opencpm\/src\/.*|p6-xml\/src\/index)\.ts$/,
    pattern: /\bP6FileError\b/g,
    allowed: [],
    breaks: ['export { P6FileError } from "./p6FileError.ts";', "if (error instanceof P6FileError) return;"],
    keeps: ['diagnostics.find(({ code }) => code === "C0802")'],
  },
  {
    name: "src prints only through print(), so an output that can't be saved in full is never reported as saved",
    files: SRC,
    pattern: /\.\s*write\s*\(|\bconsole\s*\./g,
    allowed: ["packages/opencpm/src/print.ts: output.write(text);"],
    breaks: ["process.stdout.write(text)", "(failed ? process.stderr : process.stdout).write(text)", "stream\n  .write(text)", "console.log(text)"],
    keeps: ["print(process.stdout, text)", "fs.writeFileSync(target, source)", "written.xml"],
  },
];

function hits({ pattern }, text) {
  return [...text.matchAll(pattern)].map(({ index }) => {
    const before = text.slice(0, index).split("\n");
    return { line: before.length, text: text.split("\n")[before.length - 1].trim() };
  });
}

for (const rule of RULES) {
  describe(rule.name, () => {
    const files = repoFiles.filter((path) => rule.files.test(path));
    const found = files.flatMap((path) => hits(rule, read(path)).map((hit) => ({ entry: `${path}: ${hit.text}`, message: `${path}:${hit.line} ${hit.text}` })));

    test("holds in the repo", () => {
      assert.ok(files.length > 0, "the rule reads no files");
      assert.deepEqual(found.filter(({ entry }) => !rule.allowed.includes(entry)).map(({ message }) => message), []);
    });

    test("every listed exception is still in the repo", () => {
      assert.deepEqual(rule.allowed.filter((allowed) => !found.some(({ entry }) => entry === allowed)), []);
    });

    test("catches code that breaks it, and nothing else", () => {
      assert.deepEqual(rule.breaks.filter((text) => hits(rule, text).length === 0), []);
      assert.deepEqual(rule.keeps.filter((text) => hits(rule, text).length > 0), []);
    });
  });
}

describe("CI fails when a run skips a test", () => {
  function runTests(source, ci, event = NOT_FORKS["the owner's own pull request"]) {
    const scratch = join(REPO, ".scratch");
    mkdirSync(scratch, { recursive: true });
    const dir = mkdtempSync(join(scratch, "fail-on-skip-"));
    try {
      const file = join(dir, "sample.test.mjs");
      writeFileSync(file, `import { describe, test } from "node:test";\n${source}\n`);
      const { NODE_TEST_CONTEXT: _context, NODE_OPTIONS: _options, CI: _ci, ...outside } = process.env;
      const { status, stdout } = spawnSync(process.execPath, ["--test", file], { encoding: "utf8", env: testEnv({ ...outside, ...eventEnv(event, dir), ...ci }) });
      return { status, stdout };
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }

  const SKIPS = {
    "a test that skips itself": 'test("sample", (t) => t.skip("no list"));',
    "a skipped describe": 'describe("sample", { skip: "no list" }, () => { test("inside", () => {}); });',
    "a todo": 'test("sample", { todo: "no list" }, () => {});',
  };

  for (const [name, source] of Object.entries(SKIPS)) {
    test(`${name} fails the run in CI, by name and reason, and passes locally`, () => {
      const inCi = runTests(source, { CI: "true" });
      assert.equal(inCi.status, 1, inCi.stdout);
      assert.match(inCi.stdout, /^✖ skipped, and CI allows no skipped test: sample \(.*sample\.test\.mjs\): no list$/m);
      assert.equal(runTests(source, {}).status, 0);
    });
  }

  test("a fork's pull request may skip a test that misses a private file, and still fails on any other skip, a todo and a failing test", () => {
    const missing = "no P6 schema at /a.xsd; set OPENCPM_P6_SCHEMA to its path";
    const runOnFork = (source) => runTests(source, { CI: "true" }, FORK);
    const allowed = runOnFork(`test("sample", (t) => t.skip(${JSON.stringify(missing)}));`);
    assert.equal(allowed.status, 0, allowed.stdout);
    for (const source of [
      ...Object.values(SKIPS),
      'test("sample", { skip: true }, () => {});',
      'test("sample", (t) => t.skip("no P6 schema"));',
      `test("sample", (t) => t.skip(${JSON.stringify(`flaky; ${missing}`)}));`,
      `test("sample", { todo: ${JSON.stringify(missing)} }, () => {});`,
      'test("sample", () => { throw new Error("no"); });',
    ])
      assert.equal(runOnFork(source).status, 1, source);
  });

  test("a run with nothing skipped passes in CI, and a failing test still fails", () => {
    assert.equal(runTests('test("sample", () => {});', { CI: "true" }).status, 0);
    assert.equal(runTests('test("sample", () => { throw new Error("no"); });', { CI: "true" }).status, 1);
  });

  test("pnpm test:quiet fails on a skip in CI too, and still prints its own summary", () => {
    const [, quietOptions] = JSON.parse(read("package.json")).scripts["test:quiet"].match(/^NODE_OPTIONS="(.+)" pnpm test$/);
    const { status, stdout } = runTests(SKIPS["a test that skips itself"], { CI: "true", NODE_OPTIONS: quietOptions.replace("$PWD", REPO) });
    assert.equal(status, 1, stdout);
    assert.match(stdout, /^✖ skipped, and CI allows no skipped test: sample /m);
    assert.match(stdout, /^0 of 1 tests passed, 1 skipped in /m);
  });

  test("every workflow runs the tests through pnpm test, which is tests/run.mjs", () => {
    assert.equal(JSON.parse(read("package.json")).scripts.test, "node tests/run.mjs");
    const workflows = repoFiles.filter((path) => path.startsWith(".github/workflows/"));
    const testRuns = workflows.flatMap((path) => read(path).split("\n").filter((line) => /\b(?:pnpm|npm|node)\b.*\s(?:--)?test\b/.test(line)).map((line) => line.trim()));
    assert.ok(testRuns.length > 0);
    assert.deepEqual(testRuns.filter((line) => !/^- run: pnpm test(?: \S+)*$/.test(line)), []);
  });
});
