import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { build } from "esbuild";
import { VERSION } from "@opencpm/lang";

const PACKAGE = join(import.meta.dirname, "..");
const DIST = join(PACKAGE, "dist");
const BUILD = join(PACKAGE, "build");
export const STAGED_FILE = join(DIST, "opencpm.mjs");
export const METAFILE = join(BUILD, "opencpm.meta.json");

async function stage() {
  for (const folder of [DIST, BUILD]) {
    rmSync(folder, { recursive: true, force: true });
    mkdirSync(folder, { recursive: true });
  }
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
