import { execFileSync } from "node:child_process";
import { copyFileSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Extractor, ExtractorConfig } from "@microsoft/api-extractor";
import { build } from "esbuild";
import { z } from "zod";
import { VERSION } from "@opencpm/lang";
import { NODE_RANGE } from "./node-range.ts";

const PACKAGE = join(import.meta.dirname, "..");
const REPO = join(PACKAGE, "../..");
export const DIST = join(PACKAGE, "dist");
const BUILD = join(PACKAGE, "build");
export const SOURCE_MANIFEST = join(PACKAGE, "package.json");
export const GUIDE = join(PACKAGE, "README.md");
export const LANGUAGE = join(REPO, "LANGUAGE.md");
export const CHANGELOG = join(REPO, "CHANGELOG.md");
export const LICENSE = join(REPO, "LICENSE");
export const SCHEMAS = join(REPO, "packages/lang/schemas");
export const STAGED_FILE = join(DIST, "opencpm.mjs");
export const METAFILE = join(BUILD, "opencpm.meta.json");
export const JOINED_TYPES = join(BUILD, "opencpm.d.ts");
export const FRESH_REPORT = join(BUILD, "opencpm.api.md");
export const COMMITTED_REPORT = join(PACKAGE, "opencpm.api.md");

const WORKSPACE_PACKAGES = [
  { name: "@opencpm/lang", project: "packages/lang", source: "packages/lang/src" },
  { name: "@opencpm/p6-xml", project: "packages/p6-xml/tsconfig.browser.json", source: "packages/p6-xml/src" },
];

const sourceManifestSchema = z.object({
  name: z.string(),
  version: z.string(),
  description: z.string(),
  keywords: z.array(z.string()),
  homepage: z.url(),
  license: z.string(),
  author: z.string(),
  repository: z.object({ type: z.string(), url: z.string() }),
  dependencies: z.object({ zod: z.string() }),
});

const tsc = (...args: string[]) => execFileSync(join(REPO, "node_modules/.bin/tsc"), args, { cwd: REPO, stdio: "inherit" });

function declarations() {
  for (const { name, project, source } of WORKSPACE_PACKAGES) {
    const out = join(BUILD, "node_modules", name);
    tsc("-p", project, "--noEmit", "false", "--declaration", "--emitDeclarationOnly", "--rootDir", source, "--outDir", out);
    writeFileSync(join(out, "package.json"), `${JSON.stringify({ name, version: "0.0.0", types: "index.d.ts" })}\n`);
  }
  tsc("-p", "packages/opencpm/tsconfig.types.json");
}

function joinTypes() {
  const config = ExtractorConfig.loadFileAndPrepare(join(PACKAGE, "api-extractor.json"));
  const { errorCount } = Extractor.invoke(config, { localBuild: true });
  if (errorCount > 0) throw new Error(`API Extractor found ${errorCount} errors`);
}

const sourceManifest = () => sourceManifestSchema.parse(JSON.parse(readFileSync(SOURCE_MANIFEST, "utf8")));

const issuesUrl = () => `${sourceManifest().repository.url.replace(/^git\+/, "").replace(/\.git$/, "")}/issues`;

function stagedManifest() {
  const { name, version, description, keywords, homepage, license, author, repository, dependencies } = sourceManifest();
  return {
    name,
    version,
    description,
    keywords,
    homepage,
    license,
    author,
    repository,
    dependencies: { zod: `^${dependencies.zod}` },
    type: "module",
    bin: { opencpm: "opencpm.mjs" },
    exports: { ".": { types: "./opencpm.d.ts", default: "./opencpm.mjs" }, "./schemas/*": "./schemas/*", "./package.json": "./package.json" },
    engines: { node: NODE_RANGE },
  };
}

function writeDist() {
  const markdownMark = `<!-- opencpm ${VERSION} -->\n`;
  writeFileSync(join(DIST, "package.json"), `${JSON.stringify(stagedManifest(), null, 2)}\n`);
  writeFileSync(join(DIST, "opencpm.d.ts"), `// opencpm ${VERSION}\n${readFileSync(JOINED_TYPES, "utf8")}`);
  writeFileSync(join(DIST, "README.md"), markdownMark + readFileSync(GUIDE, "utf8"));
  writeFileSync(join(DIST, "LANGUAGE.md"), markdownMark + readFileSync(LANGUAGE, "utf8"));
  writeFileSync(join(DIST, "CHANGELOG.md"), markdownMark + readFileSync(CHANGELOG, "utf8"));
  copyFileSync(LICENSE, join(DIST, "LICENSE"));
  mkdirSync(join(DIST, "schemas"));
  for (const name of readdirSync(SCHEMAS).filter((name) => name.endsWith(".schema.json"))) {
    const schema = z.record(z.string(), z.unknown()).parse(JSON.parse(readFileSync(join(SCHEMAS, name), "utf8")));
    writeFileSync(join(DIST, "schemas", name), `${JSON.stringify({ $comment: `opencpm ${VERSION}`, ...schema }, null, 2)}\n`);
  }
}

async function stage() {
  for (const folder of [DIST, BUILD]) {
    rmSync(folder, { recursive: true, force: true });
    mkdirSync(folder, { recursive: true });
  }
  declarations();
  joinTypes();
  const { metafile } = await build({
    entryPoints: [join(PACKAGE, "src/index.ts")],
    outfile: STAGED_FILE,
    bundle: true,
    platform: "neutral",
    format: "esm",
    target: "es2022",
    mainFields: ["module", "main"],
    banner: { js: `#!/usr/bin/env node\n// opencpm ${VERSION}` },
    define: { OPENCPM_ISSUES_URL: JSON.stringify(issuesUrl()) },
    metafile: true,
    logLevel: "warning",
  });
  writeFileSync(METAFILE, JSON.stringify(metafile, null, 2));
  writeDist();
}

if (import.meta.main) await stage();
