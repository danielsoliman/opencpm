import { join } from "node:path";
import { build } from "esbuild";

export const CLI_BUNDLE = join(import.meta.dirname, "../../../dist/opencpm.mjs");

export async function bundle(outfile: string) {
  const { metafile } = await build({
    entryPoints: [join(import.meta.dirname, "../src/main.ts")],
    outfile,
    bundle: true,
    platform: "node",
    format: "esm",
    target: "node18",
    metafile: true,
    logLevel: "warning",
  });
  return metafile;
}

if (import.meta.main) await bundle(CLI_BUNDLE);
