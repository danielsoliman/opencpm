import { statSync } from "node:fs";
import { compile, parseProject, type Diagnostic } from "@opencpm/lang";
import { readFolder } from "./readFolder.ts";
import { checkReport, diagnosticLine } from "./report.ts";

const USAGE = `Usage:
  opencpm check <folder>     check the schedule: diagnostics, finish, activity count and critical path
  opencpm compile <folder>   OpenCPM's F9: the compiled JSON to standard output, diagnostics to standard error
`;

const COMMANDS = ["check", "compile"] as const;
type Command = (typeof COMMANDS)[number];

const isCommand = (word: string | undefined): word is Command => COMMANDS.some((command) => command === word);
const isError = (diagnostic: Diagnostic) => diagnostic.severity === undefined;
const linesOf = (lines: readonly string[]) => lines.map((line) => `${line}\n`).join("");

function failWith(command: Command, diagnostics: readonly Diagnostic[]): number {
  (command === "check" ? process.stdout : process.stderr).write(linesOf(diagnostics.map(diagnosticLine)));
  return 1;
}

function run(command: Command, folder: string): number {
  const { schedule, diagnostics } = parseProject(readFolder(folder));
  if (!schedule) return failWith(command, diagnostics);
  const compiled = compile(schedule);
  if (compiled.diagnostics.some(isError)) return failWith(command, compiled.diagnostics);
  if (command === "check") {
    process.stdout.write(linesOf(checkReport(schedule, compiled)));
  } else {
    process.stderr.write(linesOf(compiled.diagnostics.map(diagnosticLine)));
    process.stdout.write(`${JSON.stringify(compiled, null, 2)}\n`);
  }
  return 0;
}

function main([command, folder, ...rest]: string[]): number {
  if (!isCommand(command) || folder === undefined || rest.length > 0) {
    process.stderr.write(USAGE);
    return 2;
  }
  if (!statSync(folder, { throwIfNoEntry: false })?.isDirectory()) {
    process.stderr.write(`opencpm: ${folder} is not a folder\n`);
    return 2;
  }
  return run(command, folder);
}

process.exitCode = main(process.argv.slice(2));
