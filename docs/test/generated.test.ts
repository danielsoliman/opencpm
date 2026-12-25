import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, test } from "node:test";
import { diagnosticCodes, VERSION } from "@opencpm/lang";
import { committedReports, limitationsMarkdown } from "@opencpm/p6-xml/limitations";
import { COMMANDS, usageLine, type CommandName } from "opencpm/commands";
import { commandPagePath, EXAMPLES, exampleLine } from "../gen/commandPages.ts";
import { DOCS, GENERATE_COMMAND, generatedFiles } from "../gen/generate.ts";
import { CHANGELOG_FILE, GUIDE_FILE, LANGUAGE_FILE, MARK_FILE, navigationPages, published, REPO } from "../gen/pages.ts";
import { joinParts, readFrontMatter } from "../gen/parts.ts";
import { STREAM_TITLES } from "../gen/run.ts";

const page = (path: string) => readFileSync(join(DOCS, path), "utf8");
const withoutFirstLine = (text: string) => text.slice(text.indexOf("\n") + 1);
const frontMatterAndBody = (text: string) => {
  const match = /^---\ntitle: "(.*)"\ndescription: "(.+)"\n---\n([\s\S]*)$/.exec(text);
  assert.ok(match, "the page starts with front matter holding its title and its description");
  const [, title = "", , body = ""] = match;
  return { title, body };
};

const GENERATED = generatedFiles();

describe("every generated file", () => {
  for (const [path, parts] of Object.entries(GENERATED)) {
    test(`${path} is what the generator writes`, () => {
      assert.equal(page(path), joinParts(parts), `docs/${path} is stale: run ${GENERATE_COMMAND}`);
    });
  }

  test("shows no path from this machine", () => {
    for (const [path, parts] of Object.entries(GENERATED)) {
      const text = joinParts(parts);
      assert.ok(!text.includes(REPO) && !text.includes(".scratch"), path);
    }
  });
});

describe("the command pages", () => {
  for (const entry of COMMANDS) {
    test(`${entry.name}'s page holds its summary, usage line, example, both blocks and the exit code`, () => {
      const text = page(commandPagePath(entry.name));
      assert.equal(readFrontMatter(text).description.toLowerCase(), `${entry.summary.toLowerCase()}.`, "summary");
      assert.ok(text.includes(`\`\`\`text\n${usageLine(entry)}\n\`\`\``), "usage line");
      assert.ok(text.includes(`\`\`\`bash\n${exampleLine(EXAMPLES[entry.name])}\n\`\`\``), "example");
      assert.ok(text.includes(`\`\`\`text ${STREAM_TITLES.output}\n`), "output block");
      assert.ok(text.includes(`\`\`\`text ${STREAM_TITLES.messages}\n`), "messages block");
      const [, ends = "", exitCode = ""] = /\n## Exit code\n\n`(\d)`\. (.*)\n$/.exec(text) ?? [];
      assert.equal(ends, "0");
      assert.deepEqual([...exitCode.matchAll(/`(\d)`/g)].map(([, code]) => code), ["0", "1", "2", "3"]);
    });
  }

  test("check's page shows the clinic's finish and exit code 0", () => {
    const text = page("commands/check.mdx");
    assert.ok(text.includes("Finish: 2027-01-20 16:00\n"));
    assert.ok(text.includes("## Exit code\n\n`0`."));
  });

  test("the --version page shows the version", () => {
    assert.ok(page("commands/version.mdx").includes(`\`\`\`text ${STREAM_TITLES.output}\n${VERSION}\n\`\`\``));
  });

  test("every command in the list has an example, and a missing one fails the type check", () => {
    type Complete<T> = T extends Record<CommandName, unknown> ? true : false;
    const all: Complete<typeof EXAMPLES> = true;
    const withoutCheck: Complete<Omit<typeof EXAMPLES, "check">> = false;
    assert.deepEqual([all, withoutCheck], [true, false]);
  });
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
  assert.equal(rows.length, 66);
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
  assert.ok(rows.includes("| C0802 | error | P6 file can't be imported |"));
});

test("limitations.md is the limitations report, its first heading as the title, and the root LIMITATIONS.md is gone", () => {
  const report = limitationsMarkdown(committedReports());
  const { title, body } = frontMatterAndBody(page("limitations.md"));
  assert.equal(`# ${title}\n`, report.slice(0, report.indexOf("\n") + 1));
  assert.equal(body, withoutFirstLine(report));
  assert.equal(existsSync(join(REPO, "LIMITATIONS.md")), false);
});

test("changelog.mdx is CHANGELOG.md, titled Changelog, listed under Reference right after limitations", () => {
  const { title, body } = frontMatterAndBody(page("changelog.mdx"));
  assert.equal(title, "Changelog");
  assert.equal(body, withoutFirstLine(readFileSync(CHANGELOG_FILE, "utf8")));
  const pages = navigationPages();
  assert.equal(pages[pages.indexOf("limitations") + 1], "changelog");
});

test("llms.txt starts with the site title and the package's description, links every page as Markdown by its title with its description, and holds LANGUAGE.md whole", () => {
  const text = page("llms.txt");
  const { description, homepage } = published();
  assert.ok(text.startsWith(`# OpenCPM\n\n> ${description}\n`));
  for (const listed of navigationPages()) {
    const source = ["md", "mdx"].map((extension) => join(DOCS, `${listed}.${extension}`)).find((file) => existsSync(file));
    assert.ok(source, listed);
    const { title, description: about } = readFrontMatter(readFileSync(source, "utf8"));
    assert.ok(text.includes(`- [${title}](${homepage}/${listed}.md): ${about}\n`), listed);
  }
  assert.ok(text.endsWith(`\n${readFileSync(LANGUAGE_FILE, "utf8")}`));
});

test("the logo is the brand mark", () => {
  assert.equal(page("logo/mark.svg"), readFileSync(MARK_FILE, "utf8"));
});
