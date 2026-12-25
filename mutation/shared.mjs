import { existsSync } from "node:fs";
import { join, resolve } from "node:path";

const REPO = join(import.meta.dirname, "..");

process.env.OPENCPM_P6_SCHEMA = resolve(process.env.OPENCPM_P6_SCHEMA || join(REPO, ".scratch/p6apibo.xsd"));
if (!existsSync(process.env.OPENCPM_P6_SCHEMA)) throw new Error(`Mutation testing needs P6's XML schema; there is none at ${process.env.OPENCPM_P6_SCHEMA}`);

const testRun = (files) => `node --import ./mutation/fixed-seed.mjs --test --test-isolation=none ${files.map((file) => `"${file}"`).join(" ")}`;

/** @returns {import("@stryker-mutator/api/core").PartialStrykerOptions} */
export const mutationRun = ({ name, mutate, testsFastestFirst }) => ({
  mutate,
  testRunner: "command",
  commandRunner: { command: testsFastestFirst.map(testRun).join(" && ") },
  symlinkNodeModules: false,
  buildCommand: "pnpm install --frozen-lockfile --prefer-offline",
  ignorePatterns: [".scratch", ".claude", ".agents", "docs", "brand"],
  tempDirName: ".scratch/mutation/sandbox",
  cleanTempDir: "always",
  concurrency: 5,
  timeoutMS: 30_000,
  reporters: ["clear-text", "progress-append-only", "html", "json"],
  clearTextReporter: { logTests: false, reportTests: false, allowColor: false },
  htmlReporter: { fileName: `.scratch/mutation/${name}.html` },
  jsonReporter: { fileName: `.scratch/mutation/${name}.json` },
});
