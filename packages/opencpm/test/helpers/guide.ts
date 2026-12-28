import { spawnSync } from "node:child_process";
import { cpSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

const REPO = join(import.meta.dirname, "../../../..");
const TSC = join(REPO, "node_modules/.bin/tsc");
const CLINIC = join(REPO, "examples/clinic");
export const P6_EXPORT = join(REPO, "packages/p6-xml/test/clinic-from-p6.xml");

export type GuideBlock = { tag: string; code: string };

export function guideBlocks(markdown: string): GuideBlock[] {
  return [...markdown.matchAll(/^```([^\n]*)\n(.*?)^```$/gms)].map(([, tag, code]) => ({ tag: tag!.trim(), code: code! }));
}

export function criticalPathBlock(markdown: string): GuideBlock {
  const block = guideBlocks(markdown).find(({ tag, code }) => tag === "ts run" && code.includes("criticalPath"));
  if (!block) throw new Error("the guide has no ts run block that prints the critical path");
  return block;
}

export function writeCheckConfig(folder: string) {
  const config = {
    compilerOptions: {
      strict: true,
      module: "nodenext",
      moduleResolution: "nodenext",
      target: "es2022",
      lib: ["ES2022"],
      types: ["node"],
      noEmit: true,
      skipLibCheck: true,
      verbatimModuleSyntax: true,
    },
    include: ["*.ts"],
  };
  writeFileSync(join(folder, "tsconfig.json"), `${JSON.stringify(config, null, 2)}\n`);
}

const outcome = ({ status, stdout, stderr }: { status: number | null; stdout: string; stderr: string }) => ({ status, stdout, stderr });

export const typeCheck = (folder: string) => outcome(spawnSync(TSC, ["-p", folder], { encoding: "utf8" }));

function clinicWith(p6File: string, folder: string): string {
  cpSync(CLINIC, folder, { recursive: true });
  cpSync(p6File, join(folder, "schedule.xml"));
  return folder;
}

export function runFromClinic(script: string, p6File?: string) {
  const cwd = p6File === undefined ? CLINIC : clinicWith(p6File, join(dirname(script), "clinic"));
  return outcome(spawnSync(process.execPath, [script], { cwd, encoding: "utf8" }));
}
