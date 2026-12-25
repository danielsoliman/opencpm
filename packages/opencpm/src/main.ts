import { runCommand } from "./commands.ts";
import { crashMessage } from "./crash.ts";
import { reasonFor, UnusableFile } from "./fileErrors.ts";

function whenOutputFails(stream: NodeJS.WriteStream, report: (error: Error) => void) {
  stream.on("error", (error: NodeJS.ErrnoException) => {
    if (error.code === "EPIPE") return;
    process.exitCode ||= 1;
    report(error);
  });
}

export function main(args: string[]): number {
  whenOutputFails(process.stdout, (error) => process.stderr.write(`opencpm: standard output can't be written: ${reasonFor(error)}\n`));
  whenOutputFails(process.stderr, () => {});
  try {
    return runCommand(args);
  } catch (error) {
    if (error instanceof UnusableFile) {
      process.stderr.write(`opencpm: ${error.message}\n`);
      return 1;
    }
    process.stderr.write(crashMessage(error));
    return 3;
  }
}
