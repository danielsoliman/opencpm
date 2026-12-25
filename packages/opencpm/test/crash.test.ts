import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { after, describe, test } from "node:test";
import { VERSION } from "@opencpm/lang";
import { SOURCE_MANIFEST, STAGED_FILE } from "../scripts/bundle.ts";
import type { CommandName } from "../src/commands.ts";

const SOURCE = join(import.meta.dirname, "../src/index.ts");
const FORCE_BUG = join(import.meta.dirname, "helpers/force-bug.ts");
const IMPORT_APP = join(import.meta.dirname, "helpers/import-app.ts");
const CLINIC = join(import.meta.dirname, "../../../examples/clinic");
const CLINIC_XML = join(import.meta.dirname, "../../p6-xml/test/clinic-from-p6.xml");

const scratch = join(import.meta.dirname, "../../../.scratch/opencpm-crash-test");
rmSync(scratch, { recursive: true, force: true });
mkdirSync(scratch, { recursive: true });
after(() => rmSync(scratch, { recursive: true, force: true }));

type Crash = { readonly breaks: string; readonly args: readonly string[] };

const CRASHES = {
  check: { breaks: "calculateFolder", args: ["check", CLINIC] },
  schedule: { breaks: "calculateFolder", args: ["schedule", CLINIC] },
  "export p6-xml": { breaks: "runExportP6Xml", args: ["export", "p6-xml", CLINIC] },
  "import p6-xml": { breaks: "importP6Xml", args: ["import", "p6-xml", CLINIC_XML, join(scratch, "never-made")] },
} satisfies Record<Exclude<CommandName, "--version">, Crash>;

function crash(entry: string, { breaks, args }: Crash, kind = "mistake") {
  const { status, stdout, stderr } = spawnSync(process.execPath, ["--import", FORCE_BUG, entry, ...args], {
    encoding: "utf8",
    env: { ...process.env, FORCE_BUG_IN: breaks, FORCE_BUG_KIND: kind },
  });
  return { status, stdout, stderr };
}

const opening = (report: string) => `opencpm ${VERSION} failed: this is a bug in OpenCPM, not an error in your schedule.\n${report} Remove anything private first.\n\nNode.js ${process.version}\n`;

const FROM_SOURCE = opening("Report it with the lines below.");

const repositoryUrl: string = JSON.parse(readFileSync(SOURCE_MANIFEST, "utf8")).repository.url;
const FROM_BUILT_FILE = opening(`Report it at ${repositoryUrl.slice("git+".length, -".git".length)}/issues with the lines below.`);

describe("a bug in OpenCPM", () => {
  for (const { ran, entry, starts } of [
    { ran: "the built opencpm.mjs, which gives the address to report to", entry: STAGED_FILE, starts: FROM_BUILT_FILE },
    { ran: "source, which has no address", entry: SOURCE, starts: FROM_SOURCE },
  ]) {
    for (const [command, forced] of Object.entries(CRASHES)) {
      test(`in ${command} says so, shows the error and its trace, prints no result and exits 3, from ${ran}`, () => {
        const { status, stdout, stderr } = crash(entry, forced);
        assert.ok(stderr.startsWith(`${starts}TypeError: a forced bug\n    at `), stderr);
        assert.match(stderr, new RegExp(`\\n    at ${forced.breaks} `));
        assert.doesNotMatch(stderr, /can't be imported/);
        assert.deepEqual({ status, stdout }, { status: 3, stdout: "" });
      });
    }
  }

  for (const [ran, library] of [["source", SOURCE], ["the built opencpm.mjs", STAGED_FILE]] as const) {
    test(`in importP6Xml is thrown to the app that called it, never returned as a diagnostic, from ${ran}`, () => {
      assert.deepEqual(crash(IMPORT_APP, { breaks: "importP6Xml", args: [library, CLINIC_XML] }), { status: 0, stdout: "threw TypeError: a forced bug\n", stderr: "" });
    });
  }

  test("that came from another error shows both", () => {
    const { status, stderr } = crash(SOURCE, CRASHES.check, "cause");
    assert.ok(stderr.startsWith(`${FROM_SOURCE}Error: the outer error\n`), stderr);
    assert.match(stderr, /\[cause\]: RangeError: the error underneath\n/);
    assert.equal(status, 3);
  });

  test("that throws plain text shows the text", () => {
    assert.deepEqual(crash(SOURCE, CRASHES.check, "text"), { status: 3, stdout: "", stderr: `${FROM_SOURCE}'plain text, not an error'\n` });
  });
});
