import { spawnSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, rmSync, symlinkSync } from "node:fs";
import { join } from "node:path";
import { REPO } from "./pages.ts";

const PACKAGE = join(REPO, "packages/opencpm");
const BEFORE_ARGS = { opencpm: [join(PACKAGE, "src/index.ts")], node: [] } as const;

export type Program = keyof typeof BEFORE_ARGS;

export const STREAM_TITLES = { output: "Output", messages: "Messages" } as const;

export type Run = { readonly status: number; readonly stdout: string; readonly stderr: string };

export function run(program: Program, args: readonly string[], folder: string): Run {
  const { status, stdout, stderr, error } = spawnSync(process.execPath, [...BEFORE_ARGS[program], ...args], { cwd: folder, encoding: "utf8" });
  if (status === null) throw error ?? new Error(`${program} ${args.join(" ")} was stopped before it finished`);
  return { status, stdout, stderr };
}

export const runOpencpm = (args: readonly string[], folder: string) => run("opencpm", args, folder);

export function withRunFolder<T>(use: (folder: string) => T): T {
  const scratch = join(REPO, ".scratch");
  mkdirSync(scratch, { recursive: true });
  const folder = mkdtempSync(join(scratch, "docs-run-"));
  try {
    cpSync(join(REPO, "examples/clinic"), join(folder, "clinic"), { recursive: true });
    mkdirSync(join(folder, "node_modules"));
    symlinkSync(PACKAGE, join(folder, "node_modules/opencpm"));
    for (const name of ["clinic-p6.xml", "my-schedule.xml"]) cpSync(join(REPO, "packages/p6-xml/test/clinic-from-p6.xml"), join(folder, name));
    return use(folder);
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}
