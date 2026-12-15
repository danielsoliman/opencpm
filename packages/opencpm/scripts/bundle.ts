import { execFileSync } from "node:child_process";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Extractor, ExtractorConfig } from "@microsoft/api-extractor";
import { build } from "esbuild";
import { VERSION } from "@opencpm/lang";

const PACKAGE = join(import.meta.dirname, "..");
const REPO = join(PACKAGE, "../..");
const DIST = join(PACKAGE, "dist");
const BUILD = join(PACKAGE, "build");
export const STAGED_FILE = join(DIST, "opencpm.mjs");
export const METAFILE = join(BUILD, "opencpm.meta.json");
export const JOINED_TYPES = join(BUILD, "opencpm.d.ts");
export const FRESH_REPORT = join(BUILD, "opencpm.api.md");
export const COMMITTED_REPORT = join(PACKAGE, "opencpm.api.md");

const WORKSPACE_PACKAGES = [
  { name: "@opencpm/lang", project: "packages/lang", source: "packages/lang/src" },
  { name: "@opencpm/p6-xml", project: "packages/p6-xml/tsconfig.browser.json", source: "packages/p6-xml/src" },
];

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
    metafile: true,
    logLevel: "warning",
  });
  writeFileSync(METAFILE, JSON.stringify(metafile, null, 2));
}

if (import.meta.main) await stage();
