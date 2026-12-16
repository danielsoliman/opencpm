import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, test } from "node:test";
import { diagnosticCodes } from "@opencpm/lang";
import { committedReports, limitationsMarkdown } from "@opencpm/p6-xml/limitations";
import { DOCS, GENERATE_COMMAND, generatedFiles } from "../gen/generate.ts";
import { GUIDE_FILE, LANGUAGE_FILE, MARK_FILE, REPO } from "../gen/pages.ts";
import { joinParts } from "../gen/parts.ts";

const page = (path: string) => readFileSync(join(DOCS, path), "utf8");
const withoutFirstLine = (text: string) => text.slice(text.indexOf("\n") + 1);
const frontMatterAndBody = (text: string) => {
  const match = /^---\ntitle: "(.*)"\n---\n([\s\S]*)$/.exec(text);
  assert.ok(match, "the page starts with front matter holding its title");
  const [, title = "", body = ""] = match;
  return { title, body };
};

describe("every generated file", () => {
  for (const [path, parts] of Object.entries(generatedFiles())) {
    test(`${path} is what the generator writes`, () => {
      assert.equal(page(path), joinParts(parts), `docs/${path} is stale: run ${GENERATE_COMMAND}`);
    });
  }
});

test("language.md is LANGUAGE.md, its first heading as the title", () => {
  const source = readFileSync(LANGUAGE_FILE, "utf8");
  const { title, body } = frontMatterAndBody(page("language.md"));
  assert.equal(`# ${title}\n`, source.slice(0, source.indexOf("\n") + 1));
  assert.equal(body, withoutFirstLine(source));
});

test("library.md is the guide, titled Using OpenCPM in code, with ts run fences written as ts", () => {
  const guide = withoutFirstLine(readFileSync(GUIDE_FILE, "utf8"));
  const { title, body } = frontMatterAndBody(page("library.md"));
  assert.equal(title, "Using OpenCPM in code");
  assert.doesNotMatch(body, /^```ts run$/m);
  assert.equal(body, guide.replaceAll("```ts run\n", "```ts\n"));
});

test("diagnostics.md has one row per code, in code order, with its kind, and the C09 codes link to limitations", () => {
  const rows = page("diagnostics.md")
    .split("\n")
    .filter((line) => /^\| (\[)?C\d{4}/.test(line));
  assert.equal(rows.length, 58);
  assert.deepEqual(
    rows.map((row) => /C\d{4}/.exec(row)?.[0]),
    Object.keys(diagnosticCodes),
  );
  for (const row of rows) {
    const code = /C\d{4}/.exec(row)?.[0] ?? "";
    assert.equal(row.startsWith(`| [${code}](/limitations) |`), code.startsWith("C09"), row);
  }
  assert.ok(rows.includes("| C0605 | warning | No predecessors |"));
  assert.ok(rows.includes("| C0604 | error | Logic loop |"));
});

test("limitations.md is the limitations report, its first heading as the title, and the root LIMITATIONS.md is gone", () => {
  const report = limitationsMarkdown(committedReports());
  const { title, body } = frontMatterAndBody(page("limitations.md"));
  assert.equal(`# ${title}\n`, report.slice(0, report.indexOf("\n") + 1));
  assert.equal(body, withoutFirstLine(report));
  assert.equal(existsSync(join(REPO, "LIMITATIONS.md")), false);
});

test("the logo is the brand mark", () => {
  assert.equal(page("logo/mark.svg"), readFileSync(MARK_FILE, "utf8"));
});
