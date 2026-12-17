import { spawnSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { REPO } from "./pages.ts";

const OPENCPM = join(REPO, "packages/opencpm/src/index.ts");

export const STREAM_TITLES = { output: "Output", messages: "Messages" } as const;

export type Run = { readonly status: number; readonly stdout: string; readonly stderr: string };

export function runOpencpm(args: readonly string[], folder: string): Run {
  const { status, stdout, stderr, error } = spawnSync(process.execPath, [OPENCPM, ...args], { cwd: folder, encoding: "utf8" });
  if (status === null) throw error ?? new Error(`opencpm ${args.join(" ")} was stopped before it finished`);
  return { status, stdout, stderr };
}

export function withRunFolder<T>(use: (folder: string) => T): T {
  const scratch = join(REPO, ".scratch");
  mkdirSync(scratch, { recursive: true });
  const folder = mkdtempSync(join(scratch, "docs-run-"));
  try {
    cpSync(join(REPO, "examples/clinic"), join(folder, "clinic"), { recursive: true });
    for (const name of ["clinic-p6.xml", "my-schedule.xml"]) cpSync(join(REPO, "packages/p6-xml/test/clinic-from-p6.xml"), join(folder, name));
    return use(folder);
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}
