import { runCommand } from "./commands.ts";
import { crashMessage } from "./crash.ts";
import { reasonFor, UnusableFile } from "./fileErrors.ts";
import { print } from "./print.ts";

function whenOutputFails(stream: NodeJS.WriteStream, report: (error: Error) => void) {
  stream.on("error", (error: NodeJS.ErrnoException) => {
    if (error.code === "EPIPE") return;
    process.exitCode ||= 1;
    report(error);
  });
}

export function main(args: string[]): number {
  whenOutputFails(process.stdout, (error) => print(process.stderr, `opencpm: standard output can't be written: ${reasonFor(error)}\n`));
  whenOutputFails(process.stderr, () => {});
  try {
    return runCommand(args);
  } catch (error) {
    if (error instanceof UnusableFile) {
      print(process.stderr, `opencpm: ${error.message}\n`);
      return 1;
    }
    print(process.stderr, crashMessage(error));
    return 3;
  }
}
