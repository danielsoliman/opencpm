import { test } from "node:test";
import assert from "node:assert/strict";
import { globSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";

const REPO = join(import.meta.dirname, "..");
const HELPER = "packages/lang/test/helpers/calculate.ts";
const TIMES_THE_CALCULATION = ["packages/lang/test/scale.test.ts"];
const CHECKS_THE_RULES_ITSELF = ["packages/lang/test/calculation-rules.test.ts", "packages/p6-xml/test/calculation-rules.test.ts"];

const NAMED_IMPORT = /\bimport\s*\{([^}]*)\}\s*from\s*["']([^"']+)["']/g;

function importsOf(file) {
  const source = readFileSync(join(REPO, file), "utf8");
  return [...source.matchAll(NAMED_IMPORT)].flatMap(([, names, specifier]) =>
    names.split(",").map((name) => ({ file, name: name.trim().split(/\s+as\s+/)[0], fromHelper: join(dirname(file), specifier) === HELPER })),
  );
}

const imports = globSync(["packages/*/test/**/*.ts", "docs/test/**/*.ts"], { cwd: REPO })
  .filter((file) => file !== HELPER)
  .flatMap(importsOf);

const filesOf = (found) => [...new Set(found.map(({ file }) => file))].sort();

test("every test that calculates gets calculate from the helper that checks the calculation's rules", () => {
  assert.ok(imports.some(({ name, fromHelper }) => name === "calculate" && fromHelper));
  assert.deepEqual(filesOf(imports.filter(({ name, fromHelper }) => /^calculate(With\w*)?$/.test(name) && !fromHelper)), []);
});

test("only the tests that time the calculation, or check the rules themselves, calculate without the helper's check", () => {
  assert.deepEqual(filesOf(imports.filter(({ name }) => name === "calculateUnchecked")), [...CHECKS_THE_RULES_ITSELF, ...TIMES_THE_CALCULATION].sort());
});
