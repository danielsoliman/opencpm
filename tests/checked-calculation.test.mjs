import { test } from "node:test";
import assert from "node:assert/strict";
import { globSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";

const REPO = join(import.meta.dirname, "..");
const HELPER = "packages/lang/test/helpers/calculate.ts";
const TIMES_THE_CALCULATION = ["packages/lang/test/scale.test.ts"];
const CHECKS_THE_RULES_ITSELF = ["packages/lang/test/calculation-rules.test.ts", "packages/p6-xml/test/calculation-rules.test.ts"];
const PINS_THE_DATES_P6_STORED = [
  "packages/lang/testkit/index.ts: calculateWith as calculateWithPins",
  "packages/p6-xml/testkit/check.ts: calculateWithPins",
];

const NAMED_IMPORT = /\b(?:import|export)\s*\{([^}]*)\}\s*from\s*["']([^"']+)["']/g;

function importsOf(file) {
  const source = readFileSync(join(REPO, file), "utf8");
  return [...source.matchAll(NAMED_IMPORT)].flatMap(([, names, specifier]) =>
    names.split(",").map((text) => {
      const written = text.trim();
      return { file, written, name: written.split(/\s+as\s+/)[0], fromHelper: join(dirname(file), specifier) === HELPER };
    }),
  );
}

const imports = globSync(["packages/*/{test,testkit}/**/*.ts", "docs/test/**/*.ts"], { cwd: REPO })
  .filter((file) => file !== HELPER)
  .flatMap(importsOf);

const calculatesWithoutHelper = imports.filter(({ name, fromHelper }) => /^calculate(With\w*)?$/.test(name) && !fromHelper);
const isInTestkit = ({ file }) => file.split("/")[2] === "testkit";

const filesOf = (found) => [...new Set(found.map(({ file }) => file))].sort();

test("every test that calculates gets calculate from the helper that checks the calculation's rules", () => {
  assert.ok(imports.some(({ name, fromHelper }) => name === "calculate" && fromHelper));
  assert.deepEqual(filesOf(calculatesWithoutHelper.filter((found) => !isInTestkit(found))), []);
});

test("in a testkit, only the P6 check calculates, with the dates P6 stored pinned", () => {
  assert.deepEqual(calculatesWithoutHelper.filter(isInTestkit).map(({ file, written }) => `${file}: ${written}`).sort(), PINS_THE_DATES_P6_STORED);
});

test("only the tests that time the calculation, or check the rules themselves, calculate without the helper's check", () => {
  assert.deepEqual(filesOf(imports.filter(({ name }) => name === "calculateUnchecked")), [...CHECKS_THE_RULES_ITSELF, ...TIMES_THE_CALCULATION].sort());
});
