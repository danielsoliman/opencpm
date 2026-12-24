import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, test } from "node:test";
import { z } from "zod";
import { VERSION } from "@opencpm/lang";
import { describeProblem, readForbiddenList, wordProblems } from "../../p6-xml/testkit/safety.ts";
import { CHANGELOG, DIST, GUIDE, LANGUAGE, LICENSE, SCHEMAS, SOURCE_MANIFEST } from "../scripts/bundle.ts";

const LANG_MANIFEST = join(import.meta.dirname, "../../lang/package.json");
const SHIPPED = ["CHANGELOG.md", "LANGUAGE.md", "LICENSE", "README.md", "opencpm.d.ts", "opencpm.mjs", "package.json", "schemas/calculated.schema.json", "schemas/schedule.schema.json"];
const MARKDOWN_MARK = `<!-- opencpm ${VERSION} -->\n`;

const read = (path: string) => readFileSync(path, "utf8");
const json = (path: string): Record<string, unknown> => JSON.parse(read(path));
const staged = (path: string) => join(DIST, path);
const zodOf = (manifest: Record<string, unknown>) => z.object({ dependencies: z.object({ zod: z.string() }) }).parse(manifest).dependencies.zod;
const packOutput = z.tuple([z.object({ files: z.array(z.object({ path: z.string() })) })]);

function filesUnder(folder: string): string[] {
  return readdirSync(folder, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => relative(folder, join(entry.parentPath, entry.name)).split("\\").join("/"))
    .sort();
}

function sectionsWeWrote(bundle: string): string[] {
  const sections: { from: string; lines: string[] }[] = [{ from: "", lines: [] }];
  for (const line of bundle.split("\n")) {
    const marker = /^\/\/ (\S+\/\S+\.[cm]?[jt]s)$/.exec(line);
    if (marker) sections.push({ from: marker[1]!, lines: [] });
    else sections.at(-1)!.lines.push(line);
  }
  return sections.filter(({ from }) => !from.includes("node_modules/")).map(({ lines }) => lines.join("\n"));
}

describe("the staged package.json", () => {
  const manifest = json(staged("package.json"));
  const source = json(SOURCE_MANIFEST);

  test("has exactly the keys a published package needs, and nothing from the workspace", () => {
    assert.deepEqual(Object.keys(manifest).sort(), ["author", "bin", "dependencies", "description", "engines", "exports", "homepage", "keywords", "license", "name", "repository", "type", "version"]);
    assert.equal(read(staged("package.json")).includes("workspace:"), false);
  });

  test("takes its name, version, description, keywords, homepage, license, author and repository from the source manifest", () => {
    for (const key of ["name", "version", "description", "keywords", "homepage", "license", "author", "repository"]) assert.deepEqual(manifest[key], source[key], key);
    assert.equal(manifest.version, VERSION);
  });

  test("depends on zod as ^ plus the language's exact zod version, which the source manifest pins too", () => {
    const langZod = zodOf(json(LANG_MANIFEST));
    assert.equal(zodOf(source), langZod);
    assert.deepEqual(manifest.dependencies, { zod: `^${langZod}` });
  });

  test("runs on Node 22.18 or later on the 22 line, or 24.2 or later", () => {
    assert.deepEqual(manifest.engines, { node: "^22.18.0 || >=24.2.0" });
  });

  test("is a module whose command and entry are the one file, with its types and schemas", () => {
    assert.equal(manifest.type, "module");
    assert.deepEqual(manifest.bin, { opencpm: "opencpm.mjs" });
    assert.deepEqual(manifest.exports, { ".": { types: "./opencpm.d.ts", default: "./opencpm.mjs" }, "./schemas/*": "./schemas/*", "./package.json": "./package.json" });
  });
});

describe("the staged files", () => {
  test("are exactly the nine the package ships", () => {
    assert.deepEqual(filesUnder(DIST), SHIPPED);
  });

  test("npm pack would publish exactly those nine", () => {
    const [packed] = packOutput.parse(JSON.parse(execFileSync("npm", ["pack", "--dry-run", "--json"], { cwd: DIST, encoding: "utf8" })));
    assert.deepEqual(packed.files.map((file) => file.path).sort(), SHIPPED);
  });

  test("the types file starts with the version line", () => {
    assert.equal(read(staged("opencpm.d.ts")).split("\n")[0], `// opencpm ${VERSION}`);
  });

  test("the guide, LANGUAGE.md and CHANGELOG.md are their sources with the version line on top", () => {
    assert.equal(read(staged("README.md")), MARKDOWN_MARK + read(GUIDE));
    assert.equal(read(staged("LANGUAGE.md")), MARKDOWN_MARK + read(LANGUAGE));
    assert.equal(read(staged("CHANGELOG.md")), MARKDOWN_MARK + read(CHANGELOG));
  });

  test("LICENSE is the repo's, unchanged", () => {
    assert.equal(read(staged("LICENSE")), read(LICENSE));
  });

  for (const name of ["schedule.schema.json", "calculated.schema.json"]) {
    test(`schemas/${name} is the language's schema with the version as its $comment`, () => {
      const { $comment, ...schema } = json(staged(`schemas/${name}`));
      assert.equal($comment, `opencpm ${VERSION}`);
      assert.deepEqual(schema, json(join(SCHEMAS, name)));
    });
  }
});

describe("the forbidden-words scan of the staged files", () => {
  test("splits opencpm.mjs at esbuild's path markers and drops third-party sections", () => {
    const bundle = ["#!/usr/bin/env node", "// opencpm 0.0.0", "// packages/lang/src/a.ts", "var ours = 'qzx';", "// node_modules/.pnpm/zod@4.6.7/node_modules/zod/v4/core/core.js", "// @__NO_SIDE_EFFECTS__", "var theirs = 'qzx';", "// packages/opencpm/src/index.ts", "export {};"].join("\n");
    const hits = sectionsWeWrote(bundle).flatMap((section) => wordProblems(section, ["qzx"], []));
    assert.equal(hits.length, 1);
  });

  test("no staged file holds a word from the forbidden list, outside third-party code", (t) => {
    const list = readForbiddenList();
    if (list.kind === "absent") {
      t.skip(list.reason);
      return;
    }
    const offenders = SHIPPED.flatMap((path) => {
      const text = read(staged(path));
      const sections = path === "opencpm.mjs" ? sectionsWeWrote(text) : [text];
      return sections.flatMap((section) => wordProblems(section, list.words, []).map((problem) => `${path}: ${describeProblem(problem, list.words)}`));
    });
    assert.deepEqual(offenders, []);
  });
});
