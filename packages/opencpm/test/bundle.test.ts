import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { gunzipSync } from "node:zlib";
import { after, describe, test } from "node:test";
import type { Metafile } from "esbuild";
import { VERSION } from "@opencpm/lang";
import { METAFILE, STAGED_FILE } from "../scripts/bundle.ts";
import { readProjectFolder } from "../src/readProjectFolder.ts";

const SOURCE = join(import.meta.dirname, "../src/index.ts");
const SAMPLE = join(import.meta.dirname, "sample");
const P05 = join(import.meta.dirname, "../../p6-xml/fixtures/p05.xml.gz");

const scratch = join(import.meta.dirname, "../../../.scratch/opencpm-bundle-test");
rmSync(scratch, { recursive: true, force: true });
mkdirSync(scratch, { recursive: true });
after(() => rmSync(scratch, { recursive: true, force: true }));

const run = (entry: string, ...args: string[]) => {
  const { status, stdout, stderr } = spawnSync(process.execPath, [entry, ...args], { encoding: "utf8" });
  return { status, stdout, stderr };
};

describe("the staged opencpm.mjs", () => {
  test("imports nothing at all, so it runs with nothing installed and loads in a browser", () => {
    const metafile: Metafile = JSON.parse(readFileSync(METAFILE, "utf8"));
    assert.deepEqual(Object.values(metafile.outputs).flatMap((output) => output.imports.map((imported) => imported.path)), []);
  });

  test("starts with the #! line, then the version line", () => {
    const [first, second] = readFileSync(STAGED_FILE, "utf8").split("\n");
    assert.equal(first, "#!/usr/bin/env node");
    assert.equal(second, `// opencpm ${VERSION}`);
  });

  for (const command of ["check", "compile"]) {
    test(`${command} prints what the source prints`, () => {
      assert.deepEqual(run(STAGED_FILE, command, SAMPLE), run(SOURCE, command, SAMPLE));
    });
  }

  test("export p6-xml prints what the source prints", () => {
    assert.deepEqual(run(STAGED_FILE, "export", "p6-xml", SAMPLE), run(SOURCE, "export", "p6-xml", SAMPLE));
  });

  test("import p6-xml writes the files the source writes", () => {
    const xml = join(scratch, "p05.xml");
    writeFileSync(xml, gunzipSync(readFileSync(P05)));
    const imported = (entry: string, folder: string) => {
      const { status, stdout, stderr } = run(entry, "import", "p6-xml", xml, folder);
      return { status, stdout: stdout.replaceAll(folder, "<folder>"), stderr, files: readProjectFolder(folder) };
    };
    assert.deepEqual(imported(STAGED_FILE, join(scratch, "from-staged")), imported(SOURCE, join(scratch, "from-source")));
  });

  test("--version prints the version and nothing else, as the source does", () => {
    assert.deepEqual(run(STAGED_FILE, "--version"), { status: 0, stdout: `${VERSION}\n`, stderr: "" });
    assert.deepEqual(run(STAGED_FILE, "--version"), run(SOURCE, "--version"));
  });

  test("--version with anything after it prints the usage text and exits 2, as the source does", () => {
    const staged = run(STAGED_FILE, "--version", "extra");
    assert.equal(staged.status, 2);
    assert.ok(staged.stderr.includes("opencpm --version"));
    assert.deepEqual(staged, run(SOURCE, "--version", "extra"));
  });

  test("importing it prints nothing and leaves the exit code at 0", () => {
    const { status, stdout, stderr } = spawnSync(process.execPath, ["--input-type=module", "-e", `await import(${JSON.stringify(pathToFileURL(STAGED_FILE).href)});`], {
      encoding: "utf8",
    });
    assert.deepEqual({ status, stdout, stderr }, { status: 0, stdout: "", stderr: "" });
  });
});
