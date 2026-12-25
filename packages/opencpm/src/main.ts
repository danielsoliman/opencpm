import { runCommand } from "./commands.ts";
import { UnusableFile } from "./fileErrors.ts";

export function main(args: string[]): number {
  try {
    return runCommand(args);
  } catch (error) {
    if (!(error instanceof UnusableFile)) throw error;
    process.stderr.write(`opencpm: ${error.message}\n`);
    return 1;
  }
}
