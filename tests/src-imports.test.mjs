import { test } from "node:test";
import assert from "node:assert/strict";
import { globSync, readFileSync } from "node:fs";
import { createRequire, isBuiltin } from "node:module";
import { join, relative, sep } from "node:path";

const PACKAGES = join(import.meta.dirname, "../packages");
const SPECIFIER = /\b(?:from|import|require)\s*\(?\s*["']([^"'\n]+)["']/g;

const srcImports = globSync("*/src/**/*.ts", { cwd: PACKAGES }).flatMap((file) =>
  [...readFileSync(join(PACKAGES, file), "utf8").matchAll(SPECIFIER)].map(([, specifier]) => ({ file, specifier })),
);

const isOurs = (specifier) => specifier.startsWith(".") || specifier.startsWith("@opencpm/");

function isInSrc({ file, specifier }) {
  const [, folder] = relative(PACKAGES, createRequire(join(PACKAGES, file)).resolve(specifier)).split(sep);
  return folder === "src";
}

const listed = (imports) => imports.map(({ file, specifier }) => `packages/${file}: ${specifier}`);

test("no src file imports a Node module", () => {
  assert.ok(srcImports.length > 0);
  assert.deepEqual(listed(srcImports.filter(({ specifier }) => isBuiltin(specifier))), []);
});

test("src files import only src files, never a testkit, test or script", () => {
  const ours = srcImports.filter(({ specifier }) => isOurs(specifier));
  assert.ok(ours.length > 0);
  assert.deepEqual(listed(ours.filter((imported) => !isInSrc(imported))), []);
});
