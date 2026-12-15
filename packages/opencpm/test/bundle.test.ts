import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { gunzipSync } from "node:zlib";
import { after, describe, test } from "node:test";
import { readFolder } from "../src/readFolder.ts";
import { bundle } from "../scripts/bundle.ts";

const MAIN = join(import.meta.dirname, "../src/main.ts");
const SAMPLE = join(import.meta.dirname, "sample");
const P05 = join(import.meta.dirname, "../../p6-xml/fixtures/p05.xml.gz");

const scratch = join(import.meta.dirname, "../../../.scratch/cli-bundle-test");
rmSync(scratch, { recursive: true, force: true });
mkdirSync(scratch, { recursive: true });
after(() => rmSync(scratch, { recursive: true, force: true }));

const BUNDLE = join(scratch, "opencpm.mjs");
const metafile = await bundle(BUNDLE);

const run = (entry: string, ...args: string[]) => {
  const { status, stdout, stderr } = spawnSync(process.execPath, [entry, ...args], { encoding: "utf8" });
  return { status, stdout, stderr };
};

describe("the bundled opencpm.mjs", () => {
  test("imports nothing but Node's own modules, so it runs with nothing installed", () => {
    const imports = Object.values(metafile.outputs).flatMap((output) => output.imports.map((imported) => imported.path));
    assert.deepEqual(imports.filter((path) => !path.startsWith("node:")), []);
  });

  for (const command of ["check", "compile"]) {
    test(`${command} prints what the source CLI prints`, () => {
      assert.deepEqual(run(BUNDLE, command, SAMPLE), run(MAIN, command, SAMPLE));
    });
  }

  test("export p6-xml prints what the source CLI prints", () => {
    assert.deepEqual(run(BUNDLE, "export", "p6-xml", SAMPLE), run(MAIN, "export", "p6-xml", SAMPLE));
  });

  test("import p6-xml writes the files the source CLI writes", () => {
    const xml = join(scratch, "p05.xml");
    writeFileSync(xml, gunzipSync(readFileSync(P05)));
    const imported = (entry: string, folder: string) => {
      const { status, stdout, stderr } = run(entry, "import", "p6-xml", xml, folder);
      return { status, stdout: stdout.replaceAll(folder, "<folder>"), stderr, files: readFolder(folder) };
    };
    assert.deepEqual(imported(BUNDLE, join(scratch, "from-bundle")), imported(MAIN, join(scratch, "from-source")));
  });
});
