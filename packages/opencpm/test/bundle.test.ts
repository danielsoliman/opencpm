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
import type { CommandName } from "../src/commands.ts";
import { readProjectFolder } from "../src/readProjectFolder.ts";

const SOURCE = join(import.meta.dirname, "../src/index.ts");
const SAMPLE = join(import.meta.dirname, "sample");
const P05 = join(import.meta.dirname, "../../p6-xml/fixtures/p05.xml.gz");

const scratch = join(import.meta.dirname, "../../../.scratch/opencpm-bundle-test");
rmSync(scratch, { recursive: true, force: true });
mkdirSync(scratch, { recursive: true });
after(() => rmSync(scratch, { recursive: true, force: true }));

const P05_XML = join(scratch, "p05.xml");
writeFileSync(P05_XML, gunzipSync(readFileSync(P05)));

type BundleCheck = { kind: "prints"; args: readonly string[] } | { kind: "writes"; args: (folder: string) => readonly string[] };

const BUNDLE_CHECKS = {
  check: { kind: "prints", args: ["check", SAMPLE] },
  schedule: { kind: "prints", args: ["schedule", SAMPLE] },
  "import p6-xml": { kind: "writes", args: (folder) => ["import", "p6-xml", P05_XML, folder] },
  "export p6-xml": { kind: "prints", args: ["export", "p6-xml", SAMPLE] },
  "--version": { kind: "prints", args: ["--version"] },
} satisfies Record<CommandName, BundleCheck>;

const run = (entry: string, ...args: readonly string[]) => {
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

  for (const [command, check] of Object.entries(BUNDLE_CHECKS)) {
    test(`${command} does what the source does`, () => {
      if (check.kind === "prints") {
        assert.deepEqual(run(STAGED_FILE, ...check.args), run(SOURCE, ...check.args));
        return;
      }
      const written = (entry: string, folder: string) => {
        const { status, stdout, stderr } = run(entry, ...check.args(folder));
        return { status, stdout: stdout.replaceAll(folder, "<folder>"), stderr, files: readProjectFolder(folder) };
      };
      assert.deepEqual(written(STAGED_FILE, join(scratch, "from-staged")), written(SOURCE, join(scratch, "from-source")));
    });
  }

  test("every command in the list has a bundle check, and a missing one fails the type check", () => {
    type Complete<T> = T extends Record<CommandName, unknown> ? true : false;
    const all: Complete<typeof BUNDLE_CHECKS> = true;
    const withoutSchedule: Complete<Omit<typeof BUNDLE_CHECKS, "schedule">> = false;
    assert.deepEqual([all, withoutSchedule], [true, false]);
  });

  test("wrong arguments print the help and exit 2, as the source does", () => {
    const staged = run(STAGED_FILE, "--version", "extra");
    assert.equal(staged.status, 2);
    assert.deepEqual(staged, run(SOURCE, "--version", "extra"));
  });

  test("importing it prints nothing and leaves the exit code at 0", () => {
    const { status, stdout, stderr } = spawnSync(process.execPath, ["--input-type=module", "-e", `await import(${JSON.stringify(pathToFileURL(STAGED_FILE).href)});`], {
      encoding: "utf8",
    });
    assert.deepEqual({ status, stdout, stderr }, { status: 0, stdout: "", stderr: "" });
  });
});
