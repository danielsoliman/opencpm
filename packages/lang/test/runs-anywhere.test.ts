import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join, relative } from "node:path";
import { z } from "zod";

const packageRoot = join(import.meta.dirname, "..");
const srcRoot = join(packageRoot, "src");

const IMPORT_SPECIFIERS = [
  /^(?:import|export)\s+(?:[\w$*{}\s,]+?\s+from\s+)?["']([^"']+)["']/gm,
  /\bimport\s*\(\s*["']([^"']+)["']/g,
  /\brequire\s*\(\s*["']([^"']+)["']/g,
];

const isAllowed = (specifier: string) =>
  specifier === "zod" || specifier.startsWith("./") || specifier.startsWith("../");

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return sourceFiles(path);
    return entry.name.endsWith(".ts") ? [path] : [];
  });
}

test("src imports only its own files and zod", () => {
  const offenders = sourceFiles(srcRoot).flatMap((file) => {
    const source = readFileSync(file, "utf8");
    return IMPORT_SPECIFIERS.flatMap((pattern) =>
      [...source.matchAll(pattern)]
        .map((match) => match[1] ?? "")
        .filter((specifier) => !isAllowed(specifier))
        .map((specifier) => `${relative(packageRoot, file)}: ${specifier}`),
    );
  });
  assert.deepEqual(offenders, []);
});

test("relative imports stay inside src", () => {
  const escapes = sourceFiles(srcRoot).flatMap((file) => {
    const source = readFileSync(file, "utf8");
    return IMPORT_SPECIFIERS.flatMap((pattern) =>
      [...source.matchAll(pattern)]
        .map((match) => match[1] ?? "")
        .filter((specifier) => specifier.startsWith("."))
        .filter((specifier) => relative(srcRoot, join(file, "..", specifier)).startsWith(".."))
        .map((specifier) => `${relative(packageRoot, file)}: ${specifier}`),
    );
  });
  assert.deepEqual(escapes, []);
});

test("the package depends on exactly zod", () => {
  const manifest = z
    .object({
      dependencies: z.record(z.string(), z.string()),
      peerDependencies: z.never().optional(),
      optionalDependencies: z.never().optional(),
    })
    .parse(JSON.parse(readFileSync(join(packageRoot, "package.json"), "utf8")));
  assert.deepEqual(Object.keys(manifest.dependencies), ["zod"]);
});
